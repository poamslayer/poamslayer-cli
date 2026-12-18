import { spawnSync } from 'node:child_process';
import { expect, test, vi } from 'vitest';
import { mutate, output } from '../src/output.js';

function run(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
}

test('version and help use stdout', () => {
  expect(run('--version')).toMatchObject({ status: 0, stderr: '', stdout: expect.stringMatching(/^\d+\.\d+\.\d+\n$/) });
  const help = run('--help');
  expect(help).toMatchObject({ status: 0, stderr: '' });
  for (const name of ['search', 'get', 'stack', 'schema', 'init', 'set', 'check', 'render', '--pretty', '--dry-run']) {
    expect(help.stdout).toContain(name);
  }
});

test.each([['unknown', 'unknown command'], ['check', 'not implemented']])('%s fails clearly', (name, reason) => {
  const result = run(name);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(reason);
});

test('JSON is compact by default and optionally indented', () => {
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    output({ ok: true });
    output({ ok: true }, true);
    expect(write.mock.calls).toEqual([['{"ok":true}\n'], ['{\n  "ok": true\n}\n']]);
  } finally {
    write.mockRestore();
  }
});

test('dry run reports on stderr and skips the write', () => {
  const apply = vi.fn(() => 'saved');
  const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    expect(mutate(true, 'preview', apply)).toBe('preview');
    expect(apply).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledWith(expect.stringContaining('Dry run'));
    expect(mutate(false, 'preview', apply)).toBe('saved');
    expect(apply).toHaveBeenCalledOnce();
  } finally {
    write.mockRestore();
  }
});
