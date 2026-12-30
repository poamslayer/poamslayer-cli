import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  componentSchema, evidenceSchema, evidenceLinkSchema, implementationSchema,
  planSchema, validateFiles, workspaceSchema, type Workspace,
} from '../src/workspace-schema.js';

const component = { component_id: 'entra', name: 'Entra ID', type: 'service', categories: ['idp_directory'] };
const item = { evidence_id: 'devices', description: 'Device export', collected_at: '2026-04-12' };
const verified = { evidence_id: 'devices', status: 'verified', assessment_method: 'Examine' };
const implementation = {
  objective_id: '3.1.1[c]', applicability: 'applicable', status: 'implemented',
  component_ids: ['entra'], evidence: [verified],
};
const plan = {
  requirement_id: '3.1.10', objective_ids: ['3.1.10[a]'], root_cause: 'Timeout missing',
  owner: 'IT', milestones: ['Configure timeout'], resources: 'Endpoint team',
  target_date: '2026-10-01', closure_evidence: [],
};
const sample = {
  schema_version: 1, customer_name: 'Example', components: [component], evidence: [item],
  implementations: [implementation], poams: [plan],
};
const na = { objective_id: '3.1.16[a]', applicability: 'not_applicable', applicability_rationale: 'No wireless access' };
const missing = { status: 'missing', needed: 'Sign-in logs' };

test('workspace round-trips explicit decisions without deriving a status from categories or evidence', () => {
  const input = {
    ...sample,
    implementations: [
      implementation,
      { ...implementation, objective_id: '3.1.1[f]', status: 'planned', responsibility: 'shared',
        evidence: [{ ...verified, status: 'partial', scope: 'Engineering laptops', reviewer: 'IT' }, missing] },
      na,
      { objective_id: '3.1.2[a]', applicability: 'undetermined' },
    ],
  };
  expect(workspaceSchema.parse(input)).toStrictEqual(input);
  expect(workspaceSchema.parse({ ...sample, implementations: [] }).implementations).toEqual([]);
});

test('the generated JSON schema and runtime agree on record shapes and conditional fields', () => {
  const ajv = new Ajv2020({ strict: true, formats: { date: true } });
  const validate = ajv.compile(z.toJSONSchema(workspaceSchema));
  expect(validate(sample)).toBe(true);
  const invalid = [
    { ...sample, contracts: [] },
    { ...sample, assessment_type: 'l1_self' },
    { ...sample, components: [{ ...component, categories: ['mfa', 'mfa'] }] },
    { ...sample, implementations: [{ ...implementation, status: undefined }] },
    { ...sample, implementations: [{ ...implementation, evidence: [{ ...verified, needed: 'logs' }] }] },
    { ...sample, poams: [{ ...plan, closed_at: '2026-09-01' }] },
  ];
  for (const input of invalid) {
    expect(validate(input)).toBe(false);
    expect(workspaceSchema.safeParse(input).success).toBe(false);
  }
});

test('accepts only scoped implementation fields, including optional evidence for an N/A decision', () => {
  expect(implementationSchema.parse({ ...na, evidence: [verified] })).toEqual({ ...na, evidence: [verified] });
  for (const record of [
    { ...na, applicability_rationale: '   ' }, { ...na, component_ids: [] }, { ...na, status: 'implemented' },
    { ...na, applicability: 'undetermined' }, { ...implementation, exceptions: [] },
    { ...implementation, objective_id: '3.1.1[z]' }, { ...implementation, status: 'shared' },
    { ...implementation, component_ids: ['entra', 'entra'] }, { ...implementation, mechanism: 'Legacy' },
  ]) expect(implementationSchema.safeParse(record).success).toBe(false);
});

test('evidence link status determines required fields, independently of assessment method', () => {
  for (const status of ['partial', 'collected', 'stale', 'contradictory']) {
    expect(evidenceLinkSchema.parse({ status, evidence_id: 'devices' })).toEqual({ status, evidence_id: 'devices' });
  }
  for (const method of ['Test', 'Interview', 'Examine']) {
    expect(evidenceLinkSchema.parse({ ...verified, assessment_method: method }).status).toBe('verified');
  }
  for (const record of [
    { ...missing, evidence_id: 'devices' }, { ...missing, assessment_method: 'Test' }, { status: 'missing' },
    { status: 'verified', evidence_id: 'devices' }, { ...verified, assessment_method: 'Observe' },
    { status: 'partial' }, { ...verified, test_outcome: 'pass' },
  ]) expect(evidenceLinkSchema.safeParse(record).success).toBe(false);
});

