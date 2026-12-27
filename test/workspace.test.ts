import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { loadDataset } from '../src/data.js';
import { categoriesByDependency, createResolver, resolveDependencies, workspaceCategories } from '../src/resolver.js';
import { controlSchema, environmentSchema, type Environment } from '../src/workspace-schema.js';

const dataset = loadDataset();
const objectives = dataset.controls.flatMap(control => control.objectives);
const cli = resolve('dist/cli.js');
let temp: string;

beforeEach(() => { temp = realpathSync(mkdtempSync(join(tmpdir(), 'poamslayer-test-'))); });
afterEach(() => { rmSync(temp, { recursive: true, force: true }); });

function runIn(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

function run(...args: string[]) {
  return runIn(temp, ...args);
}

function git(cwd: string, ...args: string[]) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

function readYaml(path: string) {
  return parse(readFileSync(path, 'utf8'));
}

const evidenceFolders = [
  '01-AC-Access-Control',
  '02-AT-Awareness-and-Training',
  '03-AU-Audit-and-Accountability',
  '04-CM-Configuration-Management',
  '05-IA-Identification-and-Authentication',
  '06-IR-Incident-Response',
  '07-MA-Maintenance',
  '08-MP-Media-Protection',
  '09-PS-Personnel-Security',
  '10-PE-Physical-Protection',
  '11-RA-Risk-Assessment',
  '12-CA-Security-Assessment',
  '13-SC-System-and-Communications-Protection',
  '14-SI-System-and-Information-Integrity',
];

test('CLI init dry run returns the planned tree and writes zero files', () => {
  const workspace = join(temp, 'acme-precision-machining');
  const preview = run('init', ' Acme Precision Machining ', '--dry-run');
  expect(preview).toMatchObject({ status: 0, stderr: '' });
  expect(preview.stdout.trim().split('\n')).toHaveLength(1);
  expect(JSON.parse(preview.stdout)).toMatchObject({
    workspace,
    dry_run: true,
    git: 'planned',
    environment_file: 'environment.yaml',
    agent_files: ['AGENTS.md', 'CLAUDE.md'],
    control_files: 110,
    objectives: 320,
    evidence_folders: 14,
    exceptions: expect.any(Number),
    evidence_directories: evidenceFolders.map(folder => join('evidence', folder)),
  });
  expect(readdirSync(temp)).toEqual([]);
  expect(existsSync(join(workspace, 'AGENTS.md'))).toBe(false);
  expect(existsSync(join(workspace, 'CLAUDE.md'))).toBe(false);
});

test('CLI init scaffolds a validated graph, 110 controls, 320 objectives and all 14 evidence directories', () => {
  const workspace = join(temp, 'client workspace');
  mkdirSync(workspace);
  const result = run('init', 'Acme Precision Machining', '--dir', workspace, '--pretty', '--sample');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const summary = JSON.parse(result.stdout);
  expect(summary).toMatchObject({
    workspace,
    dry_run: false,
    agent_files: ['AGENTS.md', 'CLAUDE.md'],
    control_files: 110,
    objectives: 320,
    evidence_folders: 14,
  });

  const agents = readFileSync(join(workspace, 'AGENTS.md'), 'utf8');
  expect(agents).toContain('## POAMSlayer');
  expect(agents).toContain('`poamslayer` skill');
  expect(agents).toContain('`poamslayer` CLI');
  expect(agents).not.toContain('Acme Precision Machining');
  expect(readFileSync(join(workspace, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n');

  const environment = environmentSchema.parse(readYaml(join(workspace, 'environment.yaml')));
  expect(environment.customer).toMatchObject({ name: 'Acme Precision Machining', preset: 'm365-gcch' });
  expect(environment.control_planes).toMatchObject({
    idp: { product: 'Microsoft Entra ID' },
    mdm: { product: 'Microsoft Intune' },
    csp: { product: 'Microsoft 365 GCC High' },
    edr: { product: 'Microsoft Defender for Endpoint' },
    policy: { product: 'Policy & SOP Pack' },
  });

  expect(readdirSync(join(workspace, 'evidence')).sort()).toEqual(evidenceFolders);
  for (const family of evidenceFolders) {
    expect(readdirSync(join(workspace, 'evidence', family))).toEqual(['.gitkeep']);
  }

  const controlRoot = join(workspace, 'controls');
  const families = readdirSync(controlRoot).sort();
  expect(families).toEqual(evidenceFolders.map(name => name.slice(0, 5)));
  const records = families.flatMap(family => readdirSync(join(controlRoot, family)).map(file => {
    const record = controlSchema.parse(readYaml(join(controlRoot, family, file)));
    expect(file).toBe(`${record.control_id}.yaml`);
    return record;
  }));
  expect(records).toHaveLength(110);
  const generated = Object.assign({}, ...records.map(record => record.objectives));
  expect(Object.keys(generated).sort()).toEqual(objectives.map(objective => objective.objective_id).sort());
  for (const objective of objectives) {
    expect(generated[objective.objective_id]).toMatchObject({
      pptdf: objective.pptdf,
      odp_required: objective.odp_required,
      odp_value: '',
      status: 'planned',
      evidence: [],
    });
  }
  expect(generated['3.1.10[b]']).toMatchObject({
    mechanism: expect.stringContaining('Microsoft Intune'),
    target_assets: ['cui-workstations'],
    exceptions: [expect.objectContaining({ asset_id: 'cad-server', reason: expect.stringContaining('managed_by: manual') })],
  });
  expect(summary.exceptions).toBe(records.flatMap(record => Object.values(record.objectives))
    .reduce((count, objective) => count + objective.exceptions.length, 0));
});

test('CLI init scaffolds Google Workspace as the identity and CUI cloud plane', () => {
  const result = run('init', 'Google Client', '--stack', 'Google Workspace,Intune,EDR,SIEM');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const environment = environmentSchema.parse(readYaml(join(temp, 'google-client', 'environment.yaml')));
  const google = {
    product: 'Google Workspace Enterprise Plus (Assured Controls Plus)',
    scope_category: 'cui', fedramp_level: 'FedRAMP High',
  };
  expect(environment.control_planes).toMatchObject({
    idp: google, csp: google,
    mdm: { product: 'Microsoft Intune', scope_category: 'spa' },
  });
});

test('CLI init scaffolds Okta as a security protection identity plane alongside a CUI cloud', () => {
  const result = run('init', 'Okta Client', '--stack', 'Okta,Google Workspace');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const environment = environmentSchema.parse(readYaml(join(temp, 'okta-client', 'environment.yaml')));
  expect(environment.control_planes).toMatchObject({
    idp: { product: 'Okta Workforce Identity', scope_category: 'spa' },
    csp: { product: 'Google Workspace Enterprise Plus (Assured Controls Plus)', scope_category: 'cui' },
  });
  expect(environment.control_planes.idp.fedramp_level).toBeUndefined();
});

test('CLI init supports an explicit product list and refuses to overwrite an existing workspace', () => {
  const result = run('init', 'Custom Client', '--stack', 'Active Directory,EDR,SIEM');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  const workspace = join(temp, 'custom-client');
  const environmentFile = join(workspace, 'environment.yaml');
  const original = readFileSync(environmentFile, 'utf8');
  const environment = environmentSchema.parse(parse(original));
  expect(environment.customer.preset).toBeUndefined();
  expect(environment.control_planes.idp.product).toBe('Active Directory (On-Prem + GPO)');
  expect(environment.control_planes.mdm.product).toBe('Active Directory (On-Prem + GPO)');
  expect(environment.control_planes.siem.product).toBe('SIEM / SOC');
  expect(run('init', 'Custom Client')).toMatchObject({
    status: 1,
    stdout: '',
    stderr: expect.stringContaining('environment.yaml'),
  });
  expect(readFileSync(environmentFile, 'utf8')).toBe(original);
});

test('CLI init can fill an empty environment placeholder', () => {
  const workspace = join(temp, 'acme');
  const environment = join(workspace, 'environment.yaml');
  mkdirSync(workspace);
  writeFileSync(environment, '');
  expect(run('init', 'Acme', '--dry-run')).toMatchObject({ status: 0, stderr: '' });
  expect(readdirSync(workspace)).toEqual(['environment.yaml']);
  expect(readFileSync(environment, 'utf8')).toBe('');
  expect(run('init', 'Acme')).toMatchObject({ status: 0, stderr: '' });
  expect(environmentSchema.parse(readYaml(environment))).toMatchObject({ customer: { name: 'Acme' }, assets: [] });
  expect(readdirSync(workspace).sort()).toEqual(['AGENTS.md', 'CLAUDE.md', 'controls', 'environment.yaml', 'evidence']);
});

test('CLI init creates a repository in a new workspace with an empty index and safe ignore defaults', () => {
  expect(git(temp, 'init', '--quiet').status).toBe(0);
  const workspace = join(temp, 'acme');
  const result = run('init', 'Acme');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(result.stdout)).toMatchObject({ git: 'initialized' });
  expect(git(workspace, 'rev-parse', '--show-prefix')).toMatchObject({ status: 0, stdout: '\n' });
  expect(git(temp, 'ls-files').stdout).toBe('');
  expect(git(workspace, 'ls-files').stdout).toBe('');
  expect(git(workspace, 'rev-parse', '--verify', 'HEAD').status).not.toBe(0);
  expect(git(workspace, 'remote').stdout).toBe('');
  for (const path of ['evidence/raw.txt', 'evidence/01-AC-Access-Control/raw.txt', 'evidence/custom/nested/raw.txt', 'exports/ssp.md']) {
    expect(git(workspace, 'check-ignore', '--', path)).toMatchObject({ status: 0, stdout: `${path}\n` });
  }
  for (const path of ['AGENTS.md', 'CLAUDE.md', 'environment.yaml', 'controls/01-AC/3.1.1.yaml', 'evidence/01-AC-Access-Control/.gitkeep']) {
    expect(git(workspace, 'check-ignore', '--', path).status).toBe(1);
  }
});

test('CLI init preserves existing AGENTS.md and CLAUDE.md files in an existing directory', () => {
  const bothExist = join(temp, 'both-exist');
  mkdirSync(bothExist);
  writeFileSync(join(bothExist, 'AGENTS.md'), '# Custom Agents\nKeep me.\n');
  writeFileSync(join(bothExist, 'CLAUDE.md'), '# Custom Claude\nKeep me too.\n');

  const previewBoth = run('init', 'Acme', '--dir', bothExist, '--dry-run');
  expect(previewBoth).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(previewBoth.stdout)).toMatchObject({ dry_run: true, agent_files: [] });
  expect(readdirSync(bothExist).sort()).toEqual(['AGENTS.md', 'CLAUDE.md']);

  const appliedBoth = run('init', 'Acme', '--dir', bothExist);
  expect(appliedBoth).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(appliedBoth.stdout)).toMatchObject({ dry_run: false, agent_files: [] });
  expect(readFileSync(join(bothExist, 'AGENTS.md'), 'utf8')).toBe('# Custom Agents\nKeep me.\n');
  expect(readFileSync(join(bothExist, 'CLAUDE.md'), 'utf8')).toBe('# Custom Claude\nKeep me too.\n');

  const onlyAgents = join(temp, 'only-agents');
  mkdirSync(onlyAgents);
  writeFileSync(join(onlyAgents, 'AGENTS.md'), '# Existing Agents\n');

  const previewOne = run('init', 'Acme', '--dir', onlyAgents, '--dry-run');
  expect(previewOne).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(previewOne.stdout)).toMatchObject({ dry_run: true, agent_files: ['CLAUDE.md'] });
  expect(existsSync(join(onlyAgents, 'CLAUDE.md'))).toBe(false);

  const appliedOne = run('init', 'Acme', '--dir', onlyAgents);
  expect(appliedOne).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(appliedOne.stdout)).toMatchObject({ dry_run: false, agent_files: ['CLAUDE.md'] });
  expect(readFileSync(join(onlyAgents, 'AGENTS.md'), 'utf8')).toBe('# Existing Agents\n');
  expect(readFileSync(join(onlyAgents, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n');
});

test('CLI init opts into Git in an existing directory and preserves existing Git files', () => {
  const workspace = join(temp, 'existing');
  mkdirSync(workspace);
  writeFileSync(join(workspace, '.gitignore'), 'local-notes.txt\n');
  const preview = run('init', 'Acme', '--dir', workspace, '--git', '--dry-run');
  expect(preview).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(preview.stdout)).toMatchObject({ git: 'planned' });
  expect(readdirSync(workspace)).toEqual(['.gitignore']);
  const result = run('init', 'Acme', '--dir', workspace, '--git');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(result.stdout)).toMatchObject({ git: 'initialized' });
  expect(readFileSync(join(workspace, '.gitignore'), 'utf8')).toBe('local-notes.txt\n');

  const existingRepo = join(temp, 'existing-repo');
  mkdirSync(existingRepo);
  expect(git(existingRepo, 'init', '--quiet').status).toBe(0);
  expect(git(existingRepo, 'remote', 'add', 'example', 'https://example.invalid/repo').status).toBe(0);
  const config = readFileSync(join(existingRepo, '.git', 'config'), 'utf8');
  const reused = run('init', 'Existing Repo', '--dir', existingRepo);
  expect(reused).toMatchObject({ status: 0, stderr: '' });
  expect(JSON.parse(reused.stdout)).toMatchObject({ git: 'existing' });
  expect(readFileSync(join(existingRepo, '.git', 'config'), 'utf8')).toBe(config);
  expect(git(existingRepo, 'check-ignore', '--', 'exports/ssp.md').status).toBe(0);
});

