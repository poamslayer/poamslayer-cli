import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { workspaceSchema } from '../src/workspace-schema.js';
import { reviewPlans } from '../src/remediation.js';
import { readiness } from '../src/assessment.js';

function example() {
  const read = (name: string) => parse(readFileSync('examples/acme-precision/' + name + '.yaml', 'utf8'));
  return { ...read('workspace'), assessments: [read('assessment')], remediation: [read('remediation')] };
}

test('internal work remains visible for an excluded requirement', () => {
  const ws = workspaceSchema.parse(example());
  expect(reviewPlans(readiness(ws.assessments![0]), ws.remediation![0], '2026-08-02')).toMatchObject({
    readiness_only: true, requirements: [{ poam: 'excluded', missing_plans: [], missing_entries: ['3.1.1[f]'] }],
    findings: [{ status: 'assigned', overdue: ['restrict'] }],
  });
});

test.each(['scope', 'observation', 'entry', 'transition', 'duplicate', 'assignment', 'future'])('reject %s errors on full import', kind => {
  const ws = example();
  const book = ws.remediation[0];
  const f = book.findings[0];
  if (kind === 'scope') book.scope = 'elsewhere';
  if (kind === 'observation') f.observation = 'another test';
  if (kind === 'entry') book.entries.push({ requirement_id: '3.1.2', finding_ids: [f.finding_id] });
  if (kind === 'transition') f.history[1].status = 'verification_pending';
  if (kind === 'duplicate') book.findings.push(f);
  if (kind === 'assignment') delete f.plan;
  if (kind === 'future') f.history[1].date = '9999-12-31';
  expect(workspaceSchema.safeParse(ws).success).toBe(false);
});

test('review requires completed work and closure files and preserves reopening', () => {
  const ws = example();
  const f = ws.remediation[0].findings[0];
  const date = '2026-07-10';
  const review = { date, reviewer: 'Reviewer', rationale: 'Retest' };
  f.history.push({ status: 'remediation_reported', date }, { status: 'verification_pending', date },
    { status: 'closed', ...review, evidence_ids: ['missing'] });
  expect(workspaceSchema.safeParse(ws).success).toBe(false);
  f.plan.milestones[0].completed_on = date;
  expect(workspaceSchema.safeParse(ws).success).toBe(false);
  f.history.at(-1).evidence_ids = ['device-register'];
  expect(workspaceSchema.safeParse(ws).success).toBe(true);
  f.history.push({ status: 'reopened', ...review });
  const data = workspaceSchema.parse(ws);
  expect(reviewPlans(readiness(data.assessments![0]), data.remediation![0], date).findings[0].status).toBe('reopened');
});

test('deadline starts at conditional status, independent of milestones and exceptions', () => {
  const ws = example();
  const book = ws.remediation[0];
  book.conditional_status_date = '2024-01-01';
  book.entries.push({ requirement_id: '3.1.1', finding_ids: ['device-access'] });
  book.findings[0].exception = { scope: 'Test', justification: 'Demo', approved_by: 'Owner', expires: '2024-06-28' };
  const data = workspaceSchema.parse(ws);
  const report = (day: string) => reviewPlans(readiness(data.assessments![0]), data.remediation![0], day);
  expect(report('2026-08-02')).toMatchObject({
    assessment: { excluded: ['3.1.1'] },
    closeout: { confirmed: false, deadline: '2024-06-29', past_deadline: true },
    findings: [{ linked: true, exception: 'expired', beyond_deadline: ['restrict'] }],
  });
  expect(report('2024-06-29').closeout.past_deadline).toBe(false);
});

test('every finding for a failed objective needs its own plan and link', () => {
  const ws = example();
  const book = ws.remediation[0];
  const first = book.findings[0];
  book.entries.push({ requirement_id: '3.1.1', finding_ids: [first.finding_id] });
  book.findings.push({ ...first, finding_id: 'also', history: first.history.slice(0, 1), plan: undefined });
  const data = workspaceSchema.parse(ws);
  expect(reviewPlans(readiness(data.assessments![0]), data.remediation![0], '2026-08-01').requirements[0])
    .toMatchObject({ missing_plans: ['3.1.1[f]'], missing_entries: ['3.1.1[f]'] });
});
