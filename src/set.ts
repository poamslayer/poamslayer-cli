import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { controlYaml, writeControls } from './control-write.js';
import type { Dataset, Objective } from './data.js';
import { get } from './lookup.js';
import { controlFile, readControl, validateOdp } from './workspace-read.js';
import { controlSchema, objectivePatchSchema, objectiveSetBatchSchema, objectiveSetSchema, type ControlState, type ObjectiveState } from './workspace-schema.js';

export function setObjective(
  data: Dataset, id: string, dir: string, flags: unknown, stdin: boolean, dryRun: boolean,
) {
  const objective = get(data, id, false);
  if (!('objective_id' in objective)) throw new Error(`Expected an objective ID, received "${id}".`);
  const objectiveId = objective.objective_id;
  const control = data.controls.find(item => item.id === objective.control_id)!;
  let patch = {};
  if (stdin) {
    const input = objectiveSetSchema.parse(JSON.parse(readFileSync(0, 'utf8')));
    const flat = objectivePatchSchema.safeParse(input);
    if (flat.success) {
      patch = flat.data;
    } else {
      const entries = Object.entries(input);
      if (entries.length !== 1 || entries[0][0] !== objectiveId) {
        throw new Error(`Stdin must patch only ${objectiveId}.`);
      }
      patch = entries[0][1];
    }
  }
  patch = { ...patch, ...objectivePatchSchema.parse(flags) };
  if (!Object.keys(patch).length) throw new Error('Provide at least one objective field to update.');

  const workspace = resolve(dir);
  const file = join(workspace, controlFile(control));

  function update() {
    const state = readControl(workspace, control);
    const before = state.objectives[objectiveId];
    const updated = controlSchema.parse({
      ...state,
      objectives: { ...state.objectives, [objectiveId]: { ...before, ...patch } },
    });
    for (const row of control.objectives) validateOdp(row, updated.objectives[row.objective_id]);
    return { updated, before, after: updated.objectives[objectiveId] };
  }

  if (dryRun) {
    const { before, after } = update();
    return { dry_run: true, file, objective_id: objectiveId, before, after };
  }

  return writeControls([file], () => {
    const { updated } = update();
    return {
      result: { dry_run: false, file, objective_id: objectiveId, bytes: Buffer.byteLength(controlYaml(updated)) },
      updates: new Map([[file, updated]]),
    };
  }, false);
}

export function setBatch(data: Dataset, dir: string, dryRun: boolean) {
  const payload = objectiveSetBatchSchema.parse(JSON.parse(readFileSync(0, 'utf8')));
  const updates = Array.isArray(payload) ? payload : payload.updates;
  const workspace = resolve(dir);
  const groups = new Map<string, {
    control: Dataset['controls'][number];
    patches: { objective: Objective; patch: Partial<ObjectiveState> }[];
  }>();

  for (const { objective_id, ...patch } of updates) {
    const objective = get(data, objective_id, false);
    if (!('objective_id' in objective)) throw new Error(`Expected an objective ID, received "${objective_id}".`);
    validateOdp(objective, { odp_required: objective.odp_required, odp_value: patch.odp_value ?? '' });
    const control = data.controls.find(item => item.id === objective.control_id)!;
    const file = join(workspace, controlFile(control));
    const group = groups.get(file) ?? { control, patches: [] };
    group.patches.push({ objective, patch });
    groups.set(file, group);
  }

  const files = [...groups.keys()];
  return writeControls(files, () => {
    const pending = new Map<string, ControlState>();
    const objectives = new Set<string>();
    const preview = [];
    for (const [file, { control, patches }] of groups) {
      const state = readControl(workspace, control);
      const before = dryRun ? { ...state.objectives } : undefined;
      const ids = new Set<string>();
      for (const { objective, patch } of patches) {
        const id = objective.objective_id;
        state.objectives[id] = { ...state.objectives[id], ...patch };
        ids.add(id);
        objectives.add(id);
      }
      const updated = controlSchema.parse(state);
      for (const objective of control.objectives) validateOdp(objective, updated.objectives[objective.objective_id]);
      pending.set(file, updated);
      if (before) preview.push({
        file,
        objectives: [...ids].map(id => ({ objective_id: id, before: before[id], after: updated.objectives[id] })),
      });
    }
    return {
      result: {
        dry_run: dryRun,
        updated_objectives: objectives.size,
        updated_files: files.length,
        ...(dryRun && { files: preview }),
      },
      updates: pending,
    };
  }, dryRun);
}
