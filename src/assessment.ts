import { populationSchema } from './coverage.js';
import { z } from 'zod';
import { objectives, requirements, objectiveId, text, uniqueList, type Requirement } from './data.js';
import type { Workspace } from './workspace-schema.js';

export const methodology = {
  id: 'cmmc-l2-v1',
  types: ['l2_self', 'l2_c3pao'],
  methods: ['Examine', 'Interview', 'Test'],
  sources: {
    findings: '32 CFR 170.24(b)',
    scoring: '32 CFR 170.24(c)(2)',
    conditional_poam: '32 CFR 170.21(a)(2)',
  },
  minimum_ratio: 0.8,
} as const;

const objectiveIds = new Set(objectives.map(o => o.objective_id));
export const decision = z.strictObject({
  decision_id: text.optional(), revision_id: text.optional(), occurrence_id: text.optional(),
  objective_id: objectiveId.refine(id => objectiveIds.has(id), 'Unknown objective'),
  proposed: z.enum(['MET', 'NOT_MET', 'N_A']),
  population_review: populationSchema.optional(),
  reviewer: text, rationale: text,
  observations: z.array(z.strictObject({
    observation_id: text.optional(), method: z.enum(methodology.methods), reference: text, note: text,
    result_ref: z.strictObject({ check_id: text, subject: text, scope_note: text }).optional(),
    artifact_ids: uniqueList(text, 1).optional(), final: z.boolean(), run_id: text.optional(),
  })),
}).superRefine((d, ctx) => {
  if (d.observations.some(o => o.result_ref && (o.run_id || o.artifact_ids?.length !== 1))) {
    ctx.addIssue({ code: 'custom', message: 'A result reference requires one artifact and no validator run' });
  }
  if (d.proposed !== 'N_A' && !d.observations.length) {
    ctx.addIssue({ code: 'custom', message: 'Record an observation for this decision' });
  }
  if (d.proposed === 'MET' && d.observations.some(o => !o.final)) {
    ctx.addIssue({ code: 'custom', message: 'MET requires final evidence' });
  }
});

export const assessmentSchema = z.strictObject({
  assessment_id: text, methodology: z.literal(methodology.id), assessment_type: z.enum(methodology.types),
  scope: text,
  boundary: z.strictObject({ boundary_id: text, revision: z.number().int().positive() }).optional(),
  ssp_status: z.enum(['current', 'missing', 'outdated', 'unknown']),
  mfa: z.enum(['remote_and_privileged_only', 'none']).optional(),
  encryption: z.enum(['non_fips', 'none']).optional(),
  decisions: z.array(decision),
}).refine(a => new Set(a.decisions.map(d => d.objective_id)).size === a.decisions.length, 'Duplicate objective decision');

export type Assessment = z.infer<typeof assessmentSchema>;
type Decision = Assessment['decisions'][number];

const groups = new Map(requirements.map(r => [
  r.requirement_id, objectives.filter(o => o.requirement_id === r.requirement_id).map(o => o.objective_id),
]));

function deduction(r: Requirement, a: Assessment, decisions: Map<string, Decision>) {
  if (r.requirement_id === '3.5.3') {
    const status = (letter: string) => decisions.get('3.5.3[' + letter + ']')?.proposed;
    if (a.mfa === 'remote_and_privileged_only' && status('b') === 'MET' && status('c') === 'MET' && status('d') === 'NOT_MET') return 3;
    if (a.mfa === 'none' && ['b', 'c', 'd'].every(letter => status(letter) === 'NOT_MET')) return 5;
    return null;
  }
  if (r.requirement_id === '3.13.11') {
    if (a.encryption === 'non_fips') return 3;
    if (a.encryption === 'none') return 5;
    return null;
  }
  return r.sprs_points;
}

