import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { adapterFor } from '../src/integrations/catalog.js';

const report = {
  format: 'results-v1', producer: 'example', tenant: 'engineering', source_run_id: 'run-1',
  tool_version: '1.0', observed_at: '2026-12-01T00:00:00Z',
  results: [{ check_id: 'policy', subject: 'tenant', status: 'pass' },
    { check_id: 'access', subject: 'A', status: 'fail' }],
};

test('offline results reject ambiguous, unsupported and incomplete reports', () => {
  const adapter = adapterFor('results-json');
  const read = (s: string) => adapter.parse(Buffer.from(s));
  expect(() => adapterFor('maester')).toThrow('Unknown integration');
  expect(() => read(JSON.stringify(report).replace('{', '{"tenant":"other",'))).toThrow('unambiguous');
  expect(() => adapter.parse(Buffer.alloc(adapter.max_bytes + 1))).toThrow('too large');
  for (const override of [{ format: 'other' }, { tenant: '' }, { results: [] },
    { results: [...report.results, report.results[0]] }, { results: [{ ...report.results[0], status: 'maybe' }] }]) {
    expect(() => read(JSON.stringify({ ...report, ...override }))).toThrow();
  }
});

test('offline import pins one event, keeps history and never decides an objective', () => {
  const root = mkdtempSync(join(tmpdir(), 'integration-'));
  const cli = (args: string[], input?: unknown, ok = true) => {
    const p = spawnSync(process.execPath, ['dist/cli.js', '--dir', root, ...args],
      { input: JSON.stringify(input), encoding: 'utf8' });
    expect(p.status, p.stderr).toBe(ok ? 0 : 1);
    return ok ? JSON.parse(p.stdout) : p.stderr;
  };
  try {
    expect(cli(['integrations','list'])[0].id).toBe('results-json');
    expect(cli(['integrations','get','results-json']).schema.properties.results).toBeDefined();
    cli(['init','Acme']);
    const path = join(root, 'report.json');
    const write = (overrides = {}) => writeFileSync(path, JSON.stringify({ ...report, ...overrides }));
    write();
    cli(['evidence','put'], { evidence_id: 'audit', description: 'test', path: 'report.json' });
    const args = ['integrations','import','results-json','--evidence','audit','--tenant','engineering'];
    const state = () => readdirSync(root).map(file => [file, readFileSync(join(root,file),'utf8')]);
    const before = state();
    expect(cli([...args.slice(0,-1),'wrong'], undefined, false)).toContain('tenant');
    expect(cli([...args,'--dry-run'])).toMatchObject({ dry_run: true, import_id: null, results: report.results });
    expect(state()).toEqual(before);
    const first = cli(args);
    const saved = state();
    expect(cli(args)).toEqual({ ...first, duplicate: true });
    expect(state()).toEqual(saved);
    write({ results: report.results.slice(0,1) });
    expect(cli(args, undefined, false)).toContain('Conflicting bytes');
    write();
    expect(state()).toEqual(saved);
    write({ source_run_id: 'run-2' });
    expect(cli(args).import_id).not.toBe(first.import_id);
    expect(cli(['integrations','status'])).toHaveLength(2);
    expect(cli(['integrations','status',first.import_id])).toMatchObject({ results: report.results });
    const ws = cli(['workspace','get']);
    expect(ws.assurance.runs).toEqual([]);
    expect(ws.assessments).toBeUndefined();
    expect(ws.implementations).toEqual([]);
    ws.assurance.artifacts[0].origin.tenant = 'edited';
    expect(cli(['workspace','put'], ws, false)).toContain('history');
    writeFileSync(join(root,'.authority.json'),'{}');
    expect(cli(args, undefined, false)).toContain('Protected workspace');
    writeFileSync(join(root,'.poamslayer-' + first.sha256 + '.artifact'),'altered');
    expect(cli(['integrations','status',first.import_id], undefined, false)).toContain('integrity');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
