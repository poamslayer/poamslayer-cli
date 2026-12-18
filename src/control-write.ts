import { closeSync, openSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { stringify } from 'yaml';
import type { ControlState } from './workspace-schema.js';

export function writeControls<T>(
  files: string[],
  prepare: () => { result: T; updates: Map<string, ControlState> },
  dryRun: boolean,
): T {
  if (dryRun) return prepare().result;

  // Use the same exclusive staging paths for set, batch set, and sync.
  const staged = new Map<string, { fd: number; path: string; published: boolean }>();
  try {
    for (const file of [...files].sort()) {
      const path = `${file}.poamslayer-tmp`;
      const fd = openSync(path, 'wx', statSync(file).mode & 0o777);
      staged.set(file, { fd, path, published: false });
    }
    const { result, updates } = prepare();
    for (const [file, state] of updates) {
      writeFileSync(staged.get(file)!.fd, controlYaml(state), 'utf8');
    }
    for (const file of updates.keys()) {
      const entry = staged.get(file)!;
      renameSync(entry.path, file);
      entry.published = true;
    }
    return result;
  } finally {
    for (const { fd, path, published } of staged.values()) {
      closeSync(fd);
      if (!published) unlinkSync(path);
    }
  }
}

export function controlYaml(state: ControlState) {
  return stringify(state, { lineWidth: 0, aliasDuplicateObjects: false });
}
