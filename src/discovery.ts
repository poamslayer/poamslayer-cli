import { closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { environmentSchema, type Environment } from './workspace-schema.js';
import { readYaml } from './workspace-read.js';
import { contract } from './registers.js';

export function pendingContracts(env: Environment) {
  return (env.contracts ?? [])
    .filter((c) => c.outcome === 'potentially_cui_notice_sent' || c.export_control === 'pending')
    .map((c) => ({
      code: 'pending_determination',
      message: `${c.id} — ${c.outcome}, export review ${c.export_control}. Follow up with ${c.owner} via ${c.escalation}.`,
    }));
}

export function readEnvironment(dir: string) {
  return readYaml(join(dir, 'environment.yaml'), environmentSchema);
}

// Edit just the requested register, preserving unrelated YAML comments and user formatting.
export function updateRegister(
  dir: string,
  kind: 'contracts',
  id: string,
  input: unknown,
  dry: boolean,
  add = false,
) {
  const file = join(dir, 'environment.yaml');
  const stat = lstatSync(file);
  if (!stat.isFile()) throw new Error('Expected a regular environment.yaml file.');
  const staging = file + '.poamslayer-tmp';
  const fd = dry ? undefined : openSync(staging, 'wx', stat.mode & 0o777);
  let published = false;
  try {
    const doc = parseDocument(readFileSync(file, 'utf8'));
    if (doc.errors.length) throw doc.errors[0];
    const env = environmentSchema.parse(doc.toJS());
    const patch = input && typeof input === 'object' && !Array.isArray(input) ? input : undefined;
    if (!patch) throw new Error('Expected a JSON object.');
    const rows = env.contracts ?? [];
    const index = rows.findIndex((c) => c.id === id);
    if (add === index >= 0) throw new Error(add ? 'Duplicate contract ID.' : 'Unknown contract ID.');
    const before = rows[index];
    const after = contract.parse({ ...before, ...patch, id });
    doc.setIn([kind, index < 0 ? rows.length : index], after);
    environmentSchema.parse(doc.toJS());
    if (fd !== undefined) {
      writeFileSync(fd, doc.toString({ lineWidth: 0 }));
      renameSync(staging, file);
      published = true;
    }
    return { dry_run: dry, before, after };
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
      if (!published) unlinkSync(staging);
    }
  }
}
