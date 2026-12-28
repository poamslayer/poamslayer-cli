import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { parse, stringify } from 'yaml';
import { afterAll, beforeAll, expect, test } from 'vitest';

const cli = resolve('dist/cli.js');
let dir: string;
let workspace: string;
const customer = 'Orbit Machine Works';
const objectives = 320;

function run(args: string[], input?: string) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', input });
}

function json(args: string[], input?: string) {
  const result = run(args, input);
  expect(result).toMatchObject({ status: 0, stderr: '' });
  return JSON.parse(result.stdout);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'poamslayer-render-'));
  workspace = join(dir, 'orbit');
  json(['init', customer, '--dir', workspace, '--sample']);
  json(['objectives', 'edit', '3.1.10[a]', '--stdin', '--dir', workspace], JSON.stringify({
    odp_value: '15 minutes',
    status: 'implemented',
    mechanism: 'Access Control Policy §4.2',
    owner: 'Orbit IT',
    narrative: 'Orbit authorizes the inactive session timeout.',
    evidence: [
      { path: 'evidence/01-AC-Access-Control/signed policy.txt', description: 'Signed access policy',
        evidence_type: 'policy', collected_at: '2020-01-01' },
      { path: 'evidence/01-AC-Access-Control/missing.pdf', description: 'Missing approval exhibit',
        collected_at: '2020-01-01', cadence: 'annual' },
    ],
  }));
  json(['objectives', 'edit', '3.1.10[b]', '--dir', workspace, '--status', 'implemented', '--owner', 'Orbit IT',
    '--exception', 'cad-server::Separate endpoint baseline::Local Windows Group Policy (S/I)::planned']);
  json(['objectives', 'edit', '3.14.7[b]', '--dir', workspace, '--narrative', 'Final objective marker (E/S)']);
  writeFileSync(join(workspace, 'evidence/01-AC-Access-Control/signed policy.txt'), 'Signed by Orbit.');
});

afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

