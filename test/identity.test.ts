import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { revise } from '../src/revisions.js';
import { workspaceSchema, type Workspace } from '../src/workspace-schema.js';
import { reviewPlans } from '../src/remediation.js';
import { report } from '../src/assessment-cli.js';

const read = (name: string) => parse(readFileSync('examples/acme-precision/' + name + '.yaml', 'utf8'));
const decision = (ws: Workspace) => ws.assessments![0].decisions[1];
const finding = (ws: Workspace) => ws.remediation![0].findings[0];
const missing = (ws: Workspace) => reviewPlans(report('.', ws, ws.assessments![0]),
  ws.remediation![0], '2026-12-31').requirements[0].missing_plans;
function start(closed = false) {
  const ws = workspaceSchema.parse(read('workspace'));
  const book = read('remediation');
  const f = book.findings[0];
  if (closed) {
    const date = '2026-07-02';
    f.plan.milestones[0].completed_on = date;
    f.history.push({ status: 'remediation_reported', date }, { status: 'verification_pending', date },
      { status: 'closed', date, reviewer: 'Demo', rationale: 'Retested', evidence_ids: ['device-register'] });
  }
  return revise(ws, { ...ws, assessments: [read('assessment')], remediation: [book] });
}
function change(ws: Workspace, result: 'MET' | 'NOT_MET', reference: string) {
  const next = structuredClone(ws);
  decision(next).proposed = result;
  decision(next).observations[0].reference = reference;
  return revise(ws, next);
}

test('rewording a failure keeps its observation and plan while recording a new decision revision', () => {
  const ws = start();
  const draft = read('assessment');
  draft.decisions[1].rationale += ' Clarification';
  const edited = revise(ws, { ...ws, assessments: [draft] });
  expect(decision(edited).decision_id).toBeTruthy();
  expect(decision(edited).decision_id).toBe(decision(ws).decision_id);
  expect(decision(edited).revision_id).not.toBe(decision(ws).revision_id);
  expect(finding(edited).link?.plan_id).toBeTruthy();
  expect(finding(edited).link).toEqual(finding(ws).link);
  expect(missing(edited)).toEqual([]);
  expect(revise(edited, edited)).toEqual(edited);
});

test('a recurrence cannot reuse a closed finding even via whole replacement or delete and recreate', () => {
  const ws = start(true);
  const fixed = change(ws, 'MET', 'Retest');
  const repeated = change(fixed, 'NOT_MET', 'December');
  expect(decision(repeated).occurrence_id).not.toBe(decision(ws).occurrence_id);
  expect(missing(repeated)).toEqual(['3.1.1[f]']);
  const replacement = read('remediation');
  replacement.findings[0].observation = 'December';
  expect(() => revise(repeated, { ...repeated, remediation: [replacement] })).toThrow('retarget');
  const removed = revise(repeated, { ...repeated, remediation: [] });
  expect(() => revise(removed, { ...removed, remediation: [replacement] })).toThrow('new finding ID');
  replacement.findings[0].finding_id = 'second';
  const updated = revise(repeated, { ...repeated, remediation: [replacement] });
  expect(missing(updated)).toEqual([]);
  expect(finding(updated).link?.plan_id).not.toBe(finding(ws).link?.plan_id);
});

test('historical records stay anchored across scope changes', () => {
  const ws = start(true);
  const fixed = change(ws, 'MET', 'Retest');
  const moved = structuredClone(fixed);
  moved.boundary = moved.assessments![0].scope = moved.remediation![0].scope = 'New scope';
  const saved = revise(fixed, moved);
  expect(finding(saved).link).toEqual(finding(ws).link);
  expect(saved.history![0].assessments[0].scope).toBe(ws.boundary);
  expect(workspaceSchema.safeParse(saved).success).toBe(true);
});

test('second update cannot transplant closure history and fresh proof permits a new closure', () => {
  const initial = start(true);
  const repeat = change(change(initial, 'MET', 'Retest'), 'NOT_MET', finding(initial).observation);
  const book = read('remediation');
  book.findings[0].finding_id = 'second';
  const active = revise(repeat, { ...repeat, remediation: [book] });
  const edited = structuredClone(active);
  finding(edited).history = finding(initial).history;
  finding(edited).plan = finding(initial).plan;
  expect(() => revise(active, edited)).toThrow('fresh evidence');
  const event = finding(edited).history.at(-1)!;
  if (event.status !== 'closed') throw new Error('Expected closure fixture');
  event.occurrence_id = finding(active).link!.occurrence_id;
  event.artifact_id = 'fresh';
  expect(() => revise(active, edited)).toThrow('fresh evidence');
  active.assurance = { runs: [], requirements: [], artifacts: [{
    artifact_id: 'fresh', evidence_id: 'device-register', captured_at: '2026-07-02T00:00:00Z',
    source: 'evidence/devices.csv', sha256: 'a'.repeat(64), bytes: 1,
  }] };
  edited.assurance = active.assurance;
  expect(() => revise(active, edited)).toThrow('fresh evidence');
  active.assurance.artifacts[0].evidence_id = 'retest';
  active.assurance.artifacts[0].source = 'evidence/retest.txt';
  edited.evidence.push({ evidence_id: 'retest', description: 'New verification', path: 'evidence/retest.txt' });
  event.evidence_ids = ['retest'];
  expect(finding(revise(active, edited)).history.at(-1)?.status).toBe('closed');
});
