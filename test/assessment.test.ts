import { reviewPlans } from '../src/remediation.js';
import { expect, test } from 'vitest';
import { assessmentSchema, readiness, type Assessment } from '../src/assessment.js';
import { objectives, requirements } from '../src/data.js';

function complete(failed: string[] = []): Assessment {
  return {
    assessment_id: 'pilot', assessment_type: 'l2_self', methodology: 'cmmc-l2-v1',
    ssp_status: 'current', scope: 'Engineering',
    decisions: objectives.map(({ objective_id, requirement_id }) => ({
      objective_id, proposed: failed.includes(requirement_id) || failed.includes(objective_id) ? 'NOT_MET' : 'MET',
      reviewer: 'Demo', rationale: 'Synthetic scoring fixture',
      observations: [{ method: 'Test', reference: 'Synthetic', note: 'Test observation', final: true }],
    })),
  };
}

test('count each failed requirement once and keep N/A distinct', () => {
  const input = complete(['3.1.1[a]', '3.1.1[b]']);
  for (const d of input.decisions) if (d.objective_id.startsWith('3.13.5[')) d.proposed = 'N_A';
  const report = readiness(assessmentSchema.parse(input));
  expect(report.score).toBe(105);
  expect(report.requirements.find(r => r.requirement_id === '3.13.5')).toMatchObject({ proposed: 'N_A', deduction: 0 });
  expect(report.conditional_poam.status).toBe('blocked');
  expect(readiness(complete())).toMatchObject({ score: 110, conditional_poam: { status: 'no_plan_needed' } });
});

test('pending work blocks totals even when one failed objective already resolves the requirement', () => {
  const input = complete(['3.1.1[b]']);
  input.decisions.shift();
  const report = readiness(input);
  expect(report.requirements[0]).toMatchObject({ proposed: 'NOT_MET', pending: ['3.1.1[a]'] });
  expect(report).toMatchObject({ pending_objectives: 1, score: null, conditional_poam: { status: 'incomplete' } });
});

test('explicit MFA and encryption facts control partial deductions independently of plan eligibility', () => {
  const mfa = complete(['3.5.3[d]']);
  expect(readiness(mfa).score).toBeNull();
  const disputed = readiness({ ...mfa, mfa: 'remote_and_privileged_only' }, new Map([['3.5.3[b]', 'conflicting_run']]));
  expect(disputed.requirements.find(r => r.requirement_id === '3.5.3')?.deduction).toBeNull();
  expect(disputed.blockers).toContain('review_deduction:3.5.3');
  expect(readiness({ ...mfa, mfa: 'none' }).score).toBeNull();
  expect(readiness({ ...mfa, mfa: 'remote_and_privileged_only' })).toMatchObject({
    score: 107, conditional_poam: { status: 'blocked', excluded: ['3.5.3'] },
  });
  expect(readiness({ ...complete(['3.5.3']), mfa: 'none' }).score).toBe(105);
  const encryption = complete(['3.13.11']);
  expect(readiness(encryption).score).toBeNull();
  expect(readiness({ ...encryption, encryption: 'non_fips' })).toMatchObject({
    score: 107, conditional_poam: { status: 'candidate' },
  });
  expect(readiness({ ...encryption, encryption: 'none' })).toMatchObject({
    score: 105, conditional_poam: { status: 'blocked' },
  });
  expect(readiness({ ...complete(), encryption: 'none' }).score).toBeNull();
});

test('distinguish the conditional score threshold from the individual requirement test', () => {
  const ids = requirements.filter(r => r.poam_eligible === true && r.sprs_points === 1).map(r => r.requirement_id);
  expect(readiness(complete(ids.slice(0, 22)))).toMatchObject({ score: 88, conditional_poam: { status: 'candidate' } });
  expect(readiness(complete(ids.slice(0, 23)))).toMatchObject({ score: 87, conditional_poam: { status: 'blocked' } });
  for (const id of ['3.1.20', '3.1.22', '3.10.3', '3.10.4', '3.10.5']) {
    expect(readiness(complete([id])).conditional_poam.excluded).toEqual([id]);
  }
});

test('an absent or unresolved SSP prevents scoring and deductions may take the score below zero', () => {
  expect(readiness({ ...complete(), ssp_status: 'outdated' }).score).toBeNull();
  expect(readiness(complete(['3.12.4'])).score).toBeNull();
  const input = complete(requirements.map(r => r.requirement_id).filter(id => id !== '3.12.4'));
  expect(readiness({ ...input, mfa: 'none', encryption: 'none' }).score).toBeLessThan(0);
});

test('incomplete or invalid input cannot supply a passing score', () => {
  const draft = complete();
  const [first] = draft.decisions;
  expect(readiness(draft, new Map([[first.objective_id, 'superseded_run']])).score).toBeNull();
  expect(assessmentSchema.safeParse({ ...draft, assessment_type: 'l1_self' }).success).toBe(false);
  expect(assessmentSchema.safeParse({ ...draft, decisions: [first, first] }).success).toBe(false);
  expect(assessmentSchema.safeParse({ ...draft, decisions: [{ ...first, observations: [] }] }).success).toBe(false);
  expect(assessmentSchema.safeParse({ ...draft, decisions: [{ ...first, proposed: 'N_A', rationale: '' }] }).success).toBe(false);
});

test('conditional scoring alone cannot establish proposed plan coverage', () => {
  const a = complete(['3.13.11']);
  const result = readiness({ ...a, encryption: 'non_fips' });
  const book = { assessment_id: a.assessment_id, scope: a.scope, findings: [], entries: [] };
  expect(reviewPlans(result, book, '2026-07-01')).toMatchObject({
    status: 'missing_entries', assessment: { status: 'candidate' }, closeout: { deadline: null },
  });
});