test('CLI init rolls back the scaffold when Git is unavailable', () => {
  const result = spawnSync(process.execPath, [cli, 'init', 'Acme'], {
    cwd: temp, env: { ...process.env, PATH: temp }, encoding: 'utf8',
  });
  expect(result).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('Git is required') });
  expect(readdirSync(temp)).toEqual([]);
});

test('workspace commands discover the nearest workspace from a subdirectory and honor --dir', () => {
  const outer = join(temp, 'outer');
  const inner = join(outer, 'inner');
  mkdirSync(inner, { recursive: true });
  expect(run('init', 'Outer', '--dir', outer).status).toBe(0);
  expect(run('init', 'Inner', '--dir', inner).status).toBe(0);
  const cwd = join(inner, 'controls', '01-AC');
  for (const args of [
    ['sync', '--dry-run'], ['objectives', 'edit', '3.1.1[a]', '--owner', 'IT', '--dry-run'],
    ['check'], ['render', 'ssp', '--dry-run'],
  ]) {
    const discovered = runIn(cwd, ...args);
    const explicit = runIn(cwd, ...args, '--dir', inner);
    expect(discovered.status).toBe(0);
    expect(discovered.stdout).toBe(explicit.stdout);
  }
  const override = runIn(cwd, 'check', '--dir', outer);
  expect(override.status).toBe(0);
  expect(JSON.parse(override.stdout)).toMatchObject({ workspace: outer });
});

