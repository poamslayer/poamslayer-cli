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
  expect(() => adapterFor('unknown')).toThrow('Unknown integration');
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

// Maester 3.1.0 ConvertTo-MtMaesterResult with synthetic NativeRows and Metadata.RunId.
// Replaced disconnected TenantId and removed unrelated metadata, machine and account fields.
function fixture(name: string) {
  return JSON.parse(readFileSync('test/fixtures/maester-' + name + '.json', 'utf8'));
}

test('Maester keeps row outcomes independent of the report summary and rejects ambiguous runs', () => {
  const adapter = adapterFor('maester');
  const raw = fixture('Passed');
  const parse = (changes = {}) => adapter.parse(Buffer.from(JSON.stringify({ ...raw, ...changes })));
  expect(parse().results.map(r => r.status)).toEqual(['pass','skipped','error','skipped','inconclusive']);
  expect(parse().results[3]).toMatchObject({ native_status: 'NotRun', locator: '/Tests/3' });
  expect(parse(fixture('Failed')).results[0].status).toBe('fail');
  for (const changes of [{ RunMetadata: {} }, { CatalogVersion: '4.0.0' }, { SchemaVersion: '2.2' },
    { TenantId: 'unknown' }, { TenantContext: { TenantId: '22222222-2222-4222-8222-222222222222' } },
    { Selection: { DryRun: true } }, { ExecutedAt: '2026-12-31' }, { PassedCount: 2 }, { Partitions: [] },
    { Tests: raw.Tests.slice(1) }, { Tests: raw.Tests.with(1, { ...raw.Tests[1], Id: raw.Tests[0].Id }) },
    { Tests: raw.Tests.with(0, { ...raw.Tests[0], Result: 'OK' }) }]) expect(() => parse(changes)).toThrow();
  expect(() => adapter.parse(Buffer.from(JSON.stringify(raw).replace('{','{"TenantId":"x",')))).toThrow('unambiguous');
});

