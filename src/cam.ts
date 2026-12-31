import { allocationReview, allocationSchema } from './allocation.js';
import { z } from 'zod';
import { objectives, objectiveSchema, text, uniqueList, type Objective } from './data.js';
import { implementationStatus, type Workspace } from './workspace-schema.js';

export const camRowSchema = objectiveSchema.safeExtend({
  applicability: z.enum(['unrecorded', 'undetermined', 'applicable', 'not_applicable']),
  status: implementationStatus.nullable(),
  candidate_ids: uniqueList(text, 0),
  assigned_ids: uniqueList(text, 0),
  allocations: z.array(allocationSchema).optional(),
  unmatched_ids: uniqueList(text, 0),
  missing_evidence: z.array(text),
  gaps: uniqueList(z.enum(['unrecorded', 'undetermined', 'unassigned', 'missing_evidence', 'review_inheritance']), 0),
});

type Row = z.infer<typeof camRowSchema>;

export function cam(workspace: Workspace) {
  const implementations = new Map(workspace.implementations.map(i => [i.objective_id, i]));
  function explain(objective: Objective) {
    const implementation = implementations.get(objective.objective_id) ?? null;
    const applicable = implementation?.applicability === 'applicable' ? implementation : null;
    const matches = workspace.components.flatMap(component => {
      const categories = component.categories.filter(c => objective.component_categories.includes(c));
      return categories.length ? [{ component_id: component.component_id, categories }] : [];
    });
    const candidates = matches.map(m => m.component_id);
    const assigned = applicable?.component_ids ?? [];
    const applicability = implementation?.applicability ?? 'unrecorded';
    const evidence = implementation?.applicability === 'undetermined' ? [] : implementation?.evidence ?? [];
    const missing = evidence.flatMap(link => link.status === 'missing' ? [link.needed] : []);
    const gaps: Row['gaps'] = [];
    if (applicability === 'unrecorded' || applicability === 'undetermined') gaps.push(applicability);
    if (applicable && !assigned.length && !applicable.allocations?.length) gaps.push('unassigned');
    if (missing.length) gaps.push('missing_evidence');
    const inheritance_review = allocationReview(workspace, objective.objective_id);
    if (inheritance_review.length) gaps.push('review_inheritance');
    const row: Row = {
      ...objective, applicability, status: applicable?.status ?? null,
      ...(applicable?.allocations ? { allocations: applicable.allocations } : {}),
      candidate_ids: candidates, assigned_ids: assigned,
      unmatched_ids: assigned.filter(id => !candidates.includes(id)),
      missing_evidence: missing, gaps,
    };
    return { row, matches, implementation, inheritance_review };
  }
  return { explain, list: () => objectives.map(o => explain(o).row) };
}
