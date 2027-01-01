import { covers, sameCaptures } from './coverage.js';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Artifact, Assurance, Run } from './assurance-schema.js';
import { validatorFor } from './validators/registry.js';
import { validateFiles, type Workspace } from './workspace-schema.js';

export function assurance(ws: Workspace): Assurance {
  return ws.assurance ?? { requirements: [], artifacts: [], runs: [] };
}

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const location = (dir: string, digest: string) => join(dir, '.poamslayer-' + digest + '.artifact');

export function snapshot(dir: string, item: Artifact) {
  const path = location(dir, item.sha256);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error('Artifact missing or unsafe: ' + item.artifact_id);
  const bytes = readFileSync(path);
  if (hash(bytes) !== item.sha256 || bytes.length !== item.bytes) throw new Error('Artifact integrity failure: ' + item.artifact_id);
  return bytes;
}

function changed(dir: string, ws: Workspace, item: Artifact) {
  const source = ws.evidence.find(e => e.evidence_id === item.evidence_id);
  return source?.path !== item.source || source.collected_at !== item.collected_at ||
    hash(readFileSync(join(dir, item.source))) !== item.sha256;
}

export function currentCapture(dir: string, ws: Workspace, id: string) {
  const artifacts = assurance(ws).artifacts;
  const item = artifacts.find(a => a.artifact_id === id);
  if (!item || artifacts.findLast(a => a.evidence_id === item.evidence_id) !== item) return false;
  snapshot(dir, item);
  return !changed(dir, ws, item);
}

export function verifyClosure(dir: string, ws: Workspace, id: string) {
  const item = assurance(ws).artifacts.find(a => a.artifact_id === id);
  if (!item || changed(dir, ws, item)) throw new Error('Recapture changed closure evidence');
  snapshot(dir, item);
}

export function verifyArtifacts(dir: string, ws: Workspace) {
  const latest = new Map<string, Artifact>();
  for (const item of assurance(ws).artifacts) {
    snapshot(dir, item);
    latest.set(item.evidence_id, item);
  }
  for (const item of latest.values()) {
    if (changed(dir, ws, item)) throw new Error('Evidence changed since capture: ' + item.evidence_id);
  }
}

export function prepareCapture(dir: string, ws: Workspace, id: string, limit = Infinity) {
  validateFiles(ws, dir);
  const source = ws.evidence.find(e => e.evidence_id === id);
  if (!source?.path) throw new Error('Expected evidence with an attachment: ' + id);
  const file = join(dir, source.path);
  if (statSync(file).size > limit) throw new Error('Attachment exceeds byte limit: ' + limit);
  const bytes = readFileSync(file);
  if (bytes.length > limit) throw new Error('Attachment exceeds byte limit: ' + limit);
  const sha256 = hash(bytes);
  const item: Artifact = { artifact_id: randomUUID(), evidence_id: id, source: source.path,
    captured_at: new Date().toISOString(), collected_at: source.collected_at, sha256, bytes: bytes.length };
  const path = location(dir, sha256);
  if (lstatSync(path, { throwIfNoEntry: false })) snapshot(dir, item);
  return { item, bytes, persist() {
    if (lstatSync(path, { throwIfNoEntry: false })) snapshot(dir, item);
    else writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
  } };
}

export function capture(dir: string, ws: Workspace, id: string, dryRun: boolean): Artifact {
  const pending = prepareCapture(dir, ws, id);
  if (!dryRun) pending.persist();
  return pending.item;
}

export function evaluate(dir: string, ws: Workspace, id: string): Run {
  validateFiles(ws, dir);
  const data = assurance(ws);
  const request = data.requirements.find(r => r.request_id === id);
  if (!request) throw new Error('Unknown evidence request: ' + id);
  const latest = new Map(data.artifacts.map(a => [a.evidence_id, a]));
  const time = new Date();
  const artifact_ids: string[] = [];
  const inputs = new Map<string, Buffer>();
  const reasons: string[] = [];
  for (const [role, evidenceId] of Object.entries(request.inputs)) {
    const item = latest.get(evidenceId);
    if (!item) {
      reasons.push('uncaptured:' + role);
      continue;
    }
    artifact_ids.push(item.artifact_id);
    inputs.set(role, snapshot(dir, item));
    if (changed(dir, ws, item)) reasons.push('source_changed:' + role);
    if (request.max_age_days !== undefined) {
      if (!item.collected_at) reasons.push('unknown_age:' + role);
      else {
        const days = (Date.parse(time.toISOString().slice(0, 10)) - Date.parse(item.collected_at)) / 86400000;
        if (days < 0 || days > request.max_age_days) reasons.push('outside_window:' + role);
      }
    }
  }
  const coverage = request.coverage;
  if (coverage) {
    const boundary = ws.topology?.boundaries.find(b => b.boundary_id === coverage.boundary_id);
    if (!covers(coverage, boundary)) reasons.push('boundary_mismatch');
    if (!sameCaptures(coverage.artifact_ids, artifact_ids)) reasons.push('coverage_changed');
  }
  const rule = validatorFor(request.validator);
  const outcome = reasons.length ? { result: 'inconclusive', reasons, observations: [] } : rule.evaluate(inputs);
  return rule.run.parse({ run_id: randomUUID(), evaluated_at: time.toISOString(),
    validator_version: rule.summary.version, request, artifact_ids, ...outcome });
}
