import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { calculateSprs } from '../src/check.js';
import { loadDataset } from '../src/data.js';
import { loadWorkspace } from '../src/workspace-read.js';
import type { ControlState } from '../src/workspace-schema.js';

const cli = resolve('dist/cli.js');
let dir: string;
let workspace: string;

function run(args: string[], input?: string) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', input });
}

function result(args: string[], input?: string) {
  const command = run(args, input);
  expect(command).toMatchObject({ status: 0, stderr: '' });
  return JSON.parse(command.stdout);
}

function control(id: string) {
  return join(workspace, 'controls', '01-AC', `${id}.yaml`);
}

function edit(id: string, update: (record: ControlState) => void) {
  const path = control(id);
  const record = parse(readFileSync(path, 'utf8')) as ControlState;
  update(record);
  writeFileSync(path, stringify(record));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'poamslayer-audit-'));
  workspace = join(dir, 'client');
  result(['init', 'Client', '--sample']);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('set previews the patch without writing, supports both ID forms and updates only one objective', () => {
  const file = control('3.1.10');
  const original = readFileSync(file, 'utf8');
  const args = ['--dir', workspace, '--odp', '15 minutes', '--owner', 'IT', '--operator', 'MSP',
    '--mechanism', 'Access Control Policy', '--status', 'implemented', '--responsibility', 'shared',
    '--target-assets', 'enterprise, workstations', '--narrative', 'Lock after inactivity.'];
  const preview = result(['--dry-run', 'objectives', 'edit', 'AC.L2-3.1.10[a]', ...args]);
  expect(preview).toMatchObject({
    dry_run: true, file, objective_id: '3.1.10[a]', before: { odp_value: '', status: 'planned' },
    after: { odp_value: '15 minutes', owner: 'IT', operator: 'MSP', status: 'implemented',
      responsibility: 'shared', target_assets: ['enterprise', 'workstations'],
      mechanism: 'Access Control Policy', narrative: 'Lock after inactivity.' },
  });
  expect(readFileSync(file, 'utf8')).toBe(original);
  expect(result(['objectives', 'edit', '3.1.10[a]', ...args])).toMatchObject({ dry_run: false, file, bytes: expect.any(Number) });
  const state = parse(readFileSync(file, 'utf8')).objectives;
  expect(state['3.1.10[a]']).toEqual(preview.after);
  expect(state['3.1.10[b]']).toEqual(parse(original).objectives['3.1.10[b]']);
});

test('set accepts keyed and flat stdin patches and uses supplied flags for overlapping fields', () => {
  const args = ['objectives', 'edit', '3.1.10[b]', '--stdin', '--dir', workspace];
  const patch = { '3.1.10[b]': { narrative: 'Quotes "and"\nnewlines.', owner: 'Service Desk', exceptions: [] } };
  result([...args, '--owner', 'IT', '--evidence', 'evidence/a.json::Profile', '--evidence', 'evidence/b.txt::Baseline',
    '--exception', 'cad-server::Manual::GPO::implemented', '--exception', 'spare::Standalone::::planned'], JSON.stringify(patch));
  const state = parse(readFileSync(control('3.1.10'), 'utf8')).objectives['3.1.10[b]'];
  expect(state).toMatchObject({
    narrative: patch['3.1.10[b]'].narrative, owner: 'IT',
    evidence: [{ path: 'evidence/a.json', description: 'Profile' }, { path: 'evidence/b.txt', description: 'Baseline' }],
    exceptions: [{ asset_id: 'cad-server', reason: 'Manual', mechanism: 'GPO', status: 'implemented' },
      { asset_id: 'spare', reason: 'Standalone', mechanism: '', status: 'planned' }],
  });
  expect(result([...args, '--dry-run'], '{"mechanism":"Intune","odp_value":""}').after.mechanism).toBe('Intune');
});

test.each([
  ['3.1.10', ['--owner', 'IT'], undefined, /Expected an objective ID/],
  ['IA.L2-3.1.10[a]', ['--owner', 'IT'], undefined, /Unknown control or objective/],
  ['3.1.10[b]', ['--odp', '5 minutes'], undefined, /odp_required is false/],
  ['3.1.10[b]', ['--status', 'done'], undefined, /Allowed choices/],
  ['3.1.10[b]', ['--evidence', 'bad'], undefined, /expects path::description/],
  ['3.1.10[b]', ['--stdin'], '{"owner":42}', /Invalid input/],
  ['3.1.10[b]', ['--stdin'], '{"unknown":true}', /Unrecognized key/],
  ['3.1.10[b]', ['--stdin'], '{"3.1.10[a]":{"owner":"IT"}}', /must patch only/],
])('set rejects invalid input for %s without writing', (id, flags, input, diagnostic) => {
  const before = readFileSync(control('3.1.10'), 'utf8');
  expect(run(['objectives', 'edit', id, '--dir', workspace, ...flags], input)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringMatching(diagnostic) });
  expect(readFileSync(control('3.1.10'), 'utf8')).toBe(before);
});

