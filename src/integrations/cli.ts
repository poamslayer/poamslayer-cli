import type { Command } from 'commander';
import { isDeepStrictEqual } from 'node:util';
import { assurance, prepareCapture, snapshot } from '../assurance.js';
import type { Artifact } from '../assurance-schema.js';
import { readWorkspace, unchanged, update } from '../workspace.js';
import { adapterFor, eventKey, integrations, type ParsedReport } from './catalog.js';

function receipt(item: Artifact, parsed: ParsedReport) {
  if (!item.origin) throw new Error('Expected integration artifact');
  if (!isDeepStrictEqual(parsed.origin, item.origin)) throw new Error('Integration origin mismatch');
  return { import_id: item.artifact_id, evidence_id: item.evidence_id, sha256: item.sha256,
    captured_at: item.captured_at, ...parsed, unmapped_checks: [...new Set(parsed.results.map(row => row.check_id))],
    warnings: ['unreviewed_external_results'] };
}

function storedReceipt(root: string, item: Artifact) {
  if (!item.origin) throw new Error('Expected integration artifact');
  return receipt(item, adapterFor(item.origin.adapter).parse(snapshot(root, item)));
}

export function registerIntegrations(cli: Command, dir: () => string, dry: () => boolean, send: (v: unknown) => void) {
  const group = cli.command('integrations').description('Discover offline adapters and import external evidence');
  group.command('list').description('List available adapters').action(() => send(integrations));
  group.command('get <adapter>').description('Inspect the adapter and its input schema').action(id => send(adapterFor(id)));
  group.command('status [import-id]').description('List imports or inspect one verified snapshot').action(id => {
    const root = dir();
    const imports = assurance(readWorkspace(root)).artifacts.filter(item => item.origin);
    if (!id) return send(imports.map(item => ({ import_id: item.artifact_id, evidence_id: item.evidence_id, origin: item.origin })));
    const item = imports.find(a => a.artifact_id === id);
    if (!item) throw new Error('Unknown import: ' + id);
    send(storedReceipt(root, item));
  });
  group.command('import <adapter>').description('Capture a registered report without changing assessment decisions')
    .requiredOption('--evidence <id>', 'Workspace evidence ID')
    .requiredOption('--tenant <id>', 'Expected tenant ID from the collection context')
    .action((id, options) => {
      const adapter = adapterFor(id);
      const root = dir();
      const preview = dry();
      let result: unknown;
      update(root, preview, ws => {
        const data = assurance(ws);
        const pending = prepareCapture(root, ws, options.evidence, adapter.max_bytes);
        const parsed = adapter.parse(pending.bytes);
        if (parsed.origin.tenant !== adapter.normalizeTenant(options.tenant)) throw new Error('Report tenant differs from expected tenant');
        const key = eventKey(parsed.origin);
        const prior = data.artifacts.find(item => item.origin && eventKey(item.origin) === key);
        if (prior) {
          if (prior.sha256 !== pending.item.sha256) throw new Error('Conflicting bytes for an existing integration event');
          result = { ...storedReceipt(root, prior), duplicate: true, dry_run: preview };
          return unchanged;
        }
        const item = { ...pending.item, origin: parsed.origin };
        result = { ...receipt(item, parsed), duplicate: false, dry_run: preview,
          ...(preview ? { import_id: null, captured_at: null } : {}) };
        if (!preview) pending.persist();
        return { ...ws, assurance: { ...data, artifacts: [...data.artifacts, item] } };
      });
      send(result);
    });
}