test('CLI init checks for scaffold collisions before writing any file', () => {
  const workspace = join(temp, 'acme');
  const folder = join(workspace, 'controls', '14-SI');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, '3.14.7.yaml'), 'existing control\n');
  expect(run('init', 'Acme')).toMatchObject({
    status: 1,
    stdout: '',
    stderr: expect.stringContaining('3.14.7.yaml'),
  });
  expect(existsSync(join(workspace, 'environment.yaml'))).toBe(false);
  expect(existsSync(join(workspace, 'evidence'))).toBe(false);
  expect(readFileSync(join(folder, '3.14.7.yaml'), 'utf8')).toBe('existing control\n');
});

function graph(): Environment {
  return environmentSchema.parse({
    schema_version: 1,
    customer: { name: 'Acme', boundary: 'CUI enclave' },
    control_planes: {
      idp: { product: 'Microsoft Entra ID', categories: ['idp_directory', 'mfa', 'pam_admin'] },
      mdm: { product: 'Microsoft Intune', categories: ['mdm_endpoint_cfg', 'patch_mgmt'] },
      edr: { product: 'Microsoft Defender for Endpoint', categories: ['edr_av', 'vuln_mgmt'] },
      siem: { product: 'SIEM / SOC', categories: ['siem_logging', 'esp_msp'] },
    },
    assets: [
      ...Array.from({ length: 5 }, (_, index) => ({
        id: `app-${index + 1}`,
        type: 'cui_application',
        auth_via: 'idp',
        logs_to: 'siem',
        ...(index === 0 && { app_rbac: 'local' }),
      })),
      {
        id: 'laptops', type: 'workstations', count: 25,
        auth_via: 'idp', managed_by: 'mdm', protected_by: 'edr', logs_to: 'siem',
      },
      {
        id: 'cad-server', type: 'server',
        auth_via: 'standalone', managed_by: 'manual', protected_by: 'none', logs_to: 'none',
      },
    ],
  });
}