test('Maester import verifies tenant, pins sources and leaves assessments alone', () => {
  const root = mkdtempSync(join(tmpdir(), 'maester-'));
  const cli = (args: string[], input?: unknown, ok = true) => {
    const p = spawnSync(process.execPath, ['dist/cli.js', '--dir', root, ...args],
      { input: JSON.stringify(input), encoding: 'utf8' });
    expect(p.status, p.stderr).toBe(ok ? 0 : 1);
    return ok ? JSON.parse(p.stdout) : p.stderr;
  };
  try {
    const raw = fixture('Passed');
    const file = join(root,'audit.json');
    const args = ['integrations','import','maester','--evidence','audit','--tenant',raw.TenantId];
    expect(cli(['integrations','get','maester']).schema.properties.Tests).toBeDefined();
    cli(['init','Acme']);
    writeFileSync(file, JSON.stringify(raw));
    cli(['evidence','put'], { evidence_id:'audit', description:'test', path:'audit.json' });
    expect(cli(args.with(-1,'wrong'), undefined, false)).toContain('tenant');
    expect(cli([...args,'--dry-run']).import_id).toBeNull();
    expect(cli(['integrations','status'])).toEqual([]);
    const first = cli(args);
    expect(first).toMatchObject({ coverage:'unknown', origin:{ source_run_id:'fixture-Passed' }, duplicate:false });
    expect(first.unmapped_checks).toHaveLength(5);
    expect(cli(args)).toEqual({ ...first, duplicate:true });
    writeFileSync(file, JSON.stringify(raw) + ' ');
    expect(cli(args,undefined,false)).toContain('Conflicting bytes');
    writeFileSync(file, JSON.stringify(fixture('Failed')));
    expect(cli(args).results[0].status).toBe('fail');
    expect(cli(['integrations','status',first.import_id]).results[0].status).toBe('pass');
    const ws = cli(['workspace','get']);
    expect(ws.assurance.runs).toEqual([]);
    expect(ws.assessments).toBeUndefined();
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
}, 30000);

test('Acme reviews check-level changes across files without rewriting human decisions', () => {
  const root = mkdtempSync(join(tmpdir(), 'acme-results-'));
  const run = (args: string, input?: unknown, ok = true) => {
    const p = spawnSync(process.execPath, ['dist/cli.js','--dir',root,...args.split(' ')],
      { input: JSON.stringify(input), encoding: 'utf8' });
    expect(p.status, p.stderr).toBe(ok ? 0 : 1);
    return ok ? JSON.parse(p.stdout) : p.stderr;
  };
  try {
    run('init Acme');
    const tenant = fixture('Passed').TenantId;
    const admin = '3.5.3[c]', standard = '3.5.3[d]';
    const register = (id: string) => run('evidence put', { evidence_id:id, description:id, path:id+'.json' });
    const scan = (id: string, day: number, ids: string[], failed = false, org = tenant) => {
      const data = { ...fixture(failed ? 'Failed' : 'Passed'), TenantId:org,
        ExecutedAt:'2026-10-0'+day+'T12:00:00Z', RunMetadata:{ RunId:id },
        Tests:ids.map((Id,i) => ({ Id, Result: failed ? 'Failed' : 'Passed', Index:i+1 })),
        PassedCount:failed ? 0 : ids.length, FailedCount:failed ? ids.length : 0, TotalCount:ids.length,
        InvestigateCount:0, ErrorCount:0, SkippedCount:0, NotRunCount:0 };
      writeFileSync(join(root,id+'.json'),JSON.stringify(data));
      register(id);
      return run('integrations import maester --evidence '+id+' --tenant '+org).import_id;
    };
    const first = scan('initial',2,['MT.1006','MT.1007']);
    const decision = (objective_id: string, check_id: string, artifact = first) => ({
      objective_id, proposed:'MET', reviewer:'Pilot', rationale:'Simulated assessment',
      observations:[{ method:'Examine', reference:check_id, note:'Policy only', final:true,
        artifact_ids:[artifact], result_ref:{ check_id, subject:tenant, scope_note:'User coverage unknown' } }],
    });
    const draft = { assessment_id:'pilot', scope:'Engineering', methodology:'cmmc-l2-v1',
      assessment_type:'l2_self', ssp_status:'unknown', decisions:[decision(admin,'MT.1006'),decision(standard,'MT.1007')] };
    expect(run('assessments put',{...draft, decisions:[decision(admin,'missing')]},false)).toContain('Unknown check');
    expect(run('assessments preview',draft).review[admin]).toBe('partial_support');
    writeFileSync(join(root,'duplicate.json'),readFileSync(join(root,'initial.json')));
    register('duplicate');
    const copy = run('artifacts capture duplicate');
    const copied = { method:'Examine', reference:'copy', note:'Same report', final:true, artifact_ids:[copy.artifact_id] };
    const preview = (observations: unknown[]) => run('assessments preview',{
      ...draft, decisions:[{...draft.decisions[0],observations}],
    }).review_reasons[admin];
    expect(preview([copied])).toContain('result_reference_required');
    expect(preview([...draft.decisions[0].observations,copied])).toContain('partial_support');
    expect(preview([{...copied,artifact_ids:[first]}])).toContain('result_reference_required');
    for (const [i, d] of draft.decisions.entries()) {
      const id = 'exercise'+i;
      writeFileSync(join(root,id+'.json'),JSON.stringify({ simulated_sign_in:id }));
      register(id);
      const capture = run('artifacts capture '+id);
      Object.assign(d,{ observations:[...d.observations, { method:'Test', reference:id,
        note:'Synthetic separate exercise', final:true, artifact_ids:[capture.artifact_id] }] });
    }
    const saved = run('assessments put',draft);
    const review = () => run('assessments report pilot').review;
    scan('older',1,['MT.1006'],true);
    scan('other',3,['MT.1006'],true,'22222222-2222-4222-8222-222222222222');
    expect(review()).toEqual({});
    const conflict = scan('partial',3,['MT.1006'],true);
    const flagged = { [admin]:'conflicting_newer_result' };
    expect(review()).toEqual(flagged);
    expect(run('remediation review pilot').review).toEqual(flagged);
    expect(run('assessments impact pilot')[0]).toMatchObject({
      review:flagged[admin], related_results:[{ import_id:conflict, result:{ status:'fail' } }],
      pinned_result:{ check_id:'MT.1006', locator:'/Tests/0', status:'pass' } });
    const restored = scan('restored',4,['MT.1006']);
    expect(review()).toEqual(flagged);
    expect(run('assessments get pilot')).toEqual(saved);
    draft.decisions[0].observations[0].artifact_ids = [restored];
    const updated = run('assessments put',draft);
    expect(updated.decisions[0].revision_id).not.toBe(saved.decisions[0].revision_id);
    expect(review()).toEqual({});
    scan('repeat',5,['MT.1007']);
    expect(review()).toEqual({ [standard]:'newer_external_result' });
    scan('tie',4,['MT.1006'],true);
    expect(review()[admin]).toBe('ambiguous_result_time');
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
}, 60000);
