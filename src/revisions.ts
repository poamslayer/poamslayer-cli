import { isDeepStrictEqual as same } from 'node:util';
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
  const topology = same(current.topology, next.topology) ? undefined : current.topology;
  const implementations = current.implementations.filter(old =>
    !same(old, next.implementations.find(i => i.objective_id === old.objective_id)));
  const assessments = (current.assessments ?? []).filter(old =>
    !same(old, next.assessments?.find(a => a.assessment_id === old.assessment_id)));
  const remediation = (current.remediation ?? []).filter(old =>
    !same(old, next.remediation?.find(b => b.assessment_id === old.assessment_id)));
  const revision = history.length + 1;
  for (const previous of current.assessments ?? []) {
    const id = previous.assessment_id;
    const draft = next.assessments?.find(a => a.assessment_id === id);
    const book = next.remediation?.find(b => b.assessment_id === id);
    const prior = current.remediation?.find(b => b.assessment_id === id);
    for (const f of book?.findings ?? []) {
      const original = prior?.findings.find(item => item.finding_id === f.finding_id);
      if (!original || original.objective_id !== f.objective_id || original.observation !== f.observation) continue;
      const old = previous.decisions.find(d => d.objective_id === f.objective_id);
      if (original.origin_revision) f.origin_revision = original.origin_revision;
      else if (!same(old, draft?.decisions.find(d => d.objective_id === f.objective_id))) f.origin_revision = revision;
    }
  }
  if (topology || implementations.length || assessments.length || remediation.length) {
    next.history = [...history, { revision, topology, implementations, assessments, remediation }];
  }
  return workspaceSchema.parse(next);
}