test.each([
  ['ssp', 'md'],
  ['ssp', 'html'],
  ['ssp', 'docx'],
  ['ssp', 'pdf'],
  ['evidence-matrix', 'html'],
  ['evidence-matrix', 'docx'],
  ['evidence-matrix', 'pdf'],
  ['matrix', 'html'],
  ['build-plan', 'md'],
  ['build-plan', 'html'],
])('%s renders %s with valid content and file metadata', (target, format) => {
  const path = join(workspace, 'exports', `${target}.${format}`);
  const metadata = json(['render', target, '--format', format, '--dir', workspace]);
  const data = readFileSync(path);
  expect(metadata).toMatchObject({
    path, format, target, bytes: data.length, dry_run: false,
    counts: { families: 14, controls: 110, objectives, assets: 5, planned_objectives: 318, evidence: 2, missing_evidence: 1 },
  });
  expect(data.length).toBeGreaterThan(4_000);
  const text = data.toString('utf8');
  if (format === 'docx') {
    expect([...data.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(text).toContain('word/document.xml');
    return;
  }
  if (format === 'pdf') {
    expect(text).toMatch(/^%PDF-/);
    expect(text).toMatch(/%%EOF\s*$/);
    if (target === 'evidence-matrix') expect(text).toContain('signed%20policy.txt');
    return;
  }
  expect(text).toContain(customer);
  if (format === 'html') expect(text).toMatch(/^<!doctype html>/);
  if (target === 'ssp') {
    for (const value of ['Executive Overview', 'System Boundary', 'CMMC Level 2 Asset Categorization Table (32 CFR § 170.19)', 'SPRS Summary',
      'Microsoft Intune', '15 minutes', 'Orbit IT', 'Final objective marker', 'Local Windows Group Policy',
      'AC.L2-3.1.1', 'SI.L2-3.14.7']) expect(text).toContain(value);
    for (const value of ['cnc-machines', 'Operational Technology', 'OT Network Segmentation',
      'guest-wifi', 'Dedicated guest VLAN', 'Implementation Statement: Orbit authorizes',
      'Planned Implementation Statement: Final objective marker',
      'Implementation Status: Open / Pending discovery']) expect(text).toContain(value);
    expect(text).not.toMatch(/\([ESI](?:\/[ESI])*\)|Conformity:/);
    if (format === 'html') expect(text.match(/<h4>3\.\d+\.\d+\[[a-z]\]<\/h4>/g)).toHaveLength(objectives);
  }
  if (target === 'evidence-matrix') {
    expect(text).toContain('href="../evidence/01-AC-Access-Control/signed%20policy.txt"');
    expect(text).toContain('Exists — evidence/01-AC-Access-Control/signed policy.txt');
    expect(text).toContain('Missing — evidence/01-AC-Access-Control/missing.pdf');
    expect(text).not.toContain('href="../evidence/01-AC-Access-Control/missing.pdf"');
    expect(text).toContain('Orbit authorizes the inactive session timeout.');
    expect(text.match(/<td>3\.\d+\.\d+\[[a-z]\]<\/td>/g)).toHaveLength(objectives);
  }
  if (target === 'matrix') {
    expect(text.match(/<tr data-products=/g)).toHaveLength(objectives);
    expect(text).toContain('height: 560px');
    expect(text).toContain('Orbit IT');
    expect(text).toContain('Microsoft Intune');
    expect(text).toMatch(/\((?:E|S|I)(?:\/(?:E|S|I))*\)/);
    expect(text).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
  }
  if (target === 'build-plan') {
    expect(text).toContain('Local Windows Group Policy');
    expect(text).toContain('Separate endpoint baseline');
    expect(text).not.toContain('Orbit authorizes the inactive session timeout.');
    expect(text).not.toContain('15 minutes');
    const headings = ['5-point controls', '3-point controls', 'Other controls with no or conditional POA',
      'Remaining planned work'].map(label => text.indexOf(label));
    expect(headings[0]).toBeGreaterThan(-1);
    for (let index = 1; index < headings.length; index++) expect(headings[index]).toBeGreaterThan(headings[index - 1]);
  }
});

test.each([['ssp', 'md'], ['evidence-matrix', 'html'], ['matrix', 'html'], ['build-plan', 'md']])(
  '%s uses %s by default and dry-run leaves paths untouched',
  (target, format) => {
    const path = join(workspace, 'exports', `${target}.${format}`);
    const before = readdirSync(workspace);
    const existing = existsSync(path) ? readFileSync(path) : undefined;
    const preview = json(['--dry-run', 'render', target, '--dir', workspace]);
    expect(preview).toMatchObject({ path, target, format, dry_run: true, counts: { objectives } });
    expect(preview).not.toHaveProperty('bytes');
    expect(readdirSync(workspace)).toEqual(before);
    expect(existsSync(path) ? readFileSync(path) : undefined).toEqual(existing);

    const custom = join(dir, 'new-folder', 'nested', 'custom');
    expect(json(['render', target, '--dir', workspace, '--out', custom, '--dry-run']).path).toBe(custom);
    expect(existsSync(join(dir, 'new-folder'))).toBe(false);
  },
);

test('render respects a custom relative output location and resolves evidence links from it', () => {
  const path = join(dir, 'delivery', 'matrix.html');
  expect(json(['render', 'evidence-matrix', '--dir', workspace, '--out', 'delivery/matrix.html', '--pretty'])).toMatchObject({ path });
  expect(readFileSync(path, 'utf8')).toContain('href="../orbit/evidence/01-AC-Access-Control/signed%20policy.txt"');
});

test('standalone matrix filters intersect product, family, PPTDF and ODP criteria', () => {
  const path = join(dir, 'filters.html');
  json(['render', 'matrix', '--dir', workspace, '--out', path]);
  const html = readFileSync(path, 'utf8');
  const filters = { addEventListener: (event: string, callback: () => void) => { if (event === 'change') change = callback; } };
  const label = { textContent: '' };
  const matching = { dataset: { products: '["Microsoft Intune"]', pptdf: '["Technology"]', family: 'Access Control', odp: 'recorded' }, hidden: false };
  const other = { dataset: { ...matching.dataset, odp: 'no' }, hidden: false };
  let change: () => void = () => { throw new Error('Missing filter listener'); };
  const fields = { product: 'Microsoft Intune', family: 'Access Control', pptdf: 'Technology', odp: 'required' };
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
    document: {
      querySelector: (selector: string) => selector === '.filters' ? filters : label,
      querySelectorAll: () => [matching, other],
    },
    FormData: class { [Symbol.iterator]() { return Object.entries(fields)[Symbol.iterator](); } },
  });
  change();
  expect(matching.hidden).toBe(false);
  expect(other.hidden).toBe(true);
  expect(label.textContent).toBe('1 of 2 objectives');
  fields.product = 'Microsoft Entra ID';
  change();
  expect(matching.hidden).toBe(true);
  expect(label.textContent).toBe('0 of 2 objectives');
});

