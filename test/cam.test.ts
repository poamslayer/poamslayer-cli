import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { cam } from '../src/cam.js';
import { schema } from '../src/catalog.js';
import { workspaceSchema } from '../src/workspace-schema.js';

const dir = 'examples/acme-precision';
function run(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, 'cam', ...args], { encoding: 'utf8' });
}
function query(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

test('CAM separates candidates, customer decisions and evidence without rewriting the workspace', () => {
  const path = dir + '/workspace.yaml';
  const before = readFileSync(path);
  const rows = query('list');
  expect(rows).toHaveLength(320);
  const validate = new Ajv2020().compile(schema('cam-row'));
  for (const row of rows) expect(validate(row)).toBe(true);
  const assigned = query('get', 'AC.L2-3.1.1[c]');
  expect(assigned).toMatchObject({
    objective_id: '3.1.1[c]', candidate_ids: [], assigned_ids: ['intune'],
    unmatched_ids: ['intune'], status: 'implemented',
  });
  expect(rows).toContainEqual(assigned);
  const impact = query('impact', 'intune');
  expect(impact).toContainEqual(assigned);
  const candidate = query('get', '3.1.1[d]');
  expect(candidate).toMatchObject({ candidate_ids: ['entra'], assigned_ids: [], applicability: 'unrecorded' });
  expect(impact).not.toContainEqual(candidate);
  expect(query('impact', 'entra')).toContainEqual(candidate);
  const explanation = query('explain', '3.1.1[f]');
  expect(explanation.matches).toContainEqual({ component_id: 'entra', categories: ['idp_directory'] });
  expect(explanation.implementation.evidence[0].status).toBe('partial');
  expect(explanation.row).toMatchObject({ status: 'planned', gaps: ['missing_evidence'] });
  expect(explanation.row.missing_evidence[0]).toContain('Sign-in test');
  const gaps = query('gaps');
  expect(gaps).toContainEqual(explanation.row);
  expect(gaps).toContainEqual(candidate);
  expect(gaps).not.toContainEqual(assigned);
  expect(readFileSync(path)).toEqual(before);
}, 15000);

test.each([['get', '3.1.1'], ['explain', 'bad'], ['impact', 'unknown']])(
  'CAM rejects invalid %s argument %s', (verb, id) => {
    expect(run(verb, id)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringMatching(/error: (Expected|Unknown|No record)/) });
  });

test('gap reasons preserve applicability and distinguish missing requests from absent evidence links', () => {
  const workspace = workspaceSchema.parse({
    schema_version: 1, customer_name: 'Sample', components: [], evidence: [], poams: [],
    implementations: [
      { objective_id: '3.1.1[a]', applicability: 'not_applicable', applicability_rationale: 'Excluded' },
      { objective_id: '3.1.1[b]', applicability: 'undetermined' },
      { objective_id: '3.1.1[c]', applicability: 'applicable', status: 'planned', component_ids: [],
        evidence: [{ status: 'missing', needed: 'Device register' }] },
      { objective_id: '3.1.1[d]', applicability: 'applicable', status: 'not_assessed', component_ids: [], evidence: [] },
    ],
  });
  const byId = new Map(cam(workspace).list().map(row => [row.objective_id, row.gaps]));
  expect(byId.get('3.1.1[a]')).toEqual([]);
  expect(byId.get('3.1.1[b]')).toEqual(['undetermined']);
  expect(byId.get('3.1.1[c]')).toEqual(['unassigned', 'missing_evidence']);
  expect(byId.get('3.1.1[d]')).toEqual(['unassigned']);
  expect(byId.get('3.1.1[e]')).toEqual(['unrecorded']);
});
