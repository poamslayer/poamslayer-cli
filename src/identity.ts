import { createHash } from 'node:crypto';
import type { Assessment } from './assessment.js';
import type { Workspace } from './workspace-schema.js';

type Decision = Assessment['decisions'][number];
type Finding = NonNullable<Workspace['remediation']>[number]['findings'][number];

function key(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function scope(a: Assessment) {
  return [a.assessment_id, a.assessment_type, a.methodology, a.scope, a.boundary?.boundary_id, a.boundary?.revision];
}

export function identify(a: Assessment, d: Decision, previous: Decision | undefined, sequence: number) {
  d.decision_id = key('decision', scope(a), d.objective_id);
  const counts = new Map<string, number>();
  for (const o of d.observations) {
    const source = key(d.decision_id, o.reference, o.method, o.run_id);
    const n = counts.get(source) ?? 0;
    counts.set(source, n + 1);
    o.observation_id = key('observation', source, n);
  }
  if (d.proposed === 'NOT_MET') {
    const prior = previous?.decision_id === d.decision_id ? previous.occurrence_id : undefined;
    d.occurrence_id = prior ?? key('occurrence', d.decision_id, sequence);
  } else delete d.occurrence_id;
  d.revision_id = key('revision', d.decision_id, d.occurrence_id, d.proposed, d.reviewer, d.rationale,
    d.population_review, d.observations.map(o => [o.observation_id, o.note, o.final, ...(o.result_ref ? [o.result_ref] : []), ...[...(o.artifact_ids ?? [])].sort()]));
}

export function binding(a: Assessment, f: Finding) {
  const d = a.decisions.find(item => item.objective_id === f.objective_id);
  if (!d || d.proposed !== 'NOT_MET') return;
  const matches = d.observations.filter(o => o.reference === f.observation);
  if (matches.length !== 1) return;
  const observation_id = matches[0].observation_id;
  if (!d.decision_id || !d.occurrence_id || !observation_id) return;
  return { decision_id: d.decision_id, occurrence_id: d.occurrence_id, observation_id,
    plan_id: key('plan', a.assessment_id, f.finding_id, d.occurrence_id) };
}

// Pre-identity archives remain byte-for-byte unchanged. Use their ledger position as a legacy seed.
export function archivedBinding(ws: Workspace, assessmentId: string, f: Finding) {
  const snapshot = ws.history?.find(h => h.revision === f.origin_revision)
    ?.assessments.find(a => a.assessment_id === assessmentId);
  if (!snapshot) return;
  const a = structuredClone(snapshot);
  for (const d of a.decisions) if (!d.decision_id) identify(a, d, undefined, -f.origin_revision!);
  return binding(a, f);
}
