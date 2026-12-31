import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
    expect(run(['assessments', 'report', 'review']).pending_objectives).toBe(319);
    run(['artifacts', 'capture', 'device-register']);
    expect(run(['assessments', 'report', 'review'])).toMatchObject({
      pending_objectives: 320, review: { '3.1.1[c]': 'recheck_evidence' },
    });
    expect(run(['validations', 'list'])).toHaveLength(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);
