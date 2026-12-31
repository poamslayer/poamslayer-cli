import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { afterEach, beforeEach, expect, test } from 'vitest';

const cli = resolve('dist/cli.js');
let cwd: string;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'poamslayer-e2e-')); });
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function run(args: string[], input = '', success = true, dir = cwd) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', input });
  expect(result.status, result.stderr).toBe(success ? 0 : 1);
  if (!success) {
    expect(result.stdout).toBe('');
    return result.stderr;
  }
  return result.stdout;
}

test('the CLI exposes the CAM without roles, scenarios or assessment tasks', () => {
  expect(JSON.parse(run(['objectives', 'get', '3.1.1[a]']))).toMatchObject({ pptdf: ['Process'] });
  expect(JSON.parse(run(['objectives', 'list', '--requirement', '3.1.1', '--pptdf', 'technology']))).toHaveLength(3);
  expect(JSON.parse(run(['stack', 'inspect', '--preset', 'm365-gcch'])).products).toHaveLength(5);
  expect(JSON.parse(run(['schema'])).schemas).toHaveLength(14);
  expect(run(['cli', 'list'])).not.toMatch(/scenario|contracts|--role|sync|next|--gaps/);
  expect(run(['scenarios', 'list'], '', false)).toContain('unknown command');
}, 15000);

test('preview, discover, update and change an explicit decision without mutating other records', () => {
  const dir = join(cwd, 'project');
  run(['--dry-run', 'init', 'Demo', '--dir', dir]);
  expect(existsSync(dir)).toBe(false);
  run(['init', 'Demo', '--dir', dir]);
  const child = join(dir, 'nested');
  mkdirSync(child);
  run(['components', 'put'], 'component_id: entra\ntype: service\ncategories: [idp_directory]', true, child);
  run(['evidence', 'put', '--dir', dir], 'evidence_id: note\ndescription: Interview notes');
  const set = ['--dir', dir, 'set', '3.1.1[f]'];
  const patch = {
    applicability: 'applicable', status: 'planned', component_ids: ['entra'],
    evidence: [{ status: 'verified', evidence_id: 'note', assessment_method: 'Interview' }],
  };
  expect(JSON.parse(run(set, JSON.stringify(patch)))).toMatchObject(patch);
  expect(JSON.parse(run([...set, '--dry-run'], 'status: implemented')).status).toBe('implemented');
  expect(JSON.parse(run(['get', '3.1.1[f]'], '', true, child))).toMatchObject(patch);
  expect(JSON.parse(run(set, 'status: implemented'))).toMatchObject({ ...patch, status: 'implemented' });
  expect(JSON.parse(run(set, 'applicability: undetermined'))).toEqual({
    objective_id: '3.1.1[f]', applicability: 'undetermined',
  });
  expect(JSON.parse(run(['check'], '', true, child))).toEqual({
    valid: true, components: 1, implementations: 1, evidence: 1, poams: 0,
  });
}, 20000);

test('failed mutations, conflicting writers and legacy data leave original files intact', () => {
  const path = join(cwd, 'workspace.yaml');
  run(['init', 'Demo']);
  const snapshot = readFileSync(path, 'utf8');
  expect(run(['init', 'Other'], '', false)).toContain('already exists');
  expect(run(['workspace', 'put'], snapshot + 'contracts: []\n', false)).toContain('contracts');
  expect(run(['set', '3.1.1[a]'], 'applicability: applicable\nstatus: implemented\ncomponent_ids: [ghost]', false)).toContain('ghost');
  expect(run(['evidence', 'put'], 'evidence_id: note\ndescription: Note\npath: lost.pdf', false)).toContain('lost.pdf');
  expect(existsSync(path + '.tmp')).toBe(false);
  writeFileSync(path + '.tmp', 'staged');
  expect(run(['workspace', 'put'], snapshot, false)).toContain('EEXIST');
  expect(readFileSync(path + '.tmp', 'utf8')).toBe('staged');
  expect(readFileSync(path, 'utf8')).toBe(snapshot);
  const child = join(cwd, 'old');
  mkdirSync(child);
  writeFileSync(join(child, 'environment.yaml'), 'original');
  for (const args of [['init', 'Legacy'], ['check']]) {
    expect(run(args, '', false, child)).toContain('Legacy workspace');
  }
  expect(existsSync(join(child, 'workspace.yaml'))).toBe(false);
  expect(readFileSync(join(child, 'environment.yaml'), 'utf8')).toBe('original');
}, 20000);

test('workspace discovery rejects symlinked files', () => {
  symlinkSync('missing', join(cwd, 'workspace.yaml'));
  expect(run(['workspace', 'get'], '', false)).toContain('regular file');
});

test('sample workspace round-trips and exports preserve separate reviews of a shared file', () => {
  const dir = resolve('examples/acme-precision');
  const exportAs = (format: string) => run(['export', format, '--dir', dir]);
  expect(JSON.parse(run(['--dir', dir, 'check'])).valid).toBe(true);
  const data = JSON.parse(exportAs('json'));
  expect(parse(exportAs('yaml'))).toEqual(data);
  expect(data.evidence).toHaveLength(1);
  const md = exportAs('markdown');
  expect(md).toContain('device-register · verified');
  expect(md).toContain('device-register · partial');
  expect(exportAs('csv').trim().split('\r\n')).toHaveLength(3);
  run(['init', 'Copy']);
  mkdirSync(join(cwd, 'evidence'));
  writeFileSync(join(cwd, 'evidence/devices.csv'), 'sample');
  expect(JSON.parse(run(['workspace', 'put'], JSON.stringify(data)))).toEqual(data);
  expect(JSON.parse(run(['workspace', 'get']))).toEqual(data);
}, 20000);