test('render rejects unsupported targets, formats and incomplete workspaces before writing', () => {
  const path = join(dir, 'invalid', 'output.html');
  for (const [args, message] of [
    [['unknown', '--dir', workspace], 'Unknown render target'],
    [['matrix', '--format', 'pdf', '--dir', workspace], 'unavailable'],
    [['ssp', '--dir', dir], 'Cannot render workspace'],
  ] as const) {
    const result = run(['render', ...args, '--out', path]);
    expect(result).toMatchObject({ status: 1, stderr: expect.stringContaining(message), stdout: '' });
    expect(existsSync(join(dir, 'invalid'))).toBe(false);
  }
});

function readCsv(path: string, header: string) {
  const text = readFileSync(path, 'utf8');
  expect(text.startsWith(header + '\r\n')).toBe(true);
  const keys = header.split(',');
  const rows: Record<string, string>[] = [];
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/y;
  let fields: string[] = [];
  cell.lastIndex = header.length + 2;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (!match) throw new Error('Invalid CSV field in row ' + (rows.length + 2));
    fields.push(match[1]?.replaceAll('""', '"') ?? match[2]);
    if (match[3] === '\r\n') {
      expect(fields).toHaveLength(keys.length);
      rows.push(Object.fromEntries(keys.map((key, index) => [key, fields[index]])));
      fields = [];
    }
  }
  expect(fields).toEqual([]);
  return rows;
}

function exportCsv(target: string, header: string) {
  const path = join(workspace, 'exports', target + '.csv');
  const result = json(['render', target, '--dir', workspace, '--format', 'csv']);
  expect(result).toMatchObject({ path, target, format: 'csv', dry_run: false, bytes: readFileSync(path).length });
  return readCsv(path, header);
}

test('matrix CSV flattens every objective with workspace values and counts', () => {
  const rows = exportCsv('matrix', 'family,control_id,cmmc_id,objective_id,objective_text,level1,sprs_points,poam_eligible,pptdf,status,responsibility,owner,operator,mechanism,odp_parameter,odp_value,target_assets,evidence_count,exception_count');
  expect(rows).toHaveLength(objectives);
  expect(new Set(rows.map(row => row.objective_id)).size).toBe(objectives);
  expect(rows.find(row => row.objective_id === '3.1.10[a]')).toMatchObject({
    family: 'Access Control (AC)', control_id: '3.1.10', cmmc_id: 'AC.L2-3.1.10', status: 'implemented',
    owner: 'Orbit IT', mechanism: 'Access Control Policy §4.2', odp_value: '15 minutes',
    evidence_count: '2', exception_count: '0',
  });
  expect(rows.find(row => row.objective_id === '3.1.10[b]')?.exception_count).toBe('1');
});

