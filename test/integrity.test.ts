import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { revise } from '../src/revisions.js';
import { workspaceSchema } from '../src/workspace-schema.js';
import { cam } from '../src/cam.js';
import { report } from '../src/assessment-cli.js';
import { reviewPlans } from '../src/remediation.js';

const read = (name: string) => parse(readFileSync('examples/acme-precision/' + name + '.yaml', 'utf8'));
const fixture = () => workspaceSchema.parse({ ...read('workspace'), topology: read('topology') });

test('removing and recreating a boundary cannot reuse a different scope at an old revision', () => {
  const ws = fixture();
  const removed = revise(ws, { ...ws, topology: undefined });
  const changed = fixture();
  changed.topology!.boundaries[0].population = 'Other employees';
  expect(() => revise(removed, changed)).toThrow('Increase revision');
  changed.topology!.boundaries[0].revision++;
  expect(revise(removed, changed).history).toHaveLength(1);
  expect(() => revise(removed, { ...changed, history: [] })).toThrow('history');
});

test('explicit inheritance tracks both the agreement and the service revision', () => {
  const ws = fixture();
  const objective_id = '3.9.1[a]';
  const allocation = { boundary_id: 'enclave', boundary_revision: 1, service_revision: 1, service_id: 'screening',
    provider_id: 'people', consumer_id: 'engineering', rationale: 'HR checks personnel' };
  ws.implementations.push({ objective_id, applicability: 'applicable', status: 'implemented',
    component_ids: [], evidence: [], responsibility: 'inherited', allocations: [allocation] });
  const gaps = () => cam(ws).list().find(r => r.objective_id === objective_id)!.gaps;
  expect(gaps()).toEqual([]);
  expect(cam(ws).list().find(r => r.objective_id === objective_id)?.allocations).toEqual([allocation]);
  const boundary = ws.topology!.boundaries[0];
  const assessment = read('assessment');
  assessment.boundary = { boundary_id: 'enclave', revision: 1 };
  assessment.decisions = [{ ...assessment.decisions[0], objective_id,
    population_review: { ...assessment.boundary, population: boundary.population } }];
  expect(report('.', ws, assessment).review).toEqual({});
  boundary.inheritance[0].service_revision++;
  ws.topology!.stacks[0].services[0].revision++;
  boundary.revision++;
  assessment.boundary.revision++;
  assessment.decisions[0].population_review.revision++;
  expect(gaps()).toContain('review_inheritance');
  expect(report('.', ws, assessment).review[objective_id]).toBe('review_inheritance');
  boundary.inheritance = [];
  expect(gaps()).toContain('review_inheritance');
});

test('closed findings stay on their original failure and cannot cover a recurrence', () => {
  const initial = read('assessment');
  const book = read('remediation');
  const f = book.findings[0];
  const date = '2026-07-02';
  f.plan.milestones[0].completed_on = date;
  f.history.push({ date, status: 'remediation_reported' }, { date, status: 'verification_pending' },
    { date, status: 'closed', reviewer: 'Human', rationale: 'Retest', evidence_ids: ['device-register'] });
  const ws = workspaceSchema.parse({ ...read('workspace'), assessments: [initial], remediation: [book] });
  const corrected = structuredClone(initial);
  corrected.decisions[1].proposed = 'MET';
  corrected.decisions[1].observations[0].reference = 'New retest';
  const revised = revise(ws, { ...ws, assessments: [corrected] });
  expect(revised.history![0].assessments[0].decisions[1].proposed).toBe('NOT_MET');
  expect(revised.remediation![0].findings[0].origin_revision).toBe(1);
  const repeated = revise(revised, { ...revised, assessments: [initial] });
  expect(reviewPlans(report('.', repeated, initial), repeated.remediation![0], date)
    .requirements[0].missing_plans).toEqual(['3.1.1[f]']);
});
