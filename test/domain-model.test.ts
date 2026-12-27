import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { parse, stringify } from 'yaml';
import { cadence, evidenceIssues, validationIssues } from '../src/assessment.js';
import { check } from '../src/check.js';
import { loadDataset, loadProfiles } from '../src/data.js';
import { advisories, readEnvironment, updateRegister } from '../src/discovery.js';
import { calculateSprs } from '../src/domain.js';
import { ssp } from '../src/render-content.js';
import { readiness } from '../src/reports.js';
import { createResolver } from '../src/resolver.js';
import { setObjective } from '../src/set.js';
import { matchProducts } from '../src/stack.js';
import { sync } from '../src/sync.js';
import { init } from '../src/workspace.js';
import { loadWorkspace } from '../src/workspace-read.js';
import { environmentSchema, objectiveStateSchema, type Environment } from '../src/workspace-schema.js';

const data = loadDataset();
const objectives = data.controls.flatMap((c) => c.objectives);
const objective = (id: string) => objectives.find((o) => o.objective_id === id)!;
const root = mkdtempSync(join(tmpdir(), 'poamslayer-domain-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function baseEnv(): Environment {
  return environmentSchema.parse({
    schema_version: 1,
    customer: { name: 'Domain Model Test', boundary: 'CUI Enclave' },
    control_planes: {
      idp: { product: 'Microsoft Entra ID', categories: ['idp_directory', 'mfa', 'pam_admin'] },
      mdm: { product: 'Microsoft Intune', categories: ['mdm_endpoint_cfg', 'patch_mgmt'] },
      edr: { product: 'Microsoft Defender for Endpoint', categories: ['edr_av', 'vuln_mgmt', 'dns_web_filter'] },
      siem: { product: 'SIEM / SOC', categories: ['siem_logging'] },
    },
    assets: [],
  });
}

test('environment schema enforces scope-category, asset-property, category, FedRAMP/CMVP, and POA&M invariants', () => {
  const env = baseEnv();

  // Out-of-scope, CRMA, and specialized assets reject dependency links and mismatched scope fields
  for (const invalidAsset of [
    { id: 'a', type: 'workstation', scope_category: 'out_of_scope', auth_via: 'standalone' },
    { id: 'a', type: 'workstation', scope_category: 'out_of_scope', risk_policy: 'Policy' },
    { id: 'a', type: 'workstation', scope_category: 'crma', managed_by: 'manual' },
    { id: 'a', type: 'workstation', scope_category: 'crma', separation: 'VLAN 10' },
    { id: 'a', type: 'cnc', scope_category: 'specialized', specialized_type: 'ot', logs_to: 'none' },
    { id: 'a', type: 'workstation', scope_category: 'cui', risk_policy: 'Policy' },
    { id: 'a', type: 'workstation', scope_category: 'cui', separation: 'VLAN 10' },
    { id: 'a', type: 'workstation', scope_category: 'cui', has_internal_storage: true },
    { id: 'a', type: 'cui_application', scope_category: 'cui', app_rbac: 'Local' },
  ]) {
    expect(environmentSchema.safeParse({ ...env, assets: [invalidAsset] }).success, JSON.stringify(invalidAsset)).toBe(false);
  }

  // Control planes reject unknown component categories
  expect(environmentSchema.safeParse({
    ...env,
    control_planes: { ...env.control_planes, bad: { product: 'Typo', categories: ['idp_dir'] } },
  }).success).toBe(false);

  // FedRAMP and CMVP contradictions are rejected
  for (const badPlane of [
    { product: 'Cloud', categories: ['csp'], fedramp_status: 'none', marketplace_id: 'FR1234' },
    { product: 'Cloud', categories: ['csp'], fedramp_status: 'none', boe_3pao: 'Assessor' },
    { product: 'Cloud', categories: ['csp'], fedramp_status: 'authorized', boe_3pao: 'Assessor' },
    { product: 'Crypto', categories: ['disk_encryption'], cmvp_status: 'missing', fips_mode_verified: true },
  ]) {
    expect(environmentSchema.safeParse({
      ...env,
      control_planes: { ...env.control_planes, test: badPlane },
    }).success, JSON.stringify(badPlane)).toBe(false);
  }

  // Duplicate POA&M control IDs are rejected
  const poamEntry = {
    control_id: '3.1.3',
    root_cause: 'Missing review',
    milestones: ['Complete review'],
    owner: 'IT',
    resources: '4 hours',
    target_date: '2026-06-01',
    closure_evidence: [],
  };
  expect(environmentSchema.safeParse({ ...env, poams: [poamEntry, poamEntry] }).success).toBe(false);
});

test('unified asset kinds align resolver and advisories for ERP, MFP, and mobile devices', () => {
  const env = environmentSchema.parse({
    ...baseEnv(),
    assets: [
      { id: 'erp-1', type: 'erp', scope_category: 'cui', auth_via: 'idp', app_rbac: 'local', logs_to: 'siem' },
      { id: 'mfp-1', type: 'mfp', scope_category: 'cui', auth_via: 'standalone', managed_by: 'manual', has_internal_storage: true },
      { id: 'phone-1', type: 'mobile_device', scope_category: 'cui', auth_via: 'idp', managed_by: 'manual', logs_to: 'none' },
    ],
  });

  const resolve = createResolver(env);
  // ERP triggers both local-RBAC exceptions and ERP advisory
  expect(resolve(objective('3.1.2[b]')).exceptions.map((e) => e.asset_id)).toContain('erp-1');
  expect(resolve(objective('3.1.5[b]')).exceptions.map((e) => e.asset_id)).toContain('erp-1');
  // MFP triggers both printer storage encryption exception and print advisory
  expect(resolve(objective('3.13.16[a]')).exceptions.map((e) => e.asset_id)).toContain('mfp-1');
  // Mobile device excludes logging infrastructure (3.3.8/3.3.9) while keeping mobile controls (3.1.18)
  expect(resolve(objective('3.3.8[a]')).exceptions.map((e) => e.asset_id)).not.toContain('phone-1');
  expect(resolve(objective('3.1.18[b]')).exceptions.map((e) => e.asset_id)).toContain('phone-1');

  const findings = advisories(env, root).map((f) => f.id);
  expect(findings).toContain('erp:erp-1');
  expect(findings).toContain('print:mfp-1');
});

test('standalone DNS filter applies workspace-wide while EDR stays endpoint-scoped and assets do not spoof plane categories', () => {
  const env = environmentSchema.parse({
    ...baseEnv(),
    control_planes: {
      ...baseEnv().control_planes,
      dns: { product: 'Cloudflare Gateway', categories: ['dns_web_filter'] },
    },
    assets: [
      { id: 'laptops', type: 'workstations', scope_category: 'cui', auth_via: 'idp', managed_by: 'mdm', protected_by: 'edr' },
      { id: 'weird-asset', type: 'csp', scope_category: 'cui' },
    ],
  });

  const resolve = createResolver(env);
  const dnsObjective = objective('3.13.13[a]');
  expect(resolve(dnsObjective).products).toContain('Cloudflare Gateway');

  // Without a standalone DNS plane and with no asset pointing protected_by to EDR, EDR stays scoped to linked assets
  const noDns = environmentSchema.parse({
    ...baseEnv(),
    assets: [{ id: 'unprotected', type: 'workstations', scope_category: 'cui', auth_via: 'idp' }],
  });
  expect(createResolver(noDns)(dnsObjective).products).not.toContain('Microsoft Defender for Endpoint');

  // Asset with type: 'csp' does not accidentally trigger CSP FedRAMP validation
  expect(validationIssues(env).filter((i) => i.asset_id === 'weird-asset')).toEqual([]);
});

test('status and responsibility reject contradictions and handle N/A consistently across check, evidence, SSP, and readiness', () => {
  const dir = join(root, 'na-consistency');
  init(data, matchProducts(loadProfiles(), [], 'm365-gcch'), { client: 'NA Test', dir, sample: true, dryRun: false });
  const { controls } = loadWorkspace(data, dir);
  const sampleRow = controls[0].state.objectives['3.1.1[a]'];

  for (const bad of [
    { status: 'implemented', responsibility: 'na' },
    { status: 'inherited', responsibility: 'na' },
    { status: 'shared', responsibility: 'na' },
    { status: 'na', responsibility: 'inherited' },
    { status: 'na', responsibility: 'shared' },
    { status: 'inherited', responsibility: 'osc' },
    { status: 'shared', responsibility: 'osc' },
  ]) {
    expect(objectiveStateSchema.safeParse({ ...sampleRow, ...bad }).success, JSON.stringify(bad)).toBe(false);
  }

  // Mark 3.1.1[a] as responsibility: na (with status: planned) and narrative
  setObjective(data, '3.1.1[a]', dir, {
    status: 'planned',
    responsibility: 'na',
    narrative: 'Not applicable to this test enclave.',
  }, false, false);

  const loaded = loadWorkspace(data, dir);
  const row = loaded.controls[0].state.objectives['3.1.1[a]'];
  // Evidence pairing skips N/A even when responsibility === 'na'
  expect(evidenceIssues('3.1.1[a]', { ...row, evidence: [{ path: 'missing', description: 'x' }] }, dir)
    .map((i) => i.code)).not.toContain('evidence_pair');
  // SPRS treats responsibility === 'na' as closed
  const sprs = calculateSprs(loaded.controls);
  expect(sprs.poam_ineligible.find((c) => c.control_id === '3.1.1')?.open_objectives).not.toContain('3.1.1[a]');
  // SSP renders Applicability Rationale rather than Planned Implementation Statement
  const doc = ssp(loaded.environment!, loaded.controls);
  expect(doc.blocks.some((b) => b.kind === 'paragraph' && b.text.includes('Applicability Rationale: Not applicable'))).toBe(true);
  // Readiness counts missing_ssp_asset identically to check
  const env = readEnvironment(dir);
  const ready = readiness(env, loaded.controls, dir, false);
  const assetRow = ready.blocks
    .filter((b) => b.kind === 'table')
    .flatMap((b) => b.rows)
    .find((r) => r[0] === 'Asset Table');
  expect(assetRow?.[1]).toBe('0');

  // Remove cnc-machines from 3.12.4[b] target_assets -> both check and readiness flag it
  setObjective(data, '3.12.4[b]', dir, { target_assets: ['cui-workstations'] }, false, false);
  const afterRemove = loadWorkspace(data, dir);
  expect(check(data, dir, false, false).gaps).toContainEqual(expect.objectContaining({ code: 'missing_ssp_asset', asset_id: 'cnc-machines' }));
  const readyAfter = readiness(afterRemove.environment!, afterRemove.controls, dir, false);
  const assetRowAfter = readyAfter.blocks
    .filter((b) => b.kind === 'table')
    .flatMap((b) => b.rows)
    .find((r) => r[0] === 'Asset Table');
  expect(assetRowAfter?.[1]).toBe('1');
});

test('evidence_type rejects typos and covers all pairing types with cadences', () => {
  const dir = join(root, 'evidence-types');
  init(data, matchProducts(loadProfiles(), [], 'm365-gcch'), { client: 'Ev Test', dir, sample: false, dryRun: false });

  expect(() => setObjective(data, '3.1.1[a]', dir, {
    evidence: [{ path: 'evidence/a.txt', description: 'Export', evidence_type: 'approval_records' }],
  }, false, true)).toThrow();

  for (const type of [
    'directory_export', 'approval_record', 'config', 'effective_setting',
    'remediation', 'retest', 'restore_test', 'ir_plan',
  ] as const) {
    expect(cadence('3.99.99[a]', { path: 'a', description: 'd', evidence_type: type })).toBeDefined();
  }
});

test('harmless description edits do not reopen findings and rewritten exception prose stays tracked via key', () => {
  const dir = join(root, 'stability');
  init(data, matchProducts(loadProfiles(), [], 'm365-gcch'), { client: 'Stable', dir, sample: true, dryRun: false });
  writeFileSync(join(dir, 'evidence/proof.txt'), 'proof');

  // Resolve CNC finding
  updateRegister(dir, 'reviews', 'cnc:cnc-machines', {
    status: 'answered',
    rationale: 'Verified USB transfer log and media custody',
    evidence: ['evidence/proof.txt'],
  }, false);
  expect(advisories(readEnvironment(dir), dir).map((f) => f.id)).not.toContain('cnc:cnc-machines');

  // Edit description (non-security prose) and reorder keys -> finding stays resolved
  const envPath = join(dir, 'environment.yaml');
  const env = readEnvironment(dir);
  const cnc = env.assets.find((a) => a.id === 'cnc-machines')!;
  cnc.description = 'Updated shop-floor description with fixed typo';
  const reordered = {
    assets: env.assets.map((a) => (a.id === 'cnc-machines'
      ? { risk_policy: a.risk_policy, specialized_type: a.specialized_type, scope_category: a.scope_category, description: a.description, type: a.type, id: a.id }
      : a)),
    control_planes: env.control_planes,
    customer: env.customer,
    reviews: env.reviews,
    schema_version: env.schema_version,
  };
  writeFileSync(envPath, stringify(reordered));
  expect(advisories(readEnvironment(dir), dir).map((f) => f.id)).not.toContain('cnc:cnc-machines');

  // Changing a security fact (risk_policy) DOES reopen the finding
  cnc.risk_policy = 'Updated OT Policy Rev 2';
  writeFileSync(envPath, stringify(env));
  expect(advisories(readEnvironment(dir), dir).map((f) => f.id)).toContain('cnc:cnc-machines');

  // Rewriting an exception's prose reason preserves tracking across sync and check because of structured key
  const lockFile = join(dir, 'controls/01-AC/3.1.10.yaml');
  const lockControl = parse(readFileSync(lockFile, 'utf8'));
  const ex = lockControl.objectives['3.1.10[b]'].exceptions[0];
  expect(ex.key).toBe('managed_by:manual');
  setObjective(data, '3.1.10[b]', dir, {
    exceptions: [{
      asset_id: 'cad-server',
      key: 'managed_by:manual',
      reason: 'On-premises CAD server cannot join Intune and uses local GPO',
      mechanism: 'Local Windows GPO (15 min screen lock)',
      status: 'implemented',
    }],
  }, false, false);

  expect(sync(data, dir, false)).toMatchObject({ added_exceptions: 0, removed_stale_exceptions: 0 });
  const afterSync = parse(readFileSync(lockFile, 'utf8')).objectives['3.1.10[b]'].exceptions;
  expect(afterSync).toEqual([expect.objectContaining({
    asset_id: 'cad-server',
    key: 'managed_by:manual',
    reason: 'On-premises CAD server cannot join Intune and uses local GPO',
    mechanism: 'Local Windows GPO (15 min screen lock)',
    status: 'implemented',
  })]);
  expect(check(data, dir, false, false).gaps.filter((g) => g.objective_id === '3.1.10[b]' && g.asset_id === 'cad-server')).toEqual([]);
});
