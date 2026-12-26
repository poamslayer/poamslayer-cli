import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { parseDocument } from 'yaml';
import type { check } from '../src/check.js';
import type { ObjectiveState } from '../src/workspace-schema.js';

const cli = resolve('dist/cli.js');
const fixture = resolve('examples/acme-precision');
const customer = 'Acme Precision Machining';
const erp = 'JobBOSS2 Cloud ERP';
const approvalPath = 'evidence/01-AC-Access-Control/signed access requests.txt';
const plannedLock = 'Local Windows Group Policy: 15 minutes idle lock and blank lock display';

// Read the named OOXML part directly from the archive produced by docx.
function wordXml(document: Buffer, name: string) {
  for (let offset = 0; document.readUInt32LE(offset) === 0x04034b50;) {
    const method = document.readUInt16LE(offset + 8);
    const size = document.readUInt32LE(offset + 18);
    const filenameStart = offset + 30;
    const filenameEnd = filenameStart + document.readUInt16LE(offset + 26);
    const contentStart = filenameEnd + document.readUInt16LE(offset + 28);
    const end = contentStart + size;
    if (document.toString('utf8', filenameStart, filenameEnd) === name) {
      const content = document.subarray(contentStart, end);
      return (method === 8 ? inflateRawSync(content) : content).toString('utf8');
    }
    offset = end;
  }
  throw new Error(`Missing Word part: ${name}`);
}

// PDFKit writes Helvetica text as hexadecimal strings in compressed TJ operators.
function pdfText(document: Buffer) {
  const streams = document.toString('latin1').matchAll(/\/Filter \/FlateDecode[^>]*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g);
  return Array.from(streams, ([, bytes]) => {
    const operators = inflateSync(Buffer.from(bytes, 'latin1')).toString('latin1');
    return Array.from(operators.matchAll(/\[([^\]]*)\]\s*TJ/g), ([, parts]) =>
      Array.from(parts.matchAll(/<([a-f\d]+)>/gi), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''),
    ).join('\n');
  }).join('\n');
}

