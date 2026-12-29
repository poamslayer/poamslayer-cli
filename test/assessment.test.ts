import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { stringify } from 'yaml';
import { afterAll, expect, test } from 'vitest';
import { loadDataset, loadProfiles } from '../src/data.js';
import { matchProducts } from '../src/stack.js';
import { init } from '../src/workspace.js';
import { loadWorkspace, readYaml } from '../src/workspace-read.js';
import { environmentSchema, type Environment } from '../src/workspace-schema.js';
import { calculateSprs, check } from '../src/check.js';
import {
  evidenceIssues,
  evidenceStatus,
  flowIssues,
  poamIssues,
  validationIssues,
  crmIssues,
} from '../src/assessment.js';
import { pendingContracts, readEnvironment, updateRegister } from '../src/discovery.js';
import { findScenarios, getScenario, linkedScenarios, snapshot } from '../src/scenarios.js';
import { ssp } from '../src/render-content.js';
import { sync } from '../src/sync.js';
import { render } from '../src/render.js';
import { impact } from '../src/impact.js';
import { setObjective } from '../src/set.js';
import { catalog } from '../src/catalog.js';
import { schema } from '../src/lookup.js';

const data = loadDataset();
const root = mkdtempSync(join(tmpdir(), 'assessment-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
function sample(name: string) {
  const dir = join(root, name);
  init(data, matchProducts(loadProfiles(), [], 'm365-gcch'), { client: name, dir, sample: true, dryRun: false });
  return dir;
}
const mesa = readYaml('test/fixtures/red-mesa.yaml', environmentSchema);
const save = (dir: string, env: Environment) => writeFileSync(join(dir, 'environment.yaml'), stringify(env));
const base = sample('baseline');
const { controls } = loadWorkspace(data, base);
const row = controls[0].state.objectives['3.1.1[a]'];

const sharepoint = {
  id: 'sharepoint-online',
  name: 'SharePoint Online (GCC High)',
  category: 'cloud_saas',
  audience: 'non_privileged',
  access_point: 'Entra ID Conditional Access',
  encryption: 'TLS 1.2 or later',
  maintenance: false,
} as const;

const remoteEnvironment: Environment = {
  schema_version: 1,
  customer: { name: 'Remote access test', boundary: 'Engineering' },
  control_planes: {},
  assets: [],
};
const externalFlow = {
  from: 'cad-server', to: 'cloud', data_type: 'Drawings', medium: 'Internet',
  custody: 'Engineering', storage: 'Library', disposal: 'Controlled deletion',
  encrypted: true, external: true,
} as const;

test('environment schema and example publish a strict remote access register', () => {
  expect(environmentSchema.parse(remoteEnvironment)).not.toHaveProperty('remote_access_methods');
  expect(environmentSchema.parse({ ...remoteEnvironment, remote_access_methods: [] }).remote_access_methods).toEqual([]);
  expect(environmentSchema.parse({ ...remoteEnvironment, remote_access_methods: [sharepoint] }).remote_access_methods)
    .toEqual([sharepoint]);
  const published = schema('environment');
  expect(published).toHaveProperty('properties.remote_access_methods.type', 'array');
  expect(published).toHaveProperty('examples.0.remote_access_methods.0', sharepoint);
  expect(environmentSchema.safeParse((published as { examples: unknown[] }).examples[0]).success).toBe(true);

  for (const invalid of [
    { id: '  ' }, { name: '' }, { category: 'saas' }, { audience: 'guest' },
    { access_point: '' }, { encryption: '' }, { maintenance: 'yes' },
    { maintenance: undefined }, { monitoring: 'SIEM' },
  ]) {
    expect(environmentSchema.safeParse({
      ...remoteEnvironment, remote_access_methods: [{ ...sharepoint, ...invalid }],
    }).success).toBe(false);
  }
  expect(() => environmentSchema.parse({
    ...remoteEnvironment, remote_access_methods: [sharepoint, { ...sharepoint, id: ' sharepoint-online ' }],
  })).toThrow('Duplicate remote access method ID');
});

test('audit prompts for a Level 2 remote access inventory when the environment has external access indicators', () => {
  const dir = sample('remote-inventory');
  const code = 'uninventoried_remote_access';
  const plane = { product: 'External service', scope_category: 'spa' as const, categories: ['policy_sop' as const] };
  const indicators: Partial<Environment>[] = [
    { control_planes: { provider: { ...plane, categories: ['csp'] } } },
    { control_planes: { provider: { ...plane, categories: ['esp_msp'] } } },
    ...(['csp', 'esp', 'msp', 'mssp'] as const).map((provider_type) => ({
      control_planes: { provider: { ...plane, categories: ['policy_sop' as const], provider_type } },
    })),
    { flows: [externalFlow] },
  ];
  for (const [index, indicator] of indicators.entries()) {
    save(dir, { ...remoteEnvironment, ...indicator, remote_access_methods: index % 2 ? [] : undefined });
    const result = check(data, dir, false, true);
    const gap = result.gaps.find(issue => issue.code === code);
    expect(gap?.message).toContain('under remote_access_methods');
    expect(result.stakeholder_agenda?.Management).toContainEqual(gap);
  }
  for (const env of [
    { ...remoteEnvironment, flows: [{ ...externalFlow, external: false }] },
    { ...remoteEnvironment, flows: [externalFlow], remote_access_methods: [sharepoint] },
  ]) {
    save(dir, env);
    expect(check(data, dir, false, true).gaps.map(issue => issue.code)).not.toContain(code);
  }
  save(dir, { ...remoteEnvironment, flows: [externalFlow] });
  const level1 = check(data, dir, false, true, true);
  expect(level1.gaps.map(issue => issue.code)).not.toContain(code);
  expect(level1.stakeholder_agenda?.Management.map(issue => issue.code)).not.toContain(code);
});

test('remote access names are inventory data', () => {
  const dir = sample('remote-suites');
  save(dir, { ...remoteEnvironment, remote_access_methods: [{ ...sharepoint, name: 'Microsoft 365' }] });
  expect(check(data, dir, false, false).warnings).toEqual([]);
});

test('audit flags N/A only when remote access facts indicate the Level 2 objective applies', () => {
  const dir = sample('remote-na');
  const ids = ['3.1.12[a]', '3.1.15[a]', '3.7.5[a]'];
  const falseNa = (level1 = false) => {
    const result = check(data, dir, false, true, level1);
    const gaps = result.gaps.filter(issue => issue.code === 'remote_access_false_na');
    expect(result.stakeholder_agenda?.IT.filter(issue => issue.code === 'remote_access_false_na')).toEqual(gaps);
    return gaps.map(issue => issue.objective_id);
  };
  save(dir, { ...remoteEnvironment, remote_access_methods: [{ ...sharepoint, audience: 'both', maintenance: true }] });
  expect(falseNa()).toEqual([]);

  for (const id of ids) {
    const patch = { status: 'na', responsibility: 'na' };
    setObjective(data, id, dir, { ...patch, narrative: 'Recorded as N/A during discovery.' }, false, false);
  }
  expect(falseNa()).toEqual(ids);
  expect(falseNa(true)).toEqual([]);
  save(dir, { ...remoteEnvironment, remote_access_methods: [{ ...sharepoint, audience: 'privileged_only' }] });
  expect(falseNa()).toEqual(ids.slice(0, 2));
  save(dir, { ...remoteEnvironment, remote_access_methods: [sharepoint] });
  expect(falseNa()).toEqual(ids.slice(0, 1));
  save(dir, { ...remoteEnvironment, flows: [externalFlow] });
  expect(falseNa()).toEqual(ids.slice(0, 1));
  save(dir, remoteEnvironment);
  expect(falseNa()).toEqual([]);
});

test('all scenarios have valid links and only guidance carries summaries', () => {
  const ids = new Set(data.controls.flatMap((c) => c.objectives.map((o) => o.objective_id)));
  const { entries } = snapshot.parse(JSON.parse(readFileSync('data/scenarios.json', 'utf8')));
  expect(findScenarios().results).toHaveLength(58);
  expect(new Set(entries.map((s) => s.slug)).size).toBe(58);
  for (const s of entries) expect(s.objective_ids.every((id) => ids.has(id))).toBe(true);
  const item = getScenario('erp-generated-cui-boundary');
  expect(findScenarios('ERP').results.map((s) => s.slug)).toContain(item.slug);
  const id = item.objective_ids[0];
  expect(linkedScenarios({ objective_id: id })).toContainEqual({ slug: item.slug, title: item.title });
  const get = catalog.find((c) => c.path === 'objectives get')!;
  expect(get.run([id], {}, false)).not.toHaveProperty('scenarios');
  expect(get.run([id], { guidance: true }, false)).toHaveProperty('scenarios');
});

test('sync documents shared CRMA and specialized links only in the SSP boundary', () => {
  const dir = sample('mesa');
  const env = structuredClone(mesa);
  const links = { auth_via: 'idp', managed_by: 'mdm', protected_by: 'edr', logs_to: 'siem', app_rbac: 'local' };
  Object.assign(env.assets.find(a => a.id === 'SALES')!, links);
  Object.assign(env.assets.find(a => a.id === 'CELL')!, links, { has_internal_storage: true });
  save(dir, env);
  sync(data, dir, false);

  const { environment, controls, errors } = loadWorkspace(data, dir);
  expect(errors).toEqual([]);
  expect(environment!.assets.find(a => a.id === 'CELL')).toMatchObject({ type: 'cnc', has_internal_storage: true });
  const rows = controls.flatMap(({ state }) => Object.entries(state.objectives));
  const assets = ssp(environment!, controls).blocks.flatMap(block =>
    block.kind === 'table' && block.headers.includes('Control-Plane Links') ? block.rows : [],
  );
  for (const id of ['SALES', 'CELL']) {
    expect(rows.filter(([, r]) => r.target_assets.includes(id)).map(([key]) => key)).toEqual(['3.12.4[b]']);
    expect(rows.some(([, r]) => r.exceptions.some(e => e.asset_id === id))).toBe(false);
    expect(assets.find(r => String(r[0]).startsWith(id + '\n'))?.[3]).toBe(
      'Authentication: idp\nManagement: mdm\nProtection: edr\nLogging: siem\nApplication RBAC: local',
    );
  }
  const audit = check(data, dir, false, true);
  expect(audit).not.toHaveProperty('findings');
});

test('a single evidence record needs an explicit cadence for freshness checks', () => {
  const record = { path: 'a', description: 'export', evidence_type: 'directory_export' as const };
  expect(evidenceIssues({ ...row, evidence: [record] })).toEqual([]);
  expect(evidenceIssues({ ...row, evidence: [{ ...record, collected_at: '2000-01-01' }] })).toEqual([]);
  expect(evidenceIssues({ ...row, evidence: [{ ...record, cadence: 'monthly' }] }))
    .toEqual([expect.objectContaining({ code: 'undated_evidence' })]);
});

test('strict evidence checks reject contradictory records', () => {
  const dir = sample('proof');
  writeFileSync(join(dir, 'a'), 'sample');
  setObjective(
    data,
    '3.1.1[a]',
    dir,
    { evidence: [{ path: 'a', description: 'report', status: 'contradictory' }] },
    false,
    false,
  );
  expect(check(data, dir, true, false).errors.map((e) => e.code)).toContain('contradictory');
});

test.each([
  ['weekly', 7],
  ['monthly', 30],
  ['quarterly', 90],
  ['annual', 365],
] as const)('freshness boundary %s', (cadence, window) => {
  const e = { path: 'a', description: 'sample', cadence, collected_at: '2025-01-01', status: 'verified' as const };
  const later = (n: number) => new Date(Date.parse(e.collected_at) + n * 86400000).toISOString().slice(0, 10);
  expect(evidenceStatus(e, later(window))).toBe('verified');
  expect(evidenceStatus(e, later(window + 1))).toBe('stale');
  expect(e.status).toBe('verified');
});

test('provider validation requires authorization or reviewed equivalency, flowdown and verified mode', () => {
  const env = structuredClone(mesa);
  env.itar = true;
  const cloud = env.control_planes.cloud;
  Object.assign(cloud, {
    encrypts_cui: true,
    cmvp_status: 'historical',
    us_person_confirmed: false,
    remote_shell_capability: true,
  });
  const codes = () =>
    validationIssues(env)
      .filter((i) => i.asset_id === 'cloud')
      .map((i) => i.code);
  expect(codes()).toEqual(['fedramp', 'flowdown', 'cmvp']);
  Object.assign(cloud, {
    fedramp_status: 'authorized',
    marketplace_id: 'example',
    authorized_sku_boundary: 'Tenant A',
    dfars_7012_cg_flowdown: 'yes',
    cmvp_status: 'active',
    cmvp_cert_number: '123',
    fips_mode_verified: true,
    us_person_confirmed: true,
  });
  expect(codes()).toEqual([]);
  cloud.fedramp_status = 'equivalency_boe';
  expect(codes()).toEqual(['fedramp']);
  Object.assign(cloud, {
    boe_reviewed_at: '2025-01-01',
    boe_3pao: 'Reviewer',
    boe_parts: { ssp: 'A', sap: 'B', sar: 'C', poam: 'D', monitoring_strategy: 'E', monthly_summary: 'F' },
  });
  expect(codes()).toEqual([]);
  cloud.fips_mode_verified = false;
  expect(codes()).toContain('cmvp');
  expect(crmIssues(env, { ...row, status: 'inherited', provider_ref: 'cloud' }, base)).toHaveLength(1);
  cloud.crm_path = 'crm.pdf';
  writeFileSync(join(base, 'crm.pdf'), 'example');
  expect(crmIssues(env, { ...row, status: 'inherited', provider_ref: 'cloud' }, base)).toEqual([]);
  expect(
    crmIssues(env, { ...row, status: 'shared', provider_ref: 'cloud', provider_responsibility: 'hosting' }, base),
  ).toHaveLength(1);
});

test('conditional gate at 88, 87, all prohibited controls and both encryption outcomes', () => {
  const copy = structuredClone(controls);
  for (const c of copy) for (const o of Object.values(c.state.objectives)) o.status = 'implemented';
  expect(calculateSprs(copy, 'non_fips')).toMatchObject({
    score: 107,
    conditional_eligible: true,
    blocking_controls: [],
  });
  expect(calculateSprs(copy, 'none')).toMatchObject({
    score: 105,
    conditional_eligible: false,
    blocking_controls: ['3.13.11'],
  });
  for (const id of ['3.1.20', '3.1.22', '3.12.4', '3.10.3', '3.10.4', '3.10.5', '3.1.1']) {
    const objective = Object.values(copy.find((c) => c.control.id === id)!.state.objectives)[0];
    objective.status = 'planned';
    expect(calculateSprs(copy)).toMatchObject({ conditional_eligible: false, blocking_controls: [id] });
    objective.status = 'implemented';
  }
  const eligible = copy.filter((c) => c.control.sprsPoints === 1 && c.control.poamEligible === true);
  for (const c of eligible.slice(0, 22)) Object.values(c.state.objectives)[0].status = 'planned';
  expect(calculateSprs(copy)).toMatchObject({ score: 88, conditional_eligible: true });
  Object.values(eligible[22].state.objectives)[0].status = 'planned';
  expect(calculateSprs(copy)).toMatchObject({ score: 87, conditional_eligible: false, below_threshold: true });
});

const plan = {
  control_id: '3.1.3',
  root_cause: 'Missing review',
  milestones: ['Review rules'],
  owner: 'Taylor',
  resources: '8 hours',
  conditional_status_date: '2025-01-01',
  target_date: '2025-06-30',
  closure_evidence: [],
};
test('formal POA&M dates use elapsed calendar days', () => {
  const env = { ...mesa, poams: [plan] };
  expect(poamIssues(env, '2025-05-01')).toEqual([]);
  expect(poamIssues(env, '2025-05-02')[0].error).toBe(false);
  expect(poamIssues(env, '2025-07-01')[0].error).toBe(true);
  expect(poamIssues({ ...mesa, poams: [{ ...plan, target_date: '2025-07-01' }] }, '2025-01-01')[0].error).toBe(
    true,
  );
});

test('intake keeps export controls independent of CUI, flags pending decisions and preserves dry runs', () => {
  const dir = sample('intake');
  const c = {
    prime_or_agency: 'Prime',
    clauses: ['252.204-7012'],
    flow_downs: [],
    markings: [],
    deliverables: ['part'],
    origin: 'contractor',
    outcome: 'proprietary',
    export_control: 'itar',
    classification_authority: 'OEM',
    owner: 'Sam',
    escalation: 'Counsel',
  };
  updateRegister(dir, 'contracts', 'a', c, true, true);
  expect(readEnvironment(dir).contracts).toBeUndefined();
  updateRegister(dir, 'contracts', 'a', c, false, true);
  updateRegister(dir, 'contracts', 'b', { ...c, outcome: 'fci', export_control: 'none' }, false, true);
  updateRegister(dir, 'contracts', 'c', { ...c, outcome: 'cui', cui_category: ['CTI','EXPT'], export_control: ['ear','itar'] }, false, true);
  expect(pendingContracts(readEnvironment(dir))).toEqual([]);
  updateRegister(
    dir,
    'contracts',
    'b',
    { outcome: 'potentially_cui_notice_sent', export_control: 'pending' },
    false,
  );
  const env = readEnvironment(dir);
  expect(pendingContracts(env)).toHaveLength(1);
  env.control_planes.msp = {
    product: 'Example MSP',
    categories: ['esp_msp'],
    scope_category: 'spa',
    us_person_confirmed: false,
    holds_encryption_keys: true,
  };
  expect(validationIssues(env).filter(i => i.asset_id === 'msp')).toEqual([]);
  expect(
    check(data, dir, false, true).stakeholder_agenda!.Management.some((i) => i.code === 'pending_determination'),
  ).toBe(true);
});

test('diff compares committed versions, including firewall vs. tenant replacement', () => {
  const dir = sample('changes');
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args]);
  const env = structuredClone(mesa);
  const commit = () => {
    save(dir, env);
    git('add', '.');
    git('commit', '-qm', 'Snapshot');
  };
  commit();
  env.control_planes.edge.fips_mode_verified = true;
  commit();
  expect(impact(data, dir, 'HEAD~1', 'HEAD')).toMatchObject({
    classification: '3.4.3',
    plane_ids: ['edge'],
    affected: expect.any(Array),
  });
  env.control_planes.cloud.instance = 'New tenant';
  commit();
  const diff = impact(data, dir, 'HEAD~1', 'HEAD');
  expect(diff.classification).toBe('3.4.4');
  expect(diff.affected.map((a) => a.objective_id)).toContain('3.12.4[b]');
}, 30000);