function objective(id: string) {
  return objectives.find(row => row.objective_id === id)!;
}

test('control-plane resolver links five SSO apps and 25 managed laptops to their named planes', () => {
  const environment = graph();
  const links = resolveDependencies(environment);
  const apps = links.filter(({ asset }) => asset.type === 'cui_application');
  expect(apps).toHaveLength(5);
  for (const app of apps) {
    expect(app.links.get('auth_via')).toMatchObject({ kind: 'plane', plane_id: 'idp', plane: { product: 'Microsoft Entra ID' } });
    expect(app.links.get('logs_to')).toMatchObject({ kind: 'plane', plane_id: 'siem' });
  }
  const laptops = links.find(({ asset }) => asset.id === 'laptops')!;
  expect(laptops.asset.count).toBe(25);
  expect(laptops.links.get('managed_by')).toMatchObject({ kind: 'plane', plane_id: 'mdm', plane: { product: 'Microsoft Intune' } });
  expect(laptops.links.get('protected_by')).toMatchObject({ kind: 'plane', plane_id: 'edr' });

  const resolve = createResolver(environment);
  const auth = resolve(objective('3.1.1[d]'));
  expect(auth.mechanism).toContain('Microsoft Entra ID (E/S)');
  expect(auth.target_assets).toEqual(['app-1', 'app-2', 'app-3', 'app-4', 'app-5', 'laptops']);
  expect(auth.exceptions.map(exception => exception.asset_id)).toEqual(['cad-server']);
  for (const id of ['3.1.10[b]', '3.1.10[c]', '3.4.2[b]']) {
    const managed = resolve(objective(id));
    expect(managed.mechanism).toContain('Microsoft Intune (E)');
    expect(managed.target_assets).toContain('laptops');
    expect(managed.exceptions.some(exception => exception.asset_id === 'laptops')).toBe(false);
  }
});

