import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { requestSchema, runSchema } from '../src/assurance-schema.js';
import { validatorFor } from '../src/validators/registry.js';

const file = { request_id: 'register', scope: 'Pilot', question: 'Any bytes?', objective_id: '3.1.1[c]',
  validator: 'nonempty', inputs: { file: 'devices' } };
const screening = { ...file, validator: 'screening-order', objective_id: '3.9.1[a]',
  inputs: { roster: 'r', grants: 'g', screenings: 's' } };

test('agents can inspect built-in rules without a customer workspace', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ['dist/cli.js', 'validators', ...args], { encoding: 'utf8' });
  const list = JSON.parse(run('list').stdout);
  expect(list).toEqual([
    { validator: 'nonempty', version: 1, inputs: ['file'] },
    { validator: 'screening-order', version: 1, inputs: ['roster', 'grants', 'screenings'] },
  ]);
  for (const row of list) {
    const detail = JSON.parse(run('get', row.validator).stdout);
    expect(detail).toMatchObject({ ...row, statement: expect.any(String), method: 'automated' });
    expect(detail.support).toBe(row.validator === 'nonempty' ? 'supporting' : 'substantive');
    expect(detail.objective).toBe(row.validator === 'nonempty' ? '*' : '3.9.1[a]');
  }
  const bad = run('get', 'constructor');
  expect(bad.status).toBe(1);
  expect(bad.stderr).toContain('Unknown validator');
}, 15000);

test('registry preserves objective, role and distinct evidence constraints', () => {
  for (const valid of [file, screening]) expect(requestSchema.parse(valid)).toEqual(valid);
  for (const invalid of [
    { ...file, validator: 'unknown' }, { ...file, objective_id: '3.99.99[a]' },
    { ...screening, objective_id: file.objective_id }, { ...screening, inputs: file.inputs },
    { ...screening, inputs: { ...screening.inputs, grants: 'r' } },
    { ...file, inputs: { ...file.inputs, extra: 'x' } },
  ]) expect(requestSchema.safeParse(invalid).success).toBe(false);
});

test('historical runs validate against their own version and observation type', () => {
  const run = { run_id: 'past', evaluated_at: '2026-01-01T00:00:00Z', validator_version: 1,
    request: file, artifact_ids: ['snapshot'], result: 'pass', reasons: [], observations: [] };
  expect(runSchema.parse(run)).toEqual(run);
  expect(runSchema.safeParse({ ...run, validator_version: 99 }).success).toBe(false);
  expect(() => validatorFor('nonempty', 99)).toThrow('Unknown validator');
  const mixed = { ...run, observations: [{ subject: 'a', outcome: 'before' }] };
  expect(runSchema.safeParse(mixed).success).toBe(false);
  expect(runSchema.safeParse({ ...mixed, request: screening, artifact_ids: ['a','b','c'] }).success).toBe(true);
});
