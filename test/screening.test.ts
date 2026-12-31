import { expect, test } from 'vitest';
import { screeningInput, screeningOrder } from '../src/screening.js';

const grant = { subject: 'A', authorized_at: '2026-06-01' };
const screen = { subject: 'A', screened_at: '2026-05-31' };

test('an omitted person prevents a pass even when every exported grant passed', () => {
  expect(screeningOrder(['A', 'B'], [grant], [screen])).toEqual({
    result: 'inconclusive', reasons: ['incomplete_coverage'],
    observations: [{ subject: 'A', outcome: 'before' }, { subject: 'B', outcome: 'missing_grant' }],
  });
});

test('retain failures on earlier grants and flag unknown subjects', () => {
  const earlier = { ...grant, authorized_at: '2026-05-01' };
  const outcome = screeningOrder(['A'], [earlier, grant, { ...grant, subject: 'B' }], [screen]);
  expect(outcome.result).toBe('fail');
  expect(outcome.reasons).toEqual(['late', 'incomplete_coverage']);
  expect(outcome.observations.map(o => o.outcome)).toEqual(['late', 'before', 'outside_roster']);
});

test('a date cannot establish same-day order but UTC times can', () => {
  const input = [{ ...grant, authorized_at: '2026-06-01T13:00:00Z' }];
  const check = (screened_at: string) => screeningOrder(['A'], input, [{ ...screen, screened_at }]);
  expect(check('2026-06-01').result).toBe('inconclusive');
  expect(check('2026-06-01T12:59:59.999Z').result).toBe('pass');
  expect(check('2026-06-01T13:00:00Z').result).toBe('fail');
});

test('empty populations and ambiguous screening histories require correction', () => {
  expect(() => screeningOrder([], [], [])).toThrow();
  expect(() => screeningOrder(['A'], [grant], [screen, screen])).toThrow();
});

test('reject duplicate authorization keys rather than using the last date', () => {
  const conflict = '[{"subject":"A","authorized_at":"2025-01-01","authorized_at":"2025-03-01"}]';
  expect(() => screeningInput(Buffer.from(conflict))).toThrow();
  expect(() => screeningInput(Buffer.from('- A'))).toThrow();
  expect(screeningInput(Buffer.from('["A"]'))).toEqual(['A']);
});
