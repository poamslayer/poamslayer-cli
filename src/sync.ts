import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { statusResponsibilityError } from './domain.js';
import { loadProfiles, type Dataset } from './data.js';
import { controlFile, loadWorkspace } from './workspace-read.js';
import { writeControls } from './control-write.js';
import { createResolver, exceptionKey } from './resolver.js';
import type { ControlState, ObjectiveState } from './workspace-schema.js';

type Exception = ObjectiveState['exceptions'][number];

function reconcileExceptions(before: Exception[], required: Exception[]) {
  const unused = new Set(before);
  let added = 0;
  const exceptions = required.map(expected => {
    const candidates = [...unused].filter(item => item.asset_id === expected.asset_id);
    const match = candidates.find(item => exceptionKey(item) === exceptionKey(expected))
      ?? (candidates.length === 1 && required.filter(item => item.asset_id === expected.asset_id).length === 1
        && !candidates[0].key
        && !/^(Separate mechanism required|Document application-level permissions) \(/.test(candidates[0].reason)
        ? candidates[0] : undefined);
    if (match) {
      unused.delete(match);
      return expected.key && !match.key ? { ...match, key: expected.key } : match;
    }
    added++;
    return expected;
  });
  return { exceptions, added, removed: unused.size };
}

function legacyDerived(mechanism: string, knownProducts: Set<string>) {
  const entries = mechanism.split('; ').map(value => value.match(/^(.+) \((E(?:\/I)?(?:\/S)?|I(?:\/S)?|S)\)$/));
  if (!entries.every(entry => entry && knownProducts.has(entry[1]))) return undefined;
  const roles = entries.flatMap(entry => entry![2].split('/'));
  const responsibility = roles.includes('I') ? (roles.includes('E') || roles.includes('S') ? 'shared' : 'inherited') : 'osc';
  return { mechanism, responsibility };
}

export function sync(data: Dataset, dir: string, dryRun: boolean) {
  const workspace = resolve(dir);
  const files = data.controls.map(control => join(workspace, controlFile(control)));
  return writeControls(files, () => {
    const { environment, controls, errors } = loadWorkspace(data, workspace);
    if (!environment || errors.length) throw new Error(errors.map(issue => issue.message).join('\n'));

    const resolveObjective = createResolver(environment);
    const knownProducts = new Set([
      ...Object.keys(loadProfiles()),
      ...Object.values(environment.control_planes).map(plane => plane.product),
    ]);
    const updates = new Map<string, ControlState>();
    const summary = { dry_run: dryRun, updated_files: 0, added_exceptions: 0, removed_stale_exceptions: 0, updated_targets: 0 };

    for (const { control, state } of controls) {
      for (const objective of control.objectives) {
        const resolved = resolveObjective(objective);
        const row = state.objectives[objective.objective_id];
        const before = row.auto_derived ?? legacyDerived(row.mechanism, knownProducts);
        const { exceptions, added, removed } = reconcileExceptions(row.exceptions, resolved.exceptions);
        const updated = {
          ...row,
          target_assets: resolved.target_assets,
          exceptions,
          mechanism: !row.mechanism.trim() || row.mechanism === before?.mechanism ? resolved.mechanism : row.mechanism,
          responsibility: !statusResponsibilityError(row.status, resolved.responsibility)
            && (!row.responsibility || row.responsibility === (before?.responsibility ?? 'osc'))
            ? resolved.responsibility : row.responsibility,
          auto_derived: { mechanism: resolved.mechanism, responsibility: resolved.responsibility },
        };
        summary.added_exceptions += added;
        summary.removed_stale_exceptions += removed;
        if (!isDeepStrictEqual(row.target_assets, updated.target_assets)) summary.updated_targets++;
        if (!isDeepStrictEqual(row, updated)) {
          state.objectives[objective.objective_id] = updated;
          updates.set(join(workspace, controlFile(control)), state);
        }
      }
    }
    summary.updated_files = updates.size;
    return { result: summary, updates };
  }, dryRun);
}
