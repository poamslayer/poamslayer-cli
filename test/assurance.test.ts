import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('snapshot history survives source changes and cannot be replaced by workspace put', () => {
  const dir = mkdtempSync(join(tmpdir(), 'assurance-'));
  try {
    cpSync('examples/acme-precision', dir, { recursive: true });
    const run = (args: string[], data?: unknown, success = true) => {
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, ...args],
        { input: JSON.stringify(data), encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(success ? 0 : 1);
      return success ? JSON.parse(r.stdout) : r.stderr;
    };
    const initial = run(['workspace', 'get']);
    const request = { request_id: 'register', objective_id: '3.1.1[c]', question: 'Is the register populated?',
      scope: 'Engineering', validator: 'nonempty', inputs: { file: 'device-register' } };
    run(['evidence', 'requirements', 'put'], request);
    const capture = ['artifacts', 'capture', 'device-register'];
    const files = readdirSync(dir);
    const path = join(dir, 'workspace.yaml');
    const before = readFileSync(path);
    run([...capture, '--dry-run']);
    expect(readdirSync(dir)).toEqual(files);
    expect(readFileSync(path)).toEqual(before);
    const first = run(capture);
    const validate = ['validators', 'run', 'register'];
    expect(run(validate)).toMatchObject({ result: 'pass', artifact_ids: [first.artifact_id] });
    writeFileSync(join(dir, 'evidence/devices.csv'), '');
    expect(run(['check'], undefined, false)).toContain('changed');
    expect(run(validate).result).toBe('inconclusive');
    const second = run(capture);
    expect(first.sha256).not.toBe(second.sha256);
    expect(run(validate).result).toBe('fail');
    expect(run(['workspace', 'put'], initial, false)).toContain('history');
    expect(run(['validations', 'list', '--request', 'register'])).toHaveLength(3);
    expect(run(['workspace', 'get']).implementations).toEqual(initial.implementations);
    writeFileSync(join(dir, '.poamslayer-' + first.sha256 + '.artifact'), 'changed');
    expect(run(['check'], undefined, false)).toContain('integrity');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

test('screening validation pins three independent artifacts and preserves mixed results', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screening-'));
  try {
    cpSync('examples/acme-precision', dir, { recursive: true });
    const run = (args: string[], input?: string) => {
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, ...args], { input, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      return JSON.parse(r.stdout);
    };
    const input = readFileSync(join(dir, 'screening/request.yaml'), 'utf8');
    const validate = ['validators', 'run', 'screening'];
    for (const id of ['roster', 'grants', 'screenings']) {
      run(['evidence', 'put'], JSON.stringify({ evidence_id: id, path: 'screening/' + id + '.json', description: id }));
    }
    run(['evidence', 'requirements', 'put'], input);
    expect(run(validate).result).toBe('inconclusive');
    for (const id of ['roster', 'grants', 'screenings']) run(['artifacts', 'capture', id]);
    const result = run(validate);
    expect(result.artifact_ids).toHaveLength(3);
    expect(result.result).toBe('fail');
    expect(result.observations).toEqual([
      { subject: 'A', outcome: 'before' }, { subject: 'B', outcome: 'late' },
      { subject: 'C', outcome: 'missing_screening' }, { subject: 'D', outcome: 'order_unknown' },
      { subject: 'E', outcome: 'missing_grant' },
    ]);
    run(['evidence', 'requirements', 'put'], input + '\nmax_age_days: 30\n');
    expect(run(validate).reasons).toContain('unknown_age:roster');
    expect(run(['validations', 'get', result.run_id])).toEqual(result);
    run(['evidence', 'requirements', 'put'], input);
    writeFileSync(join(dir, 'screening/roster.json'), 'invalid');
    run(['artifacts', 'capture', 'roster']);
    expect(run(validate)).toMatchObject({ result: 'error', reasons: ['invalid_screening_input'] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