test('all reports use the same graph, provider, evidence and POA&M state', async () => {
  const dir = sample('reports');
  const env = readEnvironment(dir);
  env.cage_codes = ['AAAA1', 'BBBB2'];
  env.poams = [plan];
  env.flows = [
    {
      from: 'cad-server',
      to: 'erp-app',
      data_type: 'Drawings',
      medium: 'Internet',
      custody: 'Team',
      storage: 'Vault',
      disposal: 'Wipe',
      encrypted: false,
    },
  ];
  expect(flowIssues(env)).toEqual([]);
  env.flows[0].external = false;
  expect(flowIssues(env)).toEqual([]);
  env.flows[0].external = true;
  expect(flowIssues(env)).toHaveLength(1);
  env.assets.push({ id: 'guest', type: 'workstation', scope_category: 'out_of_scope' });
  expect(flowIssues({ ...env, flows: [{ ...env.flows[0], from: 'guest', to: 'missing' }] })).toHaveLength(3);
  save(dir, env);
  setObjective(
    data,
    '3.1.1[a]',
    dir,
    {
      evidence: [
        {
          path: 'missing',
          description: 'sample',
          reviewer: 'Casey',
          cadence: 'quarterly',
          collected_at: '2020-01-01',
          status: 'verified',
          evidence_type: 'directory_export',
          scope: 'Vault',
          test_outcome: 'Pass',
        },
      ],
    },
    false,
    false,
  );
  const options = { dir, dryRun: false };
  for (const target of ['ssp', 'evidence-matrix', 'poam', 'readiness', 'scorecard', 'flows']) {
    const format = target === 'flows' ? 'mmd' : 'html';
    const result = await render(data, target, { ...options, format });
    const content = readFileSync(result.path, 'utf8');
    if (target === 'ssp')
      for (const s of ['Master FedRAMP', 'Inheritance &amp; CRM', 'Drawings moves from cad-server'])
        expect(content).toContain(s);
    if (target === 'evidence-matrix')
      for (const s of ['stale', 'Casey', 'directory_export', 'Vault']) expect(content).toContain(s);
    if (target === 'flows') expect(content).toContain('n0 -->|"Drawings via Internet"| n1');
    if (target === 'poam') expect(content).toContain('180-day');
    if (['readiness', 'scorecard'].includes(target)) expect(content).toContain('AAAA1, BBBB2');
  }
  for (const format of ['md', 'docx', 'pdf'])
    expect(await render(data, 'poam', { ...options, format })).toHaveProperty('bytes');
}, 30000);