test('component inventory excludes dependency fields and validates capabilities and scope separately', () => {
  expect(componentSchema.parse({ ...component, categories: [], scope_category: 'cui' }).categories).toEqual([]);
  for (const record of [
    { ...component, scope_category: 'mfa' }, { ...component, categories: ['spa'] },
    { ...component, managed_by: 'intune' }, { ...component, provider: {} },
  ]) expect(componentSchema.safeParse(record).success).toBe(false);
});

test('duplicate records and dangling references fail with the offending field path', () => {
  const invalid: [unknown, string][] = [
    [{ components: [component, component] }, 'components.1.component_id'],
    [{ evidence: [item, item] }, 'evidence.1.evidence_id'],
    [{ implementations: [implementation, implementation] }, 'implementations.1.objective_id'],
    [{ poams: [plan, plan] }, 'poams.1.requirement_id'],
    [{ components: [] }, 'implementations.0.component_ids.0'],
    [{ evidence: [] }, 'implementations.0.evidence.0.evidence_id'],
    [{ implementations: [{ ...na, evidence: [{ ...verified, evidence_id: 'entra' }] }] }, 'implementations.0.evidence.0.evidence_id'],
    [{ poams: [{ ...plan, closure_evidence: ['unknown'] }] }, 'poams.0.closure_evidence.0'],
  ];
  for (const [patch, path] of invalid) {
    const result = workspaceSchema.safeParse(Object.assign({}, sample, patch));
    expect(result.error?.issues.map(issue => issue.path.join('.'))).toContain(path);
  }
});

test('plans only reference objectives belonging to their own requirement', () => {
  expect(planSchema.safeParse({ ...plan, requirement_id: '3.99.1', objective_ids: [] }).success).toBe(false);
  expect(planSchema.safeParse({ ...plan, objective_ids: ['3.1.1[b]'] }).success).toBe(false);
  expect(planSchema.safeParse({ ...plan, milestones: [] }).success).toBe(false);
  expect(planSchema.safeParse({ ...plan, target_date: '2026-02-29' }).success).toBe(false);
});

test('file references cannot be absolute paths, URLs, or parent traversal', () => {
  for (const path of ['/etc/hosts', '../outside', 'files/../outside', 'C:/file', 'D:\\example', 'https://example.com', 'a\0b']) {
    expect(evidenceSchema.safeParse({ ...item, path }).success, path).toBe(false);
  }
});

test('closure requires attached proof and files must resolve inside the workspace', ({ onTestFinished }) => {
  const parent = mkdtempSync(join(tmpdir(), 'poamslayer-files-'));
  onTestFinished(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'workspace');
  mkdirSync(dir);
  const poams = [{ ...plan, closed_at: '2026-09-20', closure_evidence: ['devices'] }];
  expect(workspaceSchema.safeParse({ ...sample, poams }).success).toBe(false);
  const workspace: Workspace = workspaceSchema.parse({ ...sample, poams, evidence: [{ ...item, path: 'export.csv' }] });
  expect(() => validateFiles(workspace, dir)).toThrow(/missing/);
  writeFileSync(join(dir, 'export.csv'), 'device,approved');
  validateFiles(workspace, dir);
  expect(() => validateFiles({ ...workspace, evidence: [{ ...item, path: '.' }] }, dir)).toThrow(/regular file/);
  for (const name of ['workspace.yaml', 'workspace.yaml.tmp']) {
    writeFileSync(join(dir, name), 'metadata');
    const record = { ...workspace, evidence: [{ ...item, path: name }] };
    expect(() => validateFiles(record, dir)).toThrow(/workspace metadata/);
  }
  writeFileSync(join(parent, 'other.csv'), 'external');
  symlinkSync(join(parent, 'other.csv'), join(dir, 'escape.csv'));
  expect(() => validateFiles({ ...workspace, evidence: [{ ...item, path: 'escape.csv' }] }, dir)).toThrow(/outside/);
});