test('control-plane resolver flags standalone, manual, missing EDR and missing log forwarding', () => {
  const resolve = createResolver(graph());
  const cases = [
    ['3.1.1[d]', 'auth_via: standalone'],
    ['3.1.8[b]', 'auth_via: standalone'],
    ['3.5.3[b]', 'auth_via: standalone'],
    ['3.5.10[b]', 'auth_via: standalone'],
    ['3.1.10[b]', 'managed_by: manual'],
    ['3.1.10[c]', 'managed_by: manual'],
    ['3.4.2[b]', 'managed_by: manual'],
    ['3.14.2[b]', 'protected_by: none'],
    ['3.3.1[c]', 'logs_to: none'],
  ];
  for (const [id, reason] of cases) {
    expect(resolve(objective(id)).exceptions, id).toContainEqual({
      asset_id: 'cad-server', key: reason.replace(/\s+/g, ''), reason: expect.stringContaining(reason), status: 'planned', mechanism: '',
    });
  }
  expect(resolve(objective('3.1.10[a]')).exceptions).toEqual([]);
});

test('control-plane resolver keeps local application RBAC visible even with SSO', () => {
  const resolve = createResolver(graph());
  for (const id of ['3.1.2[b]', '3.1.5[b]']) {
    const state = resolve(objective(id));
    expect(state.mechanism).toContain('Microsoft Entra ID');
    expect(state.exceptions).toContainEqual({
      asset_id: 'app-1',
      key: 'app_rbac:local',
      reason: expect.stringContaining('app_rbac: local'),
      mechanism: '',
      status: 'planned',
    });
    expect(state.exceptions.some(exception => exception.asset_id === 'app-2')).toBe(false);
  }
});

test('environment schema and resolver reject dangling dependency references', () => {
  const environment = graph();
  environment.assets[0].auth_via = 'missing-idp';
  expect(environmentSchema.safeParse(environment).success).toBe(false);
  expect(() => resolveDependencies(environment)).toThrow(/app-1.*missing-idp.*auth_via/);
});

