import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { type ZodType } from 'zod';
import type { Dataset, Objective } from './data.js';
import { familyPaths } from './workspace.js';
import { controlSchema, environmentSchema, type ControlState } from './workspace-schema.js';

type Control = Dataset['controls'][number];

export function controlFile(control: Control) {
  return join(familyPaths(control).controls, `${control.id}.yaml`);
}

export function readYaml<T>(file: string, schema: ZodType<T>) {
  try {
    return schema.parse(parse(readFileSync(file, 'utf8')));
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function validateOdp(objective: Objective, state: Pick<ControlState['objectives'][string], 'odp_required' | 'odp_value'>) {
  if (state.odp_required !== objective.odp_required) {
    throw new Error(`${objective.objective_id}: odp_required differs from the bundled objective.`);
  }
  if (!objective.odp_required && state.odp_value.trim()) {
    throw new Error(`${objective.objective_id}: odp_value must be empty when odp_required is false.`);
  }
}

export function readControl(workspace: string, control: Control) {
  const file = join(workspace, controlFile(control));
  const state = readYaml(file, controlSchema);
  if (state.control_id !== control.id || state.cmmc_id !== control.cmmcId) {
    throw new Error(`${file}: Expected control ${control.cmmcId}.`);
  }

  const expected = new Set(control.objectives.map(row => row.objective_id));
  const missing = [...expected].filter(id => !Object.hasOwn(state.objectives, id));
  const unexpected = Object.keys(state.objectives).filter(id => !expected.has(id));
  if (missing.length || unexpected.length) {
    throw new Error(`${file}: Objective mismatch (missing: ${missing.join(', ') || 'none'}; unexpected: ${unexpected.join(', ') || 'none'}).`);
  }
  return state;
}

export function loadWorkspace(data: Dataset, workspace: string) {
  const errors: { code: string; file: string; message: string }[] = [];
  function load<T>(file: string, read: () => T) {
    try {
      return read();
    } catch (error) {
      errors.push({ code: 'invalid_workspace', file, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const environment = load('environment.yaml', () => readYaml(join(workspace, 'environment.yaml'), environmentSchema));
  const controls = data.controls.flatMap(control => {
    const state = load(controlFile(control), () => {
      const state = readControl(workspace, control);
      for (const objective of control.objectives) validateOdp(objective, state.objectives[objective.objective_id]);
      return state;
    });
    return state ? [{ control, state }] : [];
  });

  const expected = new Set(data.controls.map(controlFile));
  load('controls', () => {
    const directory = join(workspace, 'controls');
    for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
      if ((!entry.isFile() && !entry.isSymbolicLink()) || !/\.ya?ml$/i.test(entry.name)) continue;
      const file = relative(workspace, join(entry.parentPath, entry.name));
      if (!expected.has(file)) errors.push({ code: 'unexpected_control', file, message: `Unexpected control YAML: ${file}.` });
    }
  });

  return { environment, controls, errors };
}

export type WorkspaceControl = ReturnType<typeof loadWorkspace>['controls'][number];

function inside(directory: string, path: string) {
  const child = relative(directory, path);
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

export function evidenceFile(workspace: string, path: string) {
  if (isAbsolute(path) || path.includes('\\') || /^[a-z][a-z\d+.-]*:/i.test(path)) return;
  const file = resolve(workspace, path);
  if (!inside(workspace, file)) return;
  try {
    const target = realpathSync(file);
    if (inside(realpathSync(workspace), target) && statSync(target).isFile()) return file;
  } catch {
    // Missing or unreadable links are reported by the caller.
  }
}
