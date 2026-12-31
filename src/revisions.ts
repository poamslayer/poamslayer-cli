import { isDeepStrictEqual as same } from 'node:util';
import { archivedBinding, binding, identify } from './identity.js';
import { checkRevisions } from './topology.js';
import { workspaceInput, workspaceSchema, type Workspace } from './workspace-schema.js';

export function revise(current: Workspace, input: unknown): Workspace {
  const next = workspaceInput.parse(input);
  if (next.history && !same(current.history, next.history)) throw new Error('Cannot replace revision history');
  const history = current.history ?? [];
  if (history.length) next.history = history;
  if (!same(current.topology, next.topology)) {
    for (const entry of history) checkRevisions(entry.topology, next.topology);
    checkRevisions(current.topology, next.topology);
  }
  const revision = history.length + 1;
  current = structuredClone(current);
  for (const a of current.assessments ?? []) {
    for (const d of a.decisions) if (!d.decision_id) identify(a, d, undefined, 0);
  }
  for (const a of next.assessments ?? []) {
    const prior = current.assessments?.find(item => item.assessment_id === a.assessment_id);
    for (const d of a.decisions) {
      identify(a, d, prior?.decisions.find(item => item.objective_id === d.objective_id), revision);
    }
  }
  for (const book of next.remediation ?? []) {
    const id = book.assessment_id;
    const draft = next.assessments?.find(a => a.assessment_id === id);
    if (!draft) continue;
    const previous = current.assessments?.find(a => a.assessment_id === id);
    const prior = current.remediation?.find(b => b.assessment_id === id);
    const past = history.flatMap(h => h.remediation.filter(b => b.assessment_id === id).flatMap(b => b.findings));
    for (const f of book.findings) {
      const original = prior?.findings.find(item => item.finding_id === f.finding_id);
      const active = binding(draft, f);
      const repeat = [...history.flatMap(h => h.assessments), ...(current.assessments ?? [])]
        .some(a => a.assessment_id === id && a.decisions.some(d => d.objective_id === f.objective_id &&
          d.proposed === 'NOT_MET' && d.occurrence_id !== active?.occurrence_id));
      if (!original) {
        if (past.some(item => item.finding_id === f.finding_id) || f.origin_revision ||
          (f.link && !same(f.link, active))) throw new Error('Use a new finding ID for a new occurrence');
        f.capture_count = current.assurance?.artifacts.length ?? 0;
        if (repeat && f.history.some(e => e.status === 'closed')) throw new Error('Start recurrence with fresh work');
        f.link = active;
        continue;
      }
      if (original.objective_id !== f.objective_id || original.observation !== f.observation) {
        throw new Error('Cannot retarget a finding. Use a new finding ID');
      }
      const source = original.origin_revision ? archivedBinding(current, id, original) :
        previous && binding(previous, original);
      if (!source || (f.link && !same(f.link, source)) ||
        (f.origin_revision && f.origin_revision !== original.origin_revision)) {
        throw new Error('Cannot replace a finding link');
      }
      f.capture_count = original.capture_count ?? current.assurance?.artifacts.length ?? 0;
      if (!same(original.history, f.history.slice(0, original.history.length))) {
        throw new Error('Append finding events without changing prior history');
      }
      const added = f.history.slice(original.history.length);
      if (added.length && (original.origin_revision || !same(source, active))) {
        throw new Error('Cannot append events to a historical finding');
      }
      for (const event of added) {
        if (!repeat || event.status !== 'closed') continue;
        const artifacts = current.assurance?.artifacts ?? [];
        const proof = artifacts.slice(f.capture_count).find(a => a.artifact_id === event.artifact_id);
        const used = [...past, ...(prior?.findings ?? [])].filter(item => item.objective_id === f.objective_id)
          .flatMap(item => item.history.flatMap(e => e.status === 'closed' ? e.evidence_ids : []));
        if (event.occurrence_id !== source.occurrence_id || !proof || !event.evidence_ids.includes(proof.evidence_id) ||
          used.includes(proof.evidence_id) ||
          artifacts.findLast(a => a.evidence_id === proof.evidence_id) !== proof ||
          artifacts.slice(0, f.capture_count).some(a => a.sha256 === proof.sha256)) {
          throw new Error('Recurring closure requires this occurrence ID and a fresh evidence snapshot');
        }
      }
      f.link = source;
      if (original.origin_revision) f.origin_revision = original.origin_revision;
      else if (!same(source, active)) f.origin_revision = revision;
    }
  }
  const topology = same(current.topology, next.topology) ? undefined : current.topology;
  const implementations = current.implementations.filter(old =>
    !same(old, next.implementations.find(i => i.objective_id === old.objective_id)));
  const assessments = (current.assessments ?? []).filter(old =>
    !same(old, next.assessments?.find(a => a.assessment_id === old.assessment_id)));
  const remediation = (current.remediation ?? []).filter(old =>
    !same(old, next.remediation?.find(b => b.assessment_id === old.assessment_id)));
  if (topology || implementations.length || assessments.length || remediation.length) {
    next.history = [...history, { revision, topology, implementations, assessments, remediation }];
  }
  return workspaceSchema.parse(next);
}