test('Level 1 filters 17 requirements and 59 objectives and does not project a Level 2 score', () => {
  const l1 = data.controls.filter((c) => c.level1);
  expect(l1).toHaveLength(17);
  expect(l1.flatMap((c) => c.objectives).filter((o) => o.level1)).toHaveLength(59);
  expect(check(data, base, false, false, true)).toMatchObject({
    completeness: { control_files: 17, objectives: 59 },
    sprs: null,
  });
  expect(() =>
    catalog.find((c) => c.path === 'objectives get')!.run(['3.1.12[a]'], { level: '1' }, false),
  ).toThrow();
});

test.each([
  ['mock-assessment', [
    'objectives list --family AC --stakeholder IT',
    'objectives list --asset erp-app',
    "objectives get '3.1.1[a]' --guidance",
    'scenarios search "ERP"',
    'scenarios get erp-generated-cui-boundary',
    'check --group-by stakeholder',
  ]],
  ['simplification', [
    'scope guide',
    'contracts validate',
    'scenarios get existing-email-dedicated-cui-workstations',
    'scenarios get erp-generated-cui-boundary',
    'objectives list --level 1',
    'render flows --dry-run',
    'check --level 1',
  ]],
])(
  'playbook %s runs against an isolated sample',
  (name, commands) => {
    const dir = sample(name);
    expect(commands.length).toBeGreaterThan(5);
    for (const line of commands) {
      const args = Array.from(line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g), (m) => m[1] ?? m[2] ?? m[3]);
      const op = catalog.find((c) => c.path.split(' ').every((part, i) => args[i] === part));
      expect(op, line).toBeDefined();
      if (op!.writes) expect(args).toContain('--dry-run');
      const output = execFileSync(process.execPath, [join(process.cwd(), 'dist/cli.js'), ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(JSON.parse(output)).toBeDefined();
    }
  },
  30000,
);

test('evidence ageing is read-only during an actual check', () => {
  const dir = sample('ages');
  writeFileSync(join(dir, 'log'), 'sample');
  const result = setObjective(
    data,
    '3.3.1[c]',
    dir,
    {
      evidence: [
        {
          path: 'log',
          description: 'sample',
          status: 'verified',
          evidence_type: 'audit_log',
          cadence: 'weekly',
          collected_at: '2020-01-01',
        },
      ],
    },
    false,
    false,
  );
  const before = readFileSync(result.file);
  expect(check(data, dir, false, false).gaps).toContainEqual(
    expect.objectContaining({ code: 'stale', objective_id: '3.3.1[c]' }),
  );
  expect(readFileSync(result.file)).toEqual(before);
});

test('formal eligibility, Level 1 and closure dates are independent checks', () => {
  const dir = sample('formal');
  const ids = ['3.12.4','3.1.20','3.1.22','3.10.3','3.10.4','3.10.5','3.1.1','3.1.5','3.13.11'];
  const poams = ids.map(control_id => ({ ...plan, control_id }));
  save(dir, { ...mesa, poams, cui_encryption: 'none' });
  const rejected = () => check(data, dir, false, false).errors.filter(e => e.code === 'poam_ineligible').map(e => e.control_id);
  expect(rejected()).toEqual(ids);
  save(dir, { ...mesa, poams, cui_encryption: 'non_fips' });
  expect(rejected()).toEqual(ids.slice(0, -1));
  save(dir, { ...mesa, assessment_type: 'l1_self', poams: [plan] });
  expect(check(data, dir, false, false, true).errors.some(e => e.code === 'poam_level')).toBe(true);
  const draft = { ...plan, conditional_status_date: undefined, closed_at: '2099-01-01', closure_evidence: ['proof'] };
  expect(poamIssues({ ...mesa, poams: [draft] })[0].message).toMatch(/future/);
});

test('MFA partial credit, encryption conflict and dual-role facts', () => {
  const mfa = controls.filter(c => c.control.id === '3.5.3');
  expect(calculateSprs(mfa, undefined, 'remote_and_privileged_only').deductions).toBe(3);
  expect(calculateSprs(mfa, undefined, 'none').deductions).toBe(5);
  const dir = sample('encryption');
  save(dir, { ...mesa, cui_encryption: 'none' });
  setObjective(data, '3.13.11[a]', dir, { status: 'implemented', responsibility: 'osc' }, false, false);
  expect(check(data, dir, false, false).errors.some(e => e.code === 'encryption_conflict')).toBe(true);
  expect(environmentSchema.safeParse({ ...mesa, assets: [{ id: 'dual', type: 'service', provider_type: ['msp','csp'] }],
    }).success).toBe(true);
});
