import { isDeepStrictEqual } from 'node:util';
import type { Assessment } from '../assessment.js';
import { assurance, currentCapture, snapshot } from '../assurance.js';
import type { Artifact } from '../assurance-schema.js';
import { validateFiles, type Workspace } from '../workspace-schema.js';
import { adapterFor, type ParsedReport } from './catalog.js';

type Observation = Assessment['decisions'][number]['observations'][number];
type Link = NonNullable<Observation['result_ref']>;
type Row = ParsedReport['results'][number];

function observed(report: ParsedReport, row: Row) {
  return 'observed_at' in row ? row.observed_at : report.observed_at;
}

function stream(item: Artifact, target: Link | Row) {
  const o = item.origin!;
  const id = o.adapter === 'maester' ? target.check_id.toLowerCase() : target.check_id;
  return JSON.stringify([o.adapter, o.producer, o.tenant, target.subject, id]);
}

export function resultReader(root: string, ws: Workspace) {
  const items = assurance(ws).artifacts;
  const byId = new Map(items.map(item => [item.artifact_id, item]));
  const cache = new Map<Artifact, ParsedReport>();
  function parse(item: Artifact) {
    const prior = cache.get(item);
    if (prior) return prior;
    if (!item.origin) throw new Error('Expected integration artifact');
    const report = adapterFor(item.origin.adapter).parse(snapshot(root, item));
    if (!isDeepStrictEqual(report.origin, item.origin)) throw new Error('Integration origin mismatch');
    cache.set(item, report);
    return report;
  }
  function resolve(o: Observation) {
    if (!o.result_ref) return;
    const item = byId.get(o.artifact_ids![0]);
    if (!item?.origin) throw new Error('Expected integration artifact');
    const report = parse(item);
    const row = report.results.find(r => r.check_id === o.result_ref!.check_id && r.subject === o.result_ref!.subject);
    if (!row) throw new Error('Unknown check or subject in pinned report');
    return { item, report, row };
  }

  const index = new Map<string, { item: Artifact; report: ParsedReport; row: Row }[]>();
  let indexed = false;
  function changes(o: Observation) {
    const pinned = resolve(o);
    if (!pinned) return [];
    if (!indexed) {
      validateFiles(ws, root);
      for (const item of items) {
        if (!item.origin) continue;
        const report = parse(item);
        for (const row of report.results) {
          const key = stream(item, row);
          const entries = index.get(key) ?? [];
          entries.push({ item, report, row });
          index.set(key, entries);
        }
      }
      indexed = true;
    }
    const { item, report, row } = pinned;
    const events = [];
    for (const next of index.get(stream(item, row))!) {
      if (next.item === item) continue;
      const observed_at = observed(next.report, next.row);
      const delta = Date.parse(observed_at) - Date.parse(observed(report, row));
      if (delta < 0) continue;
      const reason = !delta ? 'ambiguous_result_time'
        : next.report.tool_version !== report.tool_version ? 'external_version_changed'
        : next.row.status === 'fail' ? 'conflicting_newer_result' : 'newer_external_result';
      events.push({ import_id: next.item.artifact_id, evidence_id: next.item.evidence_id,
        observed_at, tool_version: next.report.tool_version, result: next.row, reason });
    }
    return events;
  }

  function review(o: Observation, proposed: string) {
    const pinned = resolve(o);
    if (!pinned) return [];
    const { item, report, row } = pinned;
    const reasons = new Set<string>();
    if (proposed === 'MET' && row.status !== 'pass') reasons.add('external_result_not_passed');
    const latest = items.findLast(a => a.evidence_id === item.evidence_id)!;
    if (!currentCapture(root, ws, latest.artifact_id) || !latest.origin ||
      latest.origin.adapter !== report.origin.adapter || latest.origin.producer !== report.origin.producer ||
      latest.origin.tenant !== report.origin.tenant) reasons.add('recheck_evidence');

    // Compare every event with the reviewed baseline. A later pass cannot erase an intervening failure.
    for (const event of changes(o)) reasons.add(event.reason);
    return [...reasons];
  }
  return { resolve, review, changes };
}
