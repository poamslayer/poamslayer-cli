import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { parseCapabilities } from '../src/capabilities.js';
import { capabilities, objectives } from '../src/data.js';

function run(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
}

function query(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

test('discover library mappings offline without inferring them from product categories', () => {
  const mfa = query('capabilities', 'get', 'mfa');
  expect(mfa).toMatchObject({ capability_id: 'mfa', version: 1 });
  expect(query('capabilities', 'list', '--objective', 'IA.L2-3.5.3[b]')).toEqual([mfa]);
  expect(query('capabilities', 'list', '--objective', '3.3.1[e]')).toEqual([]);
  expect(query('capabilities', 'list', '--element', 'procedure', '--objective', '3.9.1[a]'))
    .toMatchObject([{ capability_id: 'personnel-screening' }]);
  expect(query('element-types', 'get', 'role')).toMatchObject({ element_type: 'role' });
}, 15000);

test('explanations distinguish direct and supporting mappings without revising Acme assignments', () => {
  const result = query('--dir', 'examples/acme-precision', 'cam', 'explain', '3.1.1[f]');
  expect(result.suggested_capabilities).toEqual(expect.arrayContaining([
    expect.objectContaining({ capability_id: 'device-identification', relationship: 'supporting' }),
    expect.objectContaining({ capability_id: 'device-access-enforcement', relationship: 'direct' }),
  ]));
  expect(result.row.assigned_ids).toEqual(['entra', 'intune']);
  expect(result.implementation.status).toBe('planned');
});

test.each([
  ['capabilities', 'list', '--objective', '3.5.3'],
  ['capabilities', 'list', '--objective', '3.999.1[a]'],
  ['capabilities', 'get', 'unknown'],
  ['capabilities', 'list', '--element', 'unknown'],
  ['element-types', 'get', 'unknown'],
])('reject invalid catalog inputs %s %s %s', (...args) => {
  expect(run(...args)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringMatching(/error: (Expected|No record|Unknown)/) });
});

test('reject ambiguous library records and unknown references', () => {
  const entry = capabilities.find(c => c.capability_id === 'mfa')!;
  const link = entry.suggested_mappings[0];
  expect(() => parseCapabilities([entry, entry], objectives)).toThrow('Duplicate capability');
  const check = (patch: object) => parseCapabilities([{ ...entry, ...patch }], objectives);
  expect(() => check({ suggested_mappings: [link, link] })).toThrow('Duplicate objective mapping');
  expect(() => check({ suggested_mappings: [{ ...link, objective_id: '3.999.1[a]' }] })).toThrow('Unknown mapped objective');
  expect(() => check({ element_types: ['vendor'] })).toThrow();
  expect(() => check({ status: 'implemented' })).toThrow();
});