test('scope explains all five Level 2 categories and specialized subtypes', () => {
  const result = run('scope', 'guide');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  expect(result.stdout.trim().split('\n')).toHaveLength(1);
  const guide = JSON.parse(result.stdout);
  expect(Object.keys(guide.categories)).toEqual(['cui', 'spa', 'crma', 'specialized', 'out_of_scope']);
  expect(Object.keys(guide.specialized_types)).toEqual(['ot', 'iot', 'gfe', 'ris', 'test_equipment']);
  expect(guide.categories.specialized.assessment).toContain('SSP');
  expect(guide.categories.out_of_scope.in_scope).toBe(false);
  expect(run('scope', 'guide', '--pretty').stdout).toContain('\n  "title"');
});

test('scope limits SPA objectives and audits risk treatment and separation without false exceptions', () => {
  const environment = graph();
  const template = environment.assets.find(asset => asset.id === 'cad-server')!;
  environment.assets.push(
    { ...template, id: 'spa', scope_category: 'spa' },
    { id: 'crma', type: 'server', scope_category: 'crma', risk_policy: 'Office access policy' },
    { id: 'cnc', type: 'server', scope_category: 'specialized', specialized_type: 'ot', risk_policy: ' ' },
    { id: 'guest-wifi', type: 'server', scope_category: 'out_of_scope', separation: '' },
  );
  expect(environmentSchema.safeParse(environment).success).toBe(true);
  expect(environmentSchema.safeParse({
    ...environment, assets: [{ ...template, specialized_type: 'ot' }],
  }).success).toBe(false);
  expect(environmentSchema.safeParse({
    ...environment, assets: [{ ...template, id: 'bad-oos', scope_category: 'out_of_scope' }],
  }).success).toBe(false);
  const resolveObjective = createResolver(environment);
  expect(resolveObjective(objective('3.5.3[b]')).exceptions.map(row => row.asset_id)).toEqual(['cad-server', 'spa']);
  expect(resolveObjective(objective('3.1.10[b]')).exceptions.map(row => row.asset_id)).toEqual(['cad-server']);
  for (const row of objectives) {
    const resolved = resolveObjective(row);
    expect(resolved.exceptions.map(exception => exception.asset_id).filter(id => ['cnc', 'crma', 'guest-wifi'].includes(id))).toEqual([]);
    if (row.objective_id !== '3.12.4[b]') {
      expect(resolved.target_assets.filter(id => ['cnc', 'crma', 'guest-wifi'].includes(id))).toEqual([]);
    }
  }
  expect(resolveObjective(objective('3.12.4[b]')).target_assets).toEqual(expect.arrayContaining(['crma', 'cnc']));

  expect(run('init', 'Acme').status).toBe(0);
  const workspace = join(temp, 'acme');
  writeFileSync(join(workspace, 'environment.yaml'), stringify(environment));
  const result = run('check', '--dir', workspace);
  const { gaps } = JSON.parse(result.stdout);
  expect(gaps.filter(({ code }: { code: string }) => code === 'missing_risk_policy')).toEqual([
    expect.objectContaining({ asset_id: 'cnc' }),
  ]);
  expect(gaps).toContainEqual(expect.objectContaining({ code: 'missing_boundary_separation', asset_id: 'guest-wifi' }));
  expect(gaps).toContainEqual(expect.objectContaining({ code: 'missing_ssp_asset', asset_id: 'crma', objective_id: '3.12.4[b]' }));
  expect(gaps.filter(({ code, asset_id }: { code: string; asset_id: string }) =>
    code.includes('exception') && ['cnc', 'crma', 'guest-wifi'].includes(asset_id))).toEqual([]);
});