test('evidence CSV keeps file availability, review status and issues aligned', () => {
  const rows = exportCsv('evidence-matrix', 'family,control_id,objective_id,objective_text,status,responsibility,owner,mechanism,odp_parameter,odp_value,evidence_paths,evidence_status,issues');
  expect(rows).toHaveLength(objectives);
  expect(rows.find(row => row.objective_id === '3.1.10[a]')).toMatchObject({
    evidence_paths: 'evidence/01-AC-Access-Control/signed policy.txt\nevidence/01-AC-Access-Control/missing.pdf',
    evidence_status: 'Exists — collected\nMissing — stale', issues: expect.stringContaining('missing.pdf is stale'),
    odp_value: '15 minutes', owner: 'Orbit IT',
  });
  expect(rows.find(row => row.objective_id === '3.1.10[b]')).toMatchObject({
    evidence_status: 'No evidence linked', issues: '',
  });
});

test('build plan CSV orders planned work and includes exceptions on implemented objectives', () => {
  const rows = exportCsv('build-plan', 'priority_tier,family,target,sprs_points,poam_eligible,owner,work_required,target_mechanism,odp_parameter,odp_value');
  expect(rows.filter(row => !row.target.includes(' · '))).toHaveLength(318);
  expect(rows.filter(row => row.target.includes(' · '))).toHaveLength(129);
  expect(rows[0]).toMatchObject({ priority_tier: '5-point controls', sprs_points: '5' });
  expect(rows.at(-1)?.priority_tier).toBe('Remaining planned work');
  expect(rows.some(row => row.target === '3.1.10[a]')).toBe(false);
  expect(rows.find(row => row.target === '3.1.10[b] · cad-server')).toMatchObject({
    work_required: 'Separate endpoint baseline', target_mechanism: 'Local Windows Group Policy (S/I)',
    owner: 'Orbit IT', odp_parameter: '', odp_value: '',
  });
});

test('POA&M CSV supports header-only output, dry-run, custom paths and quoted multiline values', () => {
  const header = 'control_id,root_cause,milestones,owner,resources,conditional_status_date,target_date,closed_at,closure_evidence,status,issues';
  expect(exportCsv('poam', header)).toEqual([]);
  const file = join(workspace, 'environment.yaml');
  const original = readFileSync(file, 'utf8');
  const plan = {
    control_id: '3.1.3', root_cause: 'Missing "review", phase 2\nRésumé', owner: 'Taylor', resources: '8 hours',
    milestones: ['Review rules', 'Approve'], conditional_status_date: '2025-01-01', target_date: '2025-07-01',
    closure_evidence: [],
  };
  try {
    writeFileSync(file, stringify({ ...parse(original), poams: [plan, {
      ...plan, control_id: '3.1.4', target_date: '2025-02-01', closed_at: '2025-01-30', closure_evidence: ['audit.txt'],
    }] }));
    const args = ['render', 'poam', '--dir', workspace, '--format', 'csv', '--out', 'audit/plan.csv'];
    const path = join(dir, 'audit/plan.csv');
    expect(json([...args, '--dry-run'])).toMatchObject({ path, dry_run: true, format: 'csv' });
    expect(existsSync(join(dir, 'audit'))).toBe(false);
    expect(json(args).path).toBe(path);
    const rows = readCsv(path, header);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      ...plan, milestones: 'Review rules\nApprove', closed_at: '', closure_evidence: '', status: 'Open',
      issues: '3.1.3 exceeds the 180-day closeout window.',
    });
    expect(rows[1]).toMatchObject({ status: 'Closed', closed_at: '2025-01-30', closure_evidence: 'audit.txt', issues: '' });
  } finally {
    writeFileSync(file, original);
  }
});

test.each(['ssp', 'flows', 'scorecard', 'readiness'])('%s rejects CSV before writing', target => {
  const path = join(dir, target + '.csv');
  expect(run(['render', target, '--dir', workspace, '--format', 'csv', '--out', path])).toMatchObject({
    status: 1, stdout: '', stderr: expect.stringContaining(`Format "csv" is unavailable for ${target}.`),
  });
  expect(existsSync(path)).toBe(false);
});
