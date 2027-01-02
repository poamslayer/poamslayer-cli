import { resultReader } from './integrations/links.js';
import { verifyClosure } from './assurance.js';
import { revise } from './revisions.js';
import { closeSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { mutate, status } from './output.js';
import { implementationSchema, workspaceSchema, validateFiles, type Workspace } from './workspace-schema.js';

const filename = 'workspace.yaml';

export function yaml(data: unknown) {
  return stringify(data, { lineWidth: 0, aliasDuplicateObjects: false });
}

function fileIn(dir: string, name: string) {
  return lstatSync(join(dir, name), { throwIfNoEntry: false });
}

function rejectLegacy(dir: string) {
  if (fileIn(dir, 'environment.yaml')) {
    throw new Error(`Legacy workspace at ${dir}. Keep it intact and migrate into a separate directory. See docs/migration.md.`);
  }
}

export function directory(dir?: string) {
  let current = resolve(dir ?? '.');
  while (true) {
    rejectLegacy(current);
    const file = fileIn(current, filename);
    if (file) {
      if (!file.isFile()) throw new Error(`${join(current, filename)} must be a regular file.`);
      return current;
    }
    if (dir !== undefined || dirname(current) === current) {
      throw new Error(`No ${filename} found. Run init or supply --dir.`);
    }
    current = dirname(current);
  }
}

export function readWorkspace(dir: string): Workspace {
  const path = join(dir, filename);
  try {
    return workspaceSchema.parse(parse(readFileSync(path, 'utf8')));
  } catch (err) {
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// A single exclusive staging file serializes read-modify-write operations.
// Creation uses a hard link so a concurrent init cannot replace another file.
function commit(dir: string, create: boolean, prepare: () => Workspace | undefined) {
  const dest = join(dir, filename);
  const stage = dest + '.tmp';
  const fd = openSync(stage, 'wx', 0o600);
  let published = false;
  try {
    const next = prepare();
    if (!next) return;
    writeFileSync(fd, yaml(next));
    if (create) linkSync(stage, dest);
    else {
      renameSync(stage, dest);
      published = true;
    }
    return next;
  } finally {
    closeSync(fd);
    if (!published) unlinkSync(stage);
  }
}

export function init(customer: string, dir: string | undefined, dryRun: boolean) {
  const target = resolve(dir ?? '.');
  rejectLegacy(target);
  if (fileIn(target, filename)) throw new Error(`${join(target, filename)} already exists.`);
  const initial = workspaceSchema.parse({
    schema_version: 1, customer_name: customer, components: [], implementations: [], evidence: [], poams: [],
  });
  return mutate(dryRun, initial, () => {
    mkdirSync(target, { recursive: true });
    return commit(target, true, () => initial)!;
  });
}

export const unchanged = Symbol('unchanged');

export function update(dir: string, dryRun: boolean, edit: (current: Workspace) => unknown) {
  let retained: Workspace | undefined;
  const prepare = () => {
    const current = readWorkspace(dir);
    if (current.authority || fileIn(dir, '.authority.json')) throw new Error('Protected workspace requires writer');
    const edited = edit(current);
    if (edited === unchanged) { retained = current; return undefined; }
    const next = revise(current, edited);
    if (next.authority) throw new Error('Cannot import writer history');
    validateFiles(next, dir);
    const reader = resultReader(dir, next);
    for (const assessment of next.assessments ?? []) {
      for (const decision of assessment.decisions) decision.observations.forEach(reader.resolve);
    }
    for (const book of next.remediation ?? []) {
      const old = current.remediation?.find(b => b.assessment_id === book.assessment_id);
      for (const f of book.findings) {
        const count = old?.findings.find(prev => prev.finding_id === f.finding_id)?.history.length ?? 0;
        for (const e of f.history.slice(count)) {
          if (e.status === 'closed' && e.artifact_id) verifyClosure(dir, next, e.artifact_id);
        }
      }
    }
    return next;
  };
  if (dryRun) {
    status('Dry run. No changes written.');
    return prepare() ?? retained!;
  }
  return commit(dir, false, prepare) ?? retained!;
}

export function setImplementation(current: Workspace, id: string, input: unknown) {
  const patch = z.record(z.string(), z.unknown()).parse(input);
  if ('objective_id' in patch && patch.objective_id !== id) throw new Error('Conflicting objective_id.');
  const previous = current.implementations.find(row => row.objective_id === id);
  const applicability = 'applicability' in patch ? patch.applicability : previous?.applicability;
  // A change of applicability starts a new branch. Never carry an old claim
  // or a previous rationale into a different decision.
  const base = applicability === previous?.applicability ? previous : undefined;
  const defaults = applicability === 'applicable' ? { component_ids: [], evidence: [] } : {};
  const row = implementationSchema.parse({ ...defaults, ...base, ...patch, objective_id: id });
  return { ...current, implementations: upsert(current.implementations, row, 'objective_id') };
}

export function upsert<T, K extends keyof T>(rows: readonly T[], item: T, key: K) {
  const result = [...rows];
  const index = result.findIndex(row => row[key] === item[key]);
  if (index < 0) result.push(item);
  else result[index] = item;
  return result;
}

export function writerTransaction(dir: string, dry: boolean, prepare: () => Workspace | undefined) {
  if (dry) prepare();
  else commit(dir, false, prepare);
}
