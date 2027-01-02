import { spawnSync } from 'node:child_process';
import { cpSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('preview, save and explain a partial assessment without changing customer decisions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'readiness-'));
  try {
    cpSync('examples/acme-precision', dir, { recursive: true });
    const draft = readFileSync(join(dir, 'assessment.yaml'), 'utf8');
    function run(args: string[], input?: string, ok = true) {
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, 'assessments', ...args], { input, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(ok ? 0 : 1);
      return ok ? JSON.parse(r.stdout) : r.stderr;
    }
    const path = join(dir, 'workspace.yaml');
    const initial = readFileSync(path);
    const preview = run(['preview'], draft);
    expect(preview).toMatchObject({ readiness_only: true, score: null, pending_objectives: 318 });
    run(['put', '--dry-run'], draft);
    expect(readFileSync(path)).toEqual(initial);
    run(['put'], draft);
    const saved = readFileSync(path);
    expect(run(['report', 'engineering-review'])).toEqual(preview);
    expect(run(['explain', 'engineering-review', 'AC.L2-3.1.1'])).toMatchObject({
      proposed: 'NOT_MET', deduction: 5, poam: 'excluded',
    });
    expect(run(['put'], draft.replace('l2_self', 'l2_c3pao'), false)).toContain('assessment type');
    expect(run(['put'], draft.replace('final: true', 'final: false'), false)).toContain('final');
    expect(readFileSync(path)).toEqual(saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);

test('workspace import checks linked runs and the report flags superseded captures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'readiness-link-'));
  try {
    cpSync('examples/acme-precision', dir, { recursive: true });
    function run(args: string[], input?: unknown, ok = true) {
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, ...args],
        { input: JSON.stringify(input), encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(ok ? 0 : 1);
      return ok ? JSON.parse(r.stdout) : r.stderr;
    }
    const ws = run(['workspace', 'get']);
    const draft = { assessment_id: 'review', assessment_type: 'l2_self', methodology: 'cmmc-l2-v1',
      scope: ws.boundary, ssp_status: 'unknown', decisions: [{
        objective_id: '3.1.1[c]', proposed: 'MET', reviewer: 'Demo', rationale: 'Reviewed register',
        observations: [{ method: 'Examine', final: true, reference: 'Register', note: 'Reviewed', run_id: 'absent' }],
      }] };
    expect(run(['workspace', 'put'], { ...ws, assessments: [draft] }, false)).toContain('Unknown run');
    run(['evidence', 'requirements', 'put'], { request_id: 'file', validator: 'nonempty', scope: ws.boundary,
      question: 'Any bytes?', objective_id: '3.1.1[c]', inputs: { file: 'device-register' } });
    run(['artifacts', 'capture', 'device-register']);
    draft.decisions[0].observations[0].run_id = run(['validators', 'run', 'file']).run_id;
    run(['assessments', 'put'], draft);
    const pending = { pending_objectives: 320, review: { '3.1.1[c]': 'partial_support' } };
    expect(run(['assessments', 'report', 'review'])).toMatchObject(pending);
    expect(run(['assessments', 'preview'], draft)).toMatchObject(pending);
    expect(run(['assessments', 'impact', 'review'])[0].review).toBe('partial_support');
    expect(run(['remediation', 'review', 'review']).review).toEqual(pending.review);
    const manual = { method: 'Examine', final: true, reference: 'Register review', note: 'Compared records' };
    const withManual = (extra: object) => ({ ...draft, decisions: [{ ...draft.decisions[0],
      observations: [...draft.decisions[0].observations, { ...manual, ...extra }] }] });
    expect(run(['assessments', 'preview'], withManual({}))).toMatchObject(pending);
    const artifact = run(['artifacts', 'list'])[0];
    expect(run(['assessments', 'preview'], withManual({ artifact_ids: [artifact.artifact_id] }))
      .pending_objectives).toBe(319);
    run(['artifacts', 'capture', 'device-register']);
    expect(run(['assessments', 'report', 'review'])).toMatchObject({
      pending_objectives: 320, review: { '3.1.1[c]': 'recheck_evidence' },
      review_reasons: { '3.1.1[c]': ['recheck_evidence', 'partial_support'] },
    });
    expect(run(['validations', 'list'])).toHaveLength(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);

test('manual observations track exact snapshots and preserve decision identity on relink', () => {
  const root = mkdtempSync(join(tmpdir(), 'manual-link-'));
  try {
    cpSync('examples/acme-precision', root, { recursive: true });
    function run(command: string, input?: string, ok = true) {
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', root, ...command.split(' ')], { input, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(ok ? 0 : 1);
      return ok ? JSON.parse(r.stdout) : r.stderr;
    }
    const draft = readFileSync(join(root, 'assessment.yaml'), 'utf8');
    const linked = (id: string) => draft.replace('final: true', 'final: true\n        artifact_ids: [' + id + ']');
    expect(run('assessments put', linked('absent'), false)).toContain('Unknown observation artifact');
    const capture = () => run('artifacts capture device-register').artifact_id;
    const id = capture();
    const first = run('assessments put', linked(id)).decisions[0];
    expect(run('assessments impact engineering-review')).toMatchObject([
      { linked: true, review: null, artifacts: [{ artifact_id: id, evidence_id: 'device-register' }] },
      { linked: false, review: null },
    ]);
    const path = join(root, 'evidence/devices.csv');
    const original = readFileSync(path);
    writeFileSync(path, 'changed');
    const report = () => run('assessments report engineering-review');
    expect(report()).toMatchObject({ pending_objectives: 319, review: { '3.1.1[c]': 'recheck_evidence' } });
    writeFileSync(path, original);
    const next = capture();
    expect(report().review['3.1.1[c]']).toBe('recheck_evidence');
    const revised = run('assessments put', linked(next)).decisions[0];
    expect(revised.decision_id).toBe(first.decision_id);
    expect(revised.revision_id).not.toBe(first.revision_id);
    expect(report().review).toEqual({});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