test('two Acme discovery meetings turn an audited workspace into customer deliverables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'poamslayer-transcript-'));
  const workspace = join(dir, 'acme');
  function run<T>(args: string[], patch?: Partial<ObjectiveState>): T {
    const result = spawnSync(process.execPath, [cli, ...args, '--dir', workspace], {
      cwd: dir, encoding: 'utf8', input: patch && JSON.stringify(patch), timeout: 10_000,
    });
    expect(result, args.join(' ')).toMatchObject({ status: 0, stderr: '' });
    return JSON.parse(result.stdout);
  }
  function set(id: string, patch: Partial<ObjectiveState>, dryRun = false) {
    return run<{ after: ObjectiveState; dry_run: boolean }>(
      ['objectives', 'edit', id, '--stdin', ...(dryRun ? ['--dry-run'] : [])], patch,
    );
  }
  const audit = (...flags: string[]) => run<ReturnType<typeof check>>(['check', ...flags]);

  try {
    const meeting1 = readFileSync(join(fixture, 'meeting-1.md'), 'utf8');
    const meeting2 = readFileSync(join(fixture, 'meeting-2.md'), 'utf8');
    const init = ['init', customer, '--stack', 'm365-gcch', '--sample'];
    expect(run([...init, '--dry-run'])).toMatchObject({ dry_run: true, objectives: 320, evidence_folders: 14 });
    expect(existsSync(workspace)).toBe(false);
    const { evidence_directories: evidenceDirs } = run<{ evidence_directories: string[] }>(init);
    expect(evidenceDirs).toHaveLength(14);
    copyFileSync(join(fixture, 'environment.yaml'), join(workspace, 'environment.yaml'));
    run(['sync']);

    expect(meeting1).toContain('Fifteen minutes of inactivity');
    const policy = { odp_value: '15 minutes', mechanism: 'Access Control Policy §4.2', owner: 'IT Manager' };
    const lockControl = join(workspace, 'controls/01-AC/3.1.10.yaml');
    const before = readFileSync(lockControl, 'utf8');
    expect(set('3.1.10[a]', policy, true)).toMatchObject({ dry_run: true, after: policy });
    expect(readFileSync(lockControl, 'utf8')).toBe(before);
    set('3.1.10[a]', policy);
    expect(meeting1).toContain('Entra user export');
    const directoryPath = 'evidence/01-AC-Access-Control/entra-users.csv';
    writeFileSync(join(workspace, directoryPath), 'account,enabled\nengineer01,true\n');
    const directoryExport = { path: directoryPath, description: 'March 4 Entra ID user export' };
    set('3.1.1[a]', { mechanism: 'Entra ID user export', evidence: [directoryExport] });

    const first = audit('--group-by', 'stakeholder');
    expect(first.errors).toEqual([]);
    expect(first.sprs).toMatchObject({ score: -203, deductions: 313 });
    expect(first.gaps.filter(({ code }) => code === 'unresolved_odp')).toHaveLength(56);
    const agenda = first.stakeholder_agenda!;
    expect(Object.keys(agenda)).toEqual(['IT', 'HR', 'Physical', 'Management']);
    expect(agenda.HR).toContainEqual(expect.objectContaining({ code: 'unresolved_odp', objective_id: '3.9.2[a]' }));
    expect(agenda.Physical).toContainEqual(expect.objectContaining({ code: 'unresolved_odp', objective_id: '3.10.6[a]' }));
    expect(agenda.Management).toContainEqual(expect.objectContaining({ code: 'unresolved_odp', objective_id: '3.1.2[a]' }));
    expect(agenda.IT).toEqual(expect.arrayContaining([
      expect.objectContaining({ asset_id: 'cad-server', message: expect.stringContaining('auth_via: standalone') }),
      expect.objectContaining({ objective_id: '3.1.10[b]', asset_id: 'cad-server', message: expect.stringContaining('managed_by: manual') }),
      expect.objectContaining({ objective_id: '3.1.2[b]', asset_id: 'erp-app', message: expect.stringContaining('app_rbac: local') }),
    ]));
    expect(first.warnings).toEqual([expect.objectContaining({ code: 'c3pao_pitfall', objective_id: '3.1.1[a]' })]);

    // Meeting 2 provides independent approvals and policy exhibits for all 14 families.
    expect(meeting2).toContain('system owner approved the named accounts');
    writeFileSync(join(workspace, approvalPath), 'SYNTHETIC EXHIBIT\nAR-1042 | engineer01 | Approved by system owner\n');
    set('3.1.1[a]', {
      mechanism: 'Signed access requests reconciled with the Entra ID user export',
      evidence: [directoryExport, { path: approvalPath, description: 'Signed access requests approved by the system owner' }],
    });
    expect(audit().warnings).toEqual([]);

    let parameters = 0;
    for (const [, family, title, notes] of meeting2.matchAll(/^## (\d{2}-[A-Z]{2}) \| (.+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)) {
      const folder = evidenceDirs.find(path => path.startsWith(`evidence/${family}-`));
      expect(folder, family).toBeDefined();
      const path = `${folder}/meeting-2 exhibit.txt`;
      writeFileSync(join(workspace, path), `SYNTHETIC EXHIBIT\n${title}\n${notes.trim()}\n`);
      const evidence = [{ path, description: title }];
      for (const [, id, value] of notes.matchAll(/^- `(3\.\d+\.\d+\[[a-z]\])` (.+)$/gm)) {
        parameters++;
        set(id, {
          odp_value: value, mechanism: title, evidence,
          ...(id === '3.1.8[a]' ? { status: 'implemented' } : {}),
        });
      }
      const confirmed = {
        '06-IR': ['3.6.3[a]', 'March tabletop record and documented escalation'],
        '07-MA': ['3.7.2[d]', 'Approved PDM maintenance ticket and named technician'],
        '08-MP': ['3.8.1[d]', 'Locked media cabinet and encrypted backup inventory'],
      }[family];
      if (confirmed) set(confirmed[0], { mechanism: confirmed[1], evidence, status: 'implemented' });
    }
    expect(parameters).toBe(57);

    set('3.1.8[b]', {
      mechanism: 'Entra ID smart lockout, PA-440 VPN, and CAD server local account lockout policy',
      status: 'implemented',
    });
    set('3.1.10[b]', {
      mechanism: 'Intune Device Lock Profile: 15 minutes inactivity',
      narrative: 'Intune locks the 25 Windows 11 laptops after 15 minutes.',
    });
    set('3.1.10[c]', { mechanism: 'Intune Device Lock Profile and Windows lock screen' });
    set('3.1.2[b]', { mechanism: 'JobBOSS2 Cloud ERP local Planner, Operator and Quality grants' });

    // Apply asset-specific follow-up decisions from the annotated transcript.
    const decisions = new Map<string, string>();
    const [, decisionNotes] = meeting2.split('## Asset exception decisions');
    const sections = [
      ['cad-server', decisionNotes.split('CAD server decisions:')[1].split('ERP decisions:')[0]],
      ['erp-app', decisionNotes.split('ERP decisions:')[1]],
    ];
    for (const [assetId, notes] of sections) {
      for (const [, ids, mechanism] of notes.matchAll(/^- `([^`]+)` (.+)$/gm)) {
        for (const id of ids.split(' ')) decisions.set(`${assetId}:${id}`, mechanism);
      }
    }
    const exceptions = new Map<string, ObjectiveState['exceptions']>();
    for (const item of agenda.IT.filter(row => row.code.endsWith('_exception'))) {
      const id = item.objective_id!;
      const assetId = item.asset_id!;
      const reason = item.message.replace(`What separate mechanism covers ${assetId}? `, '').replace(/\.$/, '');
      const key = `${assetId}:${id}`;
      const mechanism = decisions.get(key);
      if (!mechanism) throw new Error(`Meeting 2 needs a separate mechanism for ${key}`);
      const status = id === '3.1.8[b]' ? 'implemented' : 'planned';
      const rows = exceptions.get(id) ?? [];
      rows.push({ asset_id: assetId, reason, mechanism, status });
      exceptions.set(id, rows);
    }
    for (const [id, rows] of exceptions) set(id, { exceptions: rows });

    const second = audit('--strict-evidence');
    expect(second).toMatchObject({ errors: [], warnings: [], completeness: { control_files: 110, objectives: 320 } });
    expect(second.gaps.filter(({ code }) => code === 'unresolved_odp' || code.endsWith('_exception'))).toEqual([]);
    // The two fully implemented controls, 3.1.8 and 3.6.3, restore a point each.
    expect(second.sprs).toMatchObject({ score: -201, deductions: 311 });

    const emptySsp = run<{ path: string }>(['render', 'ssp', '--out', join(dir, 'empty-inventory.md')]);
    expect(readFileSync(emptySsp.path, 'utf8')).not.toContain('Permitted Remote Access Methods');
    const environmentPath = join(workspace, 'environment.yaml');
    const environment = parseDocument(readFileSync(environmentPath, 'utf8'));
    environment.set('remote_access_methods', [{
      id: 'sharepoint',
      name: 'SharePoint Online',
      category: 'cloud_saas',
      audience: 'non_privileged',
      access_point: 'Entra ID',
      encryption: 'TLS 1.2',
      maintenance: false,
    }, {
      id: 'vendor-support',
      name: 'Vendor Support VPN',
      category: 'vendor_support',
      audience: 'privileged_only',
      access_point: 'Support gateway',
      encryption: 'TLS 1.3',
      maintenance: true,
    }]);
    writeFileSync(environmentPath, environment.toString());

    for (const [target, format, expected] of [
      ['ssp', 'md', [customer, erp, 'cad-server', plannedLock]],
      ['ssp', 'html', [customer, erp, 'cad-server', plannedLock]],
      ['ssp', 'docx', [customer, erp, 'cad-server', '15 minutes']],
      ['ssp', 'pdf', [customer, erp, 'cad-server', '15 minutes']],
      ['evidence-matrix', 'html', [customer, 'href="../evidence/01-AC-Access-Control/signed%20access%20requests.txt"']],
      ['evidence-matrix', 'docx', [customer, 'Signed access requests approved by the system owner']],
      ['matrix', 'html', [customer, 'Idle time before session lock: 15 minutes', 'JobBOSS2 Cloud ERP local Planner']],
      ['build-plan', 'md', [customer, 'cad-server', plannedLock, 'JobBOSS2 Cloud ERP local Planner']],
    ] as const) {
      const args = ['render', target, '--format', format];
      const { path } = run<{ path: string }>([...args, '--dry-run']);
      expect(existsSync(path)).toBe(false);
      const output = run<{ bytes: number }>(args);
      const document = readFileSync(path);
      expect(output.bytes).toBe(document.length);
      const content = format === 'docx' ? wordXml(document, 'word/document.xml')
        : format === 'pdf' ? pdfText(document) : document.toString('utf8');
      for (const value of expected) expect(content.includes(value), `${target}.${format}: ${value}`).toBe(true);
      if (target === 'ssp') {
        expect(content).toContain('CMMC Level 2 Asset Categorization Table');
        expect(content).toContain('Scope Category');
        for (const value of ['Permitted Remote Access Methods', 'SharePoint', 'TLS 1.2', 'TLS 1.3', '(3.1.14)', '(3.1.13)', '(3.7.5)']) {
          expect(content, `ssp.${format}`).toContain(value);
        }
        if (format === 'md') {
          expect(content).toContain('| ID | Name | Category | Audience | Access Point (3.1.14) | Encryption (3.1.13) | Nonlocal Maintenance (3.7.5) |');
          expect(content).toContain('| Entra ID | TLS 1.2 | No |');
          expect(content).toContain('| Support gateway | TLS 1.3 | Yes |');
        }
        expect(content).not.toMatch(/\([ESI](?:\/[ESI])*\)|Conformity:/);
      }
      if (target === 'evidence-matrix' && format === 'html') {
        const evidenceLinks = new Set(Array.from(content.matchAll(/href="(\.\.\/evidence\/[^"]+)"/g), ([, href]) => href));
        expect(evidenceLinks.size).toBe(16);
        for (const href of evidenceLinks) expect(existsSync(resolve(dirname(path), decodeURIComponent(href))), href).toBe(true);
      }
      if (target === 'evidence-matrix' && format === 'docx') {
        expect(wordXml(document, 'word/_rels/document.xml.rels')).toContain('../evidence/01-AC-Access-Control/signed%20access%20requests.txt');
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