test('check flags ODP placeholders, missing and undocumented exceptions and builds the discovery agenda', () => {
  edit('3.1.10', ({ objectives }) => {
    objectives['3.1.10[a]'].odp_value = 'Defined period.';
    objectives['3.1.10[b]'].exceptions = [];
    objectives['3.1.10[c]'].exceptions[0].mechanism = 'Workstation GPO';
  });
  edit('3.1.2', ({ objectives }) => { objectives['3.1.2[a]'].odp_value = 'Per Access Control Policy.'; });
  const audit = result(['check', '--dir', workspace, '--group-by', 'stakeholder', '--pretty']);
  expect(audit.completeness).toMatchObject({ control_files: 110, objectives: 320 });
  expect(audit.gaps).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'unresolved_odp', objective_id: '3.1.10[a]' }),
    expect.objectContaining({ code: 'unresolved_odp', objective_id: '3.1.2[a]' }),
    expect.objectContaining({ code: 'missing_exception', objective_id: '3.1.10[b]', asset_id: 'cad-server' }),
    expect.objectContaining({ code: 'undocumented_exception', objective_id: '3.1.2[b]', asset_id: 'erp-app' }),
  ]));
  expect(audit.gaps).not.toContainEqual(expect.objectContaining({ objective_id: '3.1.10[c]', asset_id: 'cad-server' }));
  expect(Object.keys(audit.stakeholder_agenda)).toEqual(['IT', 'HR', 'Physical', 'Management']);
  for (const questions of Object.values(audit.stakeholder_agenda)) expect(questions).not.toHaveLength(0);
  expect(audit.stakeholder_agenda.IT).toContainEqual(expect.objectContaining({ asset_id: 'cad-server' }));
});

test('check warns about missing N/A narratives without interpreting directory or endpoint prose', () => {
  edit('3.1.1', ({ objectives }) => {
    objectives['3.1.1[a]'].narrative = 'The Active Directory user export is the list of users.';
    objectives['3.1.1[b]'].responsibility = 'na';
    objectives['3.1.1[b]'].status = 'na';
  });
  edit('3.1.10', ({ objectives }) => {
    objectives['3.1.10[b]'].mechanism = 'Entra ID';
    objectives['3.1.10[c]'].mechanism = 'Entra ID and endpoint configuration through Intune';
    objectives['3.1.10[a]'].status = 'na';
    objectives['3.1.10[a]'].responsibility = 'na';
  });
  const args = ['check', '--dir', workspace];
  expect(result(args).warnings).toEqual([
    expect.objectContaining({ objective_id: '3.1.1[b]', message: expect.stringContaining('not applicable') }),
    expect.objectContaining({ objective_id: '3.1.10[a]', message: expect.stringContaining('not applicable') }),
  ]);
});

test('check verifies evidence files and rejects missing, directory, traversal and escaping symlink paths', () => {
  writeFileSync(join(workspace, 'evidence', 'proof.txt'), 'proof');
  writeFileSync(join(dir, 'outside.txt'), 'outside');
  symlinkSync(join(dir, 'outside.txt'), join(workspace, 'evidence', 'linked.txt'));
  const broken = ['evidence/missing.txt', 'evidence', '../outside.txt', 'evidence/linked.txt'];
  edit('3.1.10', ({ objectives }) => {
    objectives['3.1.10[a]'].evidence = ['evidence/proof.txt', ...broken].map(path => ({ path, description: 'Proof' }));
  });
  const args = ['check', '--dir', workspace];
  expect(result(args).warnings.filter((row: { code: string }) => row.code === 'broken_evidence')
    .map((row: { path: string }) => row.path)).toEqual(broken);
  const strict = run([...args, '--strict-evidence']);
  expect(strict.status).toBe(1);
  const audit = JSON.parse(strict.stdout);
  expect(audit.errors.map((row: { path: string }) => row.path)).toEqual(broken);
  expect(audit.warnings).not.toContainEqual(expect.objectContaining({ code: 'broken_evidence' }));
});

