import { isDeepStrictEqual as same } from 'node:util';
import { archivedBinding, binding } from './identity.js';
import { z } from 'zod';
import { objectiveId, text, uniqueList } from './data.js';
import type { readiness } from './assessment.js';
import type { Workspace } from './workspace-schema.js';

const date = z.iso.date();
const recorded = date.refine(d => d <= new Date().toISOString().slice(0, 10), 'Future event date');
const event = z.discriminatedUnion('status', [
  z.strictObject({ status: z.enum(['open', 'assigned', 'remediation_reported', 'verification_pending']), date: recorded }),
  z.strictObject({ status: z.literal('closed'), occurrence_id: text.optional(), artifact_id: text.optional(), date: recorded, reviewer: text, rationale: text, evidence_ids: uniqueList(text, 1) }),
  z.strictObject({ status: z.literal('reopened'), date: recorded, reviewer: text, rationale: text }),
]);
const transitions = {
  open: ['assigned'], assigned: ['remediation_reported'], remediation_reported: ['verification_pending'],
  verification_pending: ['closed', 'reopened'], closed: ['reopened'], reopened: ['assigned'],
} satisfies Record<z.infer<typeof event>['status'], string[]>;

const milestone = z.strictObject({
  milestone_id: text, owner: text, action: text, due: date, verify: text, completed_on: recorded.optional(),
});
const finding = z.strictObject({
  capture_count: z.number().int().nonnegative().optional(),
  link: z.strictObject({ decision_id: text, observation_id: text, occurrence_id: text, plan_id: text }).optional(),
  origin_revision: z.number().int().positive().optional(),
  finding_id: text, objective_id: objectiveId, observation: text, deficiency: text,
  risk: z.strictObject({ consequence: text, owner: text }),
  history: z.array(event).min(1),
  exception: z.strictObject({ scope: text, justification: text, approved_by: text, expires: date }).optional(),
  plan: z.strictObject({
    owner: text, root_cause: text, resources: text, milestones: z.array(milestone).min(1),
  }).optional(),
}).superRefine((f, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: 'custom', message });
  const milestones = f.plan?.milestones ?? [];
  if (new Set(milestones.map(m => m.milestone_id)).size !== milestones.length) error('Duplicate milestone');
  if (f.history.length > 1 && !f.plan) error('Assignment requires a plan');
  f.history.forEach((e, i) => {
    const prev = f.history[i - 1];
    if (prev ? e.date < prev.date || !transitions[prev.status].includes(e.status) : e.status !== 'open') {
      error('Invalid finding transition or date at event ' + i);
    }
  });
  const reported = f.history.findLast(e => e.status === 'remediation_reported');
  const last = f.history.at(-1);
  if (last && ['remediation_reported', 'verification_pending', 'closed'].includes(last.status) &&
    milestones.some(m => !m.completed_on || m.completed_on > (reported?.date ?? last.date))) error('Complete milestones before reporting remediation');
});

export const remediationSchema = z.strictObject({
  assessment_id: text, scope: text,
  boundary: z.strictObject({ boundary_id: text, revision: z.number().int().positive() }).optional(),
  findings: z.array(finding),
  entries: z.array(z.strictObject({ requirement_id: text, finding_ids: uniqueList(text, 1) })),
  conditional_status_date: recorded.optional(),
}).superRefine((book, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: 'custom', message });
  const byId = new Map(book.findings.map(f => [f.finding_id, f]));
  if (byId.size !== book.findings.length) error('Duplicate finding ID');
  if (new Set(book.entries.map(e => e.requirement_id)).size !== book.entries.length) error('Duplicate entry');
  for (const entry of book.entries) for (const id of entry.finding_ids) {
    const f = byId.get(id);
    if (!f?.plan || f.objective_id.split('[')[0] !== entry.requirement_id) error('Missing or mismatched plan: ' + id);
  }
});
type Book = z.infer<typeof remediationSchema>;

