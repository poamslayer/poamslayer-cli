import { closeSync, fstatSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { stringify } from 'yaml';
import type { Dataset } from './data.js';
import { get } from './lookup.js';
import { controlFile, readControl, validateOdp } from './workspace-read.js';
import { controlSchema, objectivePatchSchema, objectiveSetSchema } from './workspace-schema.js';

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

  // Reserve the staged file before reading so cooperating writers cannot lose updates.
  const staged = `${file}.poamslayer-tmp`;
  const mode = statSync(file).mode & 0o777;
  const fd = openSync(staged, 'wx', mode);
  let published = false;
  try {
    const { updated } = update();
    writeFileSync(fd, stringify(updated, { lineWidth: 0, aliasDuplicateObjects: false }), 'utf8');
    renameSync(staged, file);
    published = true;
    return { dry_run: false, file, objective_id: objectiveId, bytes: fstatSync(fd).size };
  } finally {
    closeSync(fd);
    if (!published) unlinkSync(staged);
  }
}