test('check returns structured hard errors for missing objectives, missing controls and malformed environment data', () => {
  edit('3.1.10', ({ objectives }) => { delete objectives['3.1.10[b]']; });
  rmSync(control('3.1.1'));
  writeFileSync(join(workspace, 'environment.yaml'), 'schema_version: 2');
  const audit = run(['check', '--dir', workspace]);
  expect(audit.status).toBe(1);
  expect(JSON.parse(audit.stdout)).toMatchObject({
    errors: [
      { file: 'environment.yaml', code: 'invalid_workspace' },
      { file: 'controls/01-AC/3.1.1.yaml', code: 'invalid_workspace' },
      { file: 'controls/01-AC/3.1.10.yaml', message: expect.stringContaining('missing: 3.1.10[b]') },
    ],
    sprs: null,
  });
});

test('SPRS deducts each open control once, handles null weights and preserves conditional eligibility', () => {
  const data = loadDataset();
  const { controls } = loadWorkspace(data, workspace);
  const audit = result(['check', '--dir', workspace]);
  const maxDeduction = data.controls.reduce((sum, row) => sum + (row.sprsPoints ?? 0), 0);
  expect(audit.sprs.score).toBe(110 - maxDeduction);
  for (const { control, state } of controls) {
    for (const [index, objective] of Object.values(state.objectives).entries()) {
      objective.status = control.id === '3.1.1' ? 'shared' : control.id === '3.12.4' ? 'planned' : (['implemented', 'na', 'inherited'] as const)[index % 3];
    }
  }
  expect(calculateSprs(controls)).toMatchObject({ score: 105, deductions: 5, poam_eligible: [],
    poam_ineligible: expect.arrayContaining([{ control_id: '3.1.1', cmmc_id: 'AC.L2-3.1.1', title: expect.any(String),
      deduction: 5, eligibility: false, open_objectives: expect.any(Array) }]),
  });
  expect(audit.sprs.poam_ineligible).toContainEqual(expect.objectContaining({ control_id: '3.13.11', eligibility: expect.stringContaining('3 points') }));
  expect(audit.sprs.poam_ineligible).toContainEqual(expect.objectContaining({ control_id: '3.12.4', deduction: 0 }));
  expect(audit.sprs.poam_eligible.length).toBeGreaterThan(0);
});

test('sync previews drift, reconciles stale asset references and preserves authored data', () => {
  const file = control('3.1.10');
  const dirArgs = ['--dir', workspace];
  const set = (id: string, patch: object) => result(['objectives', 'edit', id, '--stdin', ...dirArgs], JSON.stringify(patch));
  const authored = {
    odp_value: '15 minutes', narrative: 'IT approved a 15 minute lock.',
    owner: 'IT', operator: 'Help Desk', status: 'implemented', responsibility: 'shared',
    mechanism: 'Access Control Policy §4.2',
    evidence: [{ path: 'evidence/policy.txt', description: 'Signed policy' }],
  };
  set('3.1.10[a]', authored);
  set('3.1.10[b]', {
    exceptions: [{ asset_id: 'cad-server', reason: 'Documented local management', mechanism: 'Local GPO', status: 'implemented' }],
  });
  const authFile = control('3.1.1');
  const environmentFile = join(workspace, 'environment.yaml');
  const environment = parse(readFileSync(environmentFile, 'utf8'));
  environment.assets = environment.assets.filter(({ id }: { id: string }) => id !== 'cui-workstations');
  environment.assets.push(
    { id: 'new-laptops', type: 'workstations', scope_category: 'cui', auth_via: 'idp', managed_by: 'manual' },
    { id: 'new-managed', type: 'workstations', scope_category: 'cui', managed_by: 'mdm' },
  );
  environment.control_planes.mdm.product = 'Replacement MDM';
  const graph = stringify(environment);
  writeFileSync(environmentFile, graph);

  const audit = run(['check', ...dirArgs]);
  expect(audit.status).toBe(1);
  expect(JSON.parse(audit.stdout).errors).toContainEqual(expect.objectContaining({
    code: 'stale_asset_reference', asset_id: 'cui-workstations', message: expect.stringContaining('poamslayer sync'),
  }));

  const before = [file, authFile].map(path => readFileSync(path, 'utf8'));
  const preview = result(['sync', ...dirArgs, '--dry-run']);
  expect(preview.updated_files).toBeGreaterThan(0);
  expect(preview.added_exceptions).toBeGreaterThan(0);
  expect(preview.updated_targets).toBeGreaterThan(0);
  expect([file, authFile].map(path => readFileSync(path, 'utf8'))).toEqual(before);
  expect(result(['sync', ...dirArgs])).toEqual({ ...preview, dry_run: false });

  const rows = parse(readFileSync(file, 'utf8')).objectives;
  expect(rows['3.1.10[a]']).toMatchObject(authored);
  expect(rows['3.1.10[b]']).toMatchObject({
    mechanism: 'Replacement MDM (E)', target_assets: ['new-managed'],
    exceptions: [
      { asset_id: 'cad-server', mechanism: 'Local GPO', status: 'implemented' },
      { asset_id: 'new-laptops', mechanism: '', status: 'planned' },
    ],
  });
  expect(result(['check', ...dirArgs]).errors).toEqual([]);
  expect(result(['sync', ...dirArgs])).toMatchObject({ updated_files: 0, added_exceptions: 0, removed_stale_exceptions: 0, updated_targets: 0 });
  expect(readFileSync(environmentFile, 'utf8')).toBe(graph);
});