export function checkBook(ws: Workspace, book: Book, error: (message: string) => void) {
  const draft = ws.assessments?.find(a => a.assessment_id === book.assessment_id);
  if (!draft) return error('Unknown remediation assessment');
  if (draft.scope !== book.scope || draft.boundary?.boundary_id !== book.boundary?.boundary_id ||
    draft.boundary?.revision !== book.boundary?.revision) error('Remediation scope mismatch');
  for (const f of book.findings) {
    const origin = f.origin_revision ? ws.history?.find(h => h.revision === f.origin_revision)
      ?.assessments.find(a => a.assessment_id === book.assessment_id) : draft;
    const expected = f.origin_revision ? archivedBinding(ws, book.assessment_id, f) : binding(draft, f);
    if (!origin || (f.link && !same(f.link, expected)) ||
      !origin.decisions.some(d => d.objective_id === f.objective_id && d.proposed === 'NOT_MET' &&
        d.observations.filter(o => o.reference === f.observation).length === 1)) {
      error('Expected a NOT_MET observation for ' + f.objective_id);
    }
    for (const e of f.history) if (e.status === 'closed') {
      if (e.occurrence_id && e.occurrence_id !== f.link?.occurrence_id) error('Closure occurrence mismatch');
      if (e.artifact_id && !ws.assurance?.artifacts.some(a => a.artifact_id === e.artifact_id &&
        e.evidence_ids.includes(a.evidence_id))) error('Missing closure artifact');
      for (const id of e.evidence_ids) {
        if (!ws.evidence.some(item => item.evidence_id === id && item.path)) error('Missing closure file: ' + id);
      }
    }
  }
}

function deadline(start: string) {
  const day = new Date(start);
  day.setUTCDate(day.getUTCDate() + 180);
  return day.toISOString().split('T')[0];
}

export function reviewPlans(result: ReturnType<typeof readiness>, book: Book, today: string) {
  const due = book.conditional_status_date && deadline(book.conditional_status_date);
  const requirements = result.requirements.filter(r => r.not_met.length).map(r => {
    const entry = book.entries.find(e => e.requirement_id === r.requirement_id);
    const uncovered = (covers: (finding: Book['findings'][number]) => boolean) => r.not_met.filter(id => {
      const matches = book.findings.filter(f => !f.origin_revision && f.objective_id === id);
      return !matches.length || !matches.every(covers);
    });
    const missing_plans = uncovered(f => !!f.plan);
    const missing_entries = r.poam === 'excluded' ? [] : uncovered(f => !!entry?.finding_ids.includes(f.finding_id));
    return { requirement_id: r.requirement_id, poam: r.poam, missing_plans, missing_entries };
  });
  const findings = book.findings.map(f => {
    const milestones = f.plan?.milestones ?? [];
    const linked = !f.origin_revision && book.entries.some(e => e.finding_ids.includes(f.finding_id));
    return { link: f.link, origin_revision: f.origin_revision, finding_id: f.finding_id, objective_id: f.objective_id, status: f.history.at(-1)!.status,
      owner: f.plan?.owner ?? null, linked,
      overdue: milestones.filter(m => !m.completed_on && m.due < today).map(m => m.milestone_id),
      beyond_deadline: milestones.filter(m => linked && due && (m.completed_on ?? m.due) > due).map(m => m.milestone_id),
      exception: !f.exception ? null : f.exception.expires < today ? 'expired' : 'recorded' };
  });
  const gaps = requirements.some(r => r.missing_entries.length);
  const status = result.conditional_poam.status !== 'candidate' ? result.conditional_poam.status
    : gaps ? 'missing_entries' : findings.some(f => f.beyond_deadline.length) || (due && today > due)
      ? 'review_deadline' : 'candidate';
  return { status, assessment_id: result.assessment_id, readiness_only: true, today,
    assessment: result.conditional_poam, blockers: result.blockers, review: result.review, review_reasons: result.review_reasons,
    closeout: { confirmed: false, deadline: due ?? null, past_deadline: due ? today > due : null,
      route: result.assessment_type === 'l2_self' ? 'self' : 'c3pao', source: '32 CFR 170.21(b)' },
    requirements, findings };
}
