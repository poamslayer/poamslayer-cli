import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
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
      { path: 'evidence/01-AC-Access-Control/signed policy.txt', description: 'Signed access policy' },
      { path: 'evidence/01-AC-Access-Control/missing.pdf', description: 'Missing approval exhibit' },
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