test('check rejects both unknown exception asset IDs and unrecognized target labels', () => {
  const file = control('3.1.10');
  edit('3.1.10', ({ objectives }) => {
    const row = objectives['3.1.10[b]'];
    row.exceptions.push({ asset_id: 'removed-server', reason: 'Legacy', mechanism: 'Local GPO', status: 'implemented' });
    row.target_assets.push('removed-laptops');
  });
  const audit = run(['check', '--dir', workspace]);
  expect(audit.status).toBe(1);
  expect(JSON.parse(audit.stdout).errors.map(({ asset_id }: { asset_id: string }) => asset_id))
    .toEqual(['removed-laptops', 'removed-server']);
  const preview = result(['sync', '--dir', workspace, '--dry-run']);
  expect(preview.removed_stale_exceptions).toBe(1);
  expect(readFileSync(file, 'utf8')).toContain('removed-server');
  result(['sync', '--dir', workspace]);
  expect(result(['check', '--dir', workspace]).errors).toEqual([]);
});

test('batch set previews affected controls and applies grouped patches from either JSON shape', () => {
  const args = ['objectives', 'edit', '--batch', '--stdin', '--dir', workspace];
  const files = [control('3.1.10'), control('3.1.2')];
  const before = files.map(file => readFileSync(file, 'utf8'));
  const updates = [
    { objective_id: '3.1.10[a]', odp_value: '15 minutes', owner: 'Facilities' },
    { objective_id: 'AC.L2-3.1.10[b]', mechanism: 'Lock screen profile' },
    { objective_id: '3.1.2[b]', narrative: 'JobBOSS roles are approved by the application owner.' },
  ];
  expect(result([...args, '--dry-run'], JSON.stringify({ updates }))).toMatchObject({
    dry_run: true, updated_objectives: 3, updated_files: 2,
    files: [
      { file: files[0], objectives: [
        { objective_id: '3.1.10[a]', before: { odp_value: '' }, after: { odp_value: '15 minutes', owner: 'Facilities' } },
        { objective_id: '3.1.10[b]', after: { mechanism: 'Lock screen profile' } },
      ] },
      { file: files[1], objectives: [{ objective_id: '3.1.2[b]' }] },
    ],
  });
  expect(files.map(file => readFileSync(file, 'utf8'))).toEqual(before);
  expect(result(args, JSON.stringify(updates))).toEqual({ dry_run: false, updated_objectives: 3, updated_files: 2 });
  const [lock, roles] = files.map(file => parse(readFileSync(file, 'utf8')).objectives);
  expect(lock['3.1.10[a]']).toMatchObject({ odp_value: '15 minutes', owner: 'Facilities' });
  expect(lock['3.1.10[b]'].mechanism).toBe('Lock screen profile');
  expect(roles['3.1.2[b]'].narrative).toBe(updates[2].narrative);
});

test.each([
  [{ objective_id: '3.99.99[a]', status: 'planned' }, /Unknown control or objective/],
  [{ objective_id: '3.1.2[b]', odp_value: 'inapplicable' }, /odp_required is false/],
  [{ objective_id: '3.1.2[b]', evidence: 'access list' }, /Invalid input/],
])('batch set validates later entries before writing any objective', (invalid, diagnostic) => {
  const files = [control('3.1.10'), control('3.1.2')];
  const before = files.map(file => readFileSync(file, 'utf8'));
  const updates = [{ objective_id: '3.1.10[a]', owner: 'IT' }, invalid];
  expect(run(['objectives', 'edit', '--batch', '--stdin', '--dir', workspace], JSON.stringify({ updates }))).toMatchObject({
    status: 1, stdout: '', stderr: expect.stringMatching(diagnostic),
  });
  expect(files.map(file => readFileSync(file, 'utf8'))).toEqual(before);
});

