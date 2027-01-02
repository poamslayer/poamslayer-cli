import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { prowler } from '../src/integrations/prowler.js';

// Prowler 5.55.0 OCSF.transform and batch_write_data_to_file with synthetic AWS findings,
// stubbed provider dependencies and py-ocsf-models 0.10.0. No AWS connection.
const bytes = readFileSync('test/fixtures/prowler-aws.json');
const fixture = () => JSON.parse(bytes.toString());
const parse = (rows: unknown) => prowler.parse(Buffer.from(JSON.stringify(rows)));

test('Prowler keeps suppressed failures, manual findings and per-resource identity', () => {
  const report = prowler.parse(bytes);
  expect(report.results.map(r => r.status)).toEqual(['pass','fail','fail','inconclusive']);
  expect(report.results[2]).toMatchObject({ suppressed:true, native_status:'FAIL', locator:'/2' });
  expect(new Set(report.results.map(r => r.subject)).size).toBe(4);
  const rows = fixture();
  rows[2].status_code = 'PASS';
  expect(parse(rows).results[2].status).toBe('inconclusive');
  rows[2].status_code = 'MUTED';
  expect(parse(rows).results[2].status).toBe('inconclusive');
  expect(() => parse([])).toThrow();
  expect(() => parse([...rows, rows[0]])).toThrow('Duplicate');
  expect(() => prowler.parse(Buffer.from(bytes.toString().replace('{','{"time":1,')))).toThrow('unambiguous');
  for (const changes of [
    { status_code:'UNKNOWN' }, { status_id:3 }, { resources:[] }, { time:0 },
    { unmapped:{ ...rows[1].unmapped, scan_id:'01a292e4-d500-74d5-be1d-574775c159d5' } },
    { metadata:{ ...rows[1].metadata, version:'2.0.0' } },
    { cloud:{ ...rows[1].cloud, provider:'azure' } },
    { cloud:{ ...rows[1].cloud, region:'eu-west-2' } },
    { cloud:{ ...rows[1].cloud, account:{ uid:'999999999999' } } },
    { resources:rows[0].resources },
    { resources:[{...rows[1].resources[0],uid:'arn:aws:ec2:eu-west-1:999999999999:instance/i-1'}] },
  ]) expect(() => parse([rows[0],{...rows[1],...changes}])).toThrow();
});

test('AWS review isolates account, region and resource, using finding time across files', () => {
  const root = mkdtempSync(join(tmpdir(),'prowler-'));
  function cli(cmd: string, input?: unknown, ok = true) {
    const p = spawnSync(process.execPath,['dist/cli.js','--dir',root,...cmd.split(' ')],
      { input:JSON.stringify(input), encoding:'utf8' });
    expect(p.status,p.stderr).toBe(ok ? 0 : 1);
    return ok ? JSON.parse(p.stdout) : p.stderr;
  }
  try {
    cli('init Acme');
    const account = '123456789012';
    const other = '999999999999';
    function register(id: string, rows: unknown) {
      writeFileSync(join(root,id+'.json'),JSON.stringify(rows));
      cli('evidence put',{ evidence_id:id, path:id+'.json', description:id });
      return 'integrations import prowler --evidence '+id+' --tenant ';
    }
    const initial = register('initial',fixture());
    expect(cli(initial+other,undefined,false)).toContain('tenant');
    expect(cli(initial+account+' --dry-run').import_id).toBeNull();
    expect(cli('integrations status')).toEqual([]);
    const first = cli(initial+account);
    expect(cli(initial+account)).toEqual({...first,duplicate:true});
    const changed = fixture();
    changed[0].status_code = 'FAIL';
    expect(cli(register('conflict',changed)+account,undefined,false)).toContain('Conflicting bytes');
    const { check_id, subject } = first.results[0];
    writeFileSync(join(root,'exercise.txt'),'Simulated independent test');
    cli('evidence put',{ evidence_id:'exercise', path:'exercise.txt', description:'exercise' });
    const exercise = cli('artifacts capture exercise');
    const objective = '3.1.1[f]';
    const saved = cli('assessments put',{ assessment_id:'pilot', methodology:'cmmc-l2-v1',
      scope:'Synthetic link test only', assessment_type:'l2_self', ssp_status:'unknown',
      decisions:[{ objective_id:objective, proposed:'MET', reviewer:'Test', rationale:'Synthetic dependency only',
        observations:[
          { method:'Examine', reference:'Bucket', note:'One resource', final:true, artifact_ids:[first.import_id],
            result_ref:{ check_id, subject, scope_note:'Policy only' } },
          { method:'Test', reference:'Exercise', note:'Independent test', final:true, artifact_ids:[exercise.artifact_id] },
        ] }] });
    function finding(n: number, offset: number, tenant = account, region = 'eu-west-1', bucket = 0) {
      const row = fixture()[bucket];
      row.cloud.account.uid = row.unmapped.provider_uid = tenant;
      row.cloud.region = row.resources[0].region = region;
      row.unmapped.scan_id = row.unmapped.scan_id.slice(0,-1)+n;
      row.status_code = 'FAIL';
      row.time += offset;
      row.time_dt = row.finding_info.created_time_dt = new Date(row.time*1000).toISOString();
      row.finding_info.created_time = row.time;
      return row;
    }
    cli(register('account',[finding(1,10,other)])+other);
    cli(register('region',[finding(2,10,account,'us-east-1')])+account);
    cli(register('bucket',[finding(3,10,account,'eu-west-1',1)])+account);
    expect(cli('assessments report pilot').review).toEqual({});
    const next = cli(register('mixed',[finding(5,-20,account,'eu-west-1',1),finding(5,10)])+account);
    expect(cli('assessments report pilot').review).toEqual({ [objective]:'conflicting_newer_result' });
    expect(cli('assessments impact pilot')[0].related_results).toMatchObject([
      { import_id:next.import_id, result:{ subject, status:'fail', locator:'/1' } },
    ]);
    expect(cli('assessments get pilot')).toEqual(saved);
    expect(cli('integrations status '+first.import_id).results).toEqual(first.results);
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
},60000);