test('asset-type filtering keeps printer, firewall, and application exceptions relevant', () => {
  const environment = graph();
  environment.assets.push(
    { id: 'cui-printer', type: 'printer', scope_category: 'cui', auth_via: 'standalone', managed_by: 'manual', logs_to: 'siem' },
    { id: 'mfp-hdd', type: 'printer', scope_category: 'cui', auth_via: 'standalone', managed_by: 'manual', has_internal_storage: true, logs_to: 'siem' },
    { id: 'edge-fw', type: 'firewall', scope_category: 'spa', auth_via: 'idp', managed_by: 'manual', logs_to: 'siem' },
    { id: 'erp-standalone', type: 'cui_application', scope_category: 'cui', auth_via: 'standalone', app_rbac: 'local', logs_to: 'siem' },
  );
  const resolveObjective = createResolver(environment);

  // Desktop / mobile noise is suppressed for printers, firewalls, and CUI apps
  for (const id of ['3.1.10[b]', '3.1.18[b]', '3.4.8[c]', '3.4.9[b]']) {
    const assets = resolveObjective(objective(id)).exceptions.map(row => row.asset_id);
    expect(assets, id).not.toContain('cui-printer');
    expect(assets, id).not.toContain('edge-fw');
    expect(assets, id).not.toContain('erp-standalone');
  }

  // Real appliance, printer, and application controls stay enforced
  expect(resolveObjective(objective('3.4.2[b]')).exceptions.map(row => row.asset_id))
    .toEqual(expect.arrayContaining(['cui-printer', 'edge-fw']));
  expect(resolveObjective(objective('3.5.10[a]')).exceptions.map(row => row.asset_id))
    .toEqual(expect.arrayContaining(['cui-printer', 'erp-standalone']));

  // Only printers with internal storage trigger at-rest encryption exceptions
  expect(resolveObjective(objective('3.13.16[a]')).exceptions.map(row => row.asset_id)).not.toContain('cui-printer');
  expect(resolveObjective(objective('3.13.16[a]')).exceptions.map(row => row.asset_id)).toContain('mfp-hdd');
});

test('CLI stack and init accept the Policy Pack shorthand alias', () => {
  const result = run('init', 'Alias Test', '--stack', 'Entra ID,Policy Pack', '--dry-run');
  expect(result).toMatchObject({ status: 0, stderr: '' });
});

test('local RBAC detection handles all application aliases and printers with local roles', () => {
  const environment = graph();
  environment.assets.push(
    { id: 'erp-alias', type: 'application', scope_category: 'cui', auth_via: 'idp', app_rbac: 'local' },
    { id: 'saas-crm', type: 'saas_app', scope_category: 'cui', auth_via: 'idp', app_rbac: 'local' },
    { id: 'badge-mfp', type: 'printer', scope_category: 'cui', auth_via: 'idp', app_rbac: 'local' },
    { id: 'ad-printer', type: 'printer', scope_category: 'cui', auth_via: 'idp' },
  );
  const resolveObjective = createResolver(environment);

  for (const id of ['3.1.2[b]', '3.1.5[b]']) {
    const assets = resolveObjective(objective(id)).exceptions.map(row => row.asset_id);
    expect(assets, id).toEqual(expect.arrayContaining(['app-1', 'erp-alias', 'saas-crm', 'badge-mfp']));
  }
  expect(resolveObjective(objective('3.1.2[b]')).target_assets).toEqual(expect.arrayContaining(['ad-printer', 'badge-mfp']));
  expect(resolveObjective(objective('3.1.2[b]')).exceptions.map(row => row.asset_id)).not.toContain('ad-printer');
});

test('every dataset role category resolves through dependency or workspace categories', () => {
  const mapped = new Set<string>([
    ...Object.values(categoriesByDependency).flat(),
    ...workspaceCategories,
  ]);
  const datasetCategories = new Set(
    dataset.controls.flatMap(control => control.objectives.flatMap(row => Object.keys(row.roles))),
  );
  const unmapped = [...datasetCategories].filter(category => !mapped.has(category));
  expect(unmapped).toEqual([]);

  const environment = graph();
  environment.control_planes.lms = { scope_category: 'spa', product: 'KnowBe4', categories: ['training'] };
  environment.control_planes.hris = { scope_category: 'spa', product: 'BambooHR', categories: ['hr_personnel'] };
  environment.control_planes.badges = { scope_category: 'spa', product: 'Badge System', categories: ['physical_access'] };
  environment.control_planes.ntp = { scope_category: 'spa', product: 'Domain NTP', categories: ['ntp_time'] };
  const resolveObjective = createResolver(environment);

  const awareness = resolveObjective(objective('3.2.1[c]'));
  expect(awareness.mechanism).toContain('KnowBe4 (E)');
  expect(awareness.mechanism).toContain('BambooHR (S)');
  expect(awareness.supporting_only).toBe(false);

  expect(resolveObjective(objective('3.10.1[a]')).mechanism).toContain('Badge System');
  expect(resolveObjective(objective('3.3.7[a]')).mechanism).toContain('Domain NTP (E)');
});