export function readiness(a: Assessment, review = new Map<string, string>(),
  review_reasons: Record<string, string[]> = Object.fromEntries([...review].map(([id, reason]) => [id, [reason]]))) {
  const decisions = new Map(a.decisions.filter(d => !review.has(d.objective_id)).map(d => [d.objective_id, d]));
  const blockers: string[] = [];
  if (a.ssp_status !== 'current') blockers.push('ssp_' + a.ssp_status);
  let pending = 0;
  const rows = requirements.map(r => {
    const requirement_id = r.requirement_id;
    const ids = groups.get(requirement_id)!;
    const missing = ids.filter(id => !decisions.has(id));
    pending += missing.length;
    const statuses = ids.map(id => decisions.get(id)?.proposed);
    const proposed = statuses.includes('NOT_MET') ? 'NOT_MET' : missing.length ? 'pending'
      : statuses.every(s => s === 'N_A') ? 'N_A' : 'MET';
    const failed = proposed === 'NOT_MET';
    const points = failed ? deduction(r, a, decisions) : proposed === 'pending' ? null : 0;
    if (requirement_id === '3.12.4' && proposed !== 'MET') blockers.push('ssp_requires_review');
    if (failed && points === null) blockers.push('review_deduction:' + requirement_id);
    if (!failed && ((requirement_id === '3.5.3' && a.mfa) || (requirement_id === '3.13.11' && a.encryption))) {
      blockers.push('conflicting_scoring_input:' + requirement_id);
    }
    const exception = requirement_id === '3.13.11' && a.encryption === 'non_fips';
    const poam = !failed ? 'not_evaluated' : r.poam_eligible === false ? 'excluded'
      : points === null ? 'review' : exception || (points === 1 && r.poam_eligible === true) ? 'candidate' : 'excluded';
    return { requirement_id, proposed, deduction: points, poam, pending: missing,
      not_met: ids.filter((_, i) => statuses[i] === 'NOT_MET') };
  });
  if (pending) blockers.push('pending_objectives');
  const maximum = requirements.length;
  const score = blockers.length ? null : maximum - rows.reduce((sum, row) => sum + (row.deduction ?? 0), 0);
  const rejected = rows.filter(row => row.poam === 'excluded').map(row => row.requirement_id);
  const conditional = score === null ? 'incomplete' : score === maximum ? 'no_plan_needed'
    : rejected.length || score / maximum < methodology.minimum_ratio ? 'blocked' : 'candidate';
  return {
    assessment_id: a.assessment_id, readiness_only: true, methodology: a.methodology, assessment_type: a.assessment_type,
    scope: a.scope, boundary: a.boundary, ssp_status: a.ssp_status, mfa: a.mfa, encryption: a.encryption,
    score, maximum, pending_objectives: pending, blockers, review: Object.fromEntries(review), review_reasons,
    conditional_poam: { status: conditional, excluded: rejected, minimum_score: Math.ceil(maximum * methodology.minimum_ratio) },
    sources: methodology.sources, requirements: rows,
  };
}

export function contextError(ws: Workspace, a: Assessment): string | undefined {
  if (ws.assessment_type && ws.assessment_type !== a.assessment_type) return 'Workspace assessment type mismatch';
  const boundaries = ws.topology?.boundaries ?? [];
  if (a.boundary || boundaries.length) {
    const match = boundaries.find(b => b.boundary_id === a.boundary?.boundary_id);
    if (!match || match.revision !== a.boundary?.revision) return 'Select a current boundary ID and revision';
  } else if (ws.boundary && ws.boundary !== a.scope) return 'Workspace scope mismatch';
  const runs = new Map(ws.assurance?.runs.map(r => [r.run_id, r]));
  for (const d of a.decisions) {
    for (const o of d.observations) {
      for (const id of o.artifact_ids ?? []) {
        if (!ws.assurance?.artifacts.some(item => item.artifact_id === id)) return 'Unknown observation artifact: ' + id;
      }
      if (!o.run_id) continue;
      const run = runs.get(o.run_id);
      if (!run || run.request.objective_id !== d.objective_id || run.request.scope !== a.scope) {
        return 'Unknown run or mismatched objective or scope: ' + o.run_id;
      }
    }
  }
}