test('stakeholder agenda combines an objective’s ODP and mechanism asks while preserving both raw gaps', () => {
  edit('3.1.10', ({ objectives }) => {
    objectives['3.1.10[a]'].mechanism = '';
    objectives['3.1.10[a]'].odp_value = '';
  });
  const audit = result(['check', '--dir', workspace, '--group-by', 'stakeholder']);
  expect(audit.gaps.filter(({ objective_id }: { objective_id: string }) => objective_id === '3.1.10[a]')
    .map(({ code }: { code: string }) => code)).toEqual(['unresolved_odp', 'missing_mechanism']);
  const questions = Object.values(audit.stakeholder_agenda).flat()
    .filter(question => (question as { objective_id?: string }).objective_id === '3.1.10[a]');
  expect(questions).toEqual([expect.objectContaining({
    code: 'unresolved_odp_and_missing_mechanism',
    message: expect.stringMatching(/Idle time before session lock.*how is it applied/),
  })]);
});

test('check flags supporting-only technology mechanisms and clears them once enforcement is modeled or authored', () => {
  const initial = result(['check', '--dir', workspace]);
  expect(initial.gaps).toContainEqual(expect.objectContaining({
    code: 'supporting_mechanism_only',
    objective_id: '3.1.2[b]',
    message: expect.stringContaining('Microsoft Entra ID (S)'),
  }));

  // Authoring an explicit enforcement mechanism clears the gap
  result(['objectives', 'edit', '3.1.2[b]', '--dir', workspace, '--mechanism', 'SharePoint RBAC and ERP local roles']);
  const afterEdit = result(['check', '--dir', workspace]);
  expect(afterEdit.gaps).not.toContainEqual(expect.objectContaining({
    code: 'supporting_mechanism_only',
    objective_id: '3.1.2[b]',
  }));

  // Adding a workspace control plane that enforces a previously supporting-only objective also clears it on sync
  expect(initial.gaps).toContainEqual(expect.objectContaining({
    code: 'supporting_mechanism_only',
    objective_id: '3.1.17[b]',
  }));
  const envFile = join(workspace, 'environment.yaml');
  const env = parse(readFileSync(envFile, 'utf8'));
  env.control_planes.wifi = { scope_category: 'spa', product: 'Enterprise Wi-Fi', categories: ['wireless'] };
  writeFileSync(envFile, stringify(env));
  result(['sync', '--dir', workspace]);
  const afterSync = result(['check', '--dir', workspace]);
  expect(afterSync.gaps).not.toContainEqual(expect.objectContaining({
    code: 'supporting_mechanism_only',
    objective_id: '3.1.17[b]',
  }));
});

test('scoped gate requires actual proof and next prioritizes boundary gaps', () => {
  const args = ['check', '--dir', workspace, '--objective', '3.1.2[a]', '--gate'];
  const red = run(args);
  expect(red.status).toBe(1);
  expect(JSON.parse(red.stdout)).toMatchObject({ verdict:'red', sprs:null, units:[
    { objective_id:'3.1.2[a]', artifact:expect.stringMatching(/Written/), blockers:expect.arrayContaining([expect.objectContaining({code:'no_evidence'})]) },
  ] });
  edit('3.1.2', ({ objectives }) => Object.assign(objectives['3.1.2[a]'], {
    status:'implemented', responsibility:'osc', odp_value:'Authorized operations per role matrix',
    mechanism:'Approved role matrix', evidence:[{ path:'evidence/roles.txt', description:'Role matrix' }],
  }));
  expect(run(args).status).toBe(1);
  writeFileSync(join(workspace, 'evidence/roles.txt'), 'Approved role matrix');
  expect(result(args)).toMatchObject({ verdict:'green', units:[{ verdict:'green', blockers:[] }] });
  expect(result(['check','--dir',workspace,'--control','3.1.2']).completeness.objectives).toBe(2);
  expect(result(['check','--dir',workspace,'--family','AC']).completeness.objectives).toBeGreaterThan(2);
  const file = join(workspace, 'environment.yaml');
  const env = parse(readFileSync(file, 'utf8'));
  env.assets.push({ id:'isolated', type:'pc', scope_category:'out_of_scope' });
  writeFileSync(file, stringify(env));
  expect(result(['next','--dir',workspace])).toMatchObject({kind:'scope', command:expect.stringContaining('--scope-only')});
  expect(run(['check','--dir',workspace,'--scope-only','--gate']).status).toBe(1);
}, 20000);
