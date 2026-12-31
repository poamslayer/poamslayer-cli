import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { expect, test, vi } from 'vitest';
import { mutate, output } from '../src/output.js';

function run(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
}

test('version and help use stdout', () => {
  expect(run('--version')).toMatchObject({ status: 0, stderr: '', stdout: JSON.parse(readFileSync('package.json', 'utf8')).version + '\n' });
  const help = run('--help');
  expect(help).toMatchObject({ status: 0, stderr: '' });
  for (const name of ['cli', 'objectives', 'stack', 'components', 'schema', 'init', 'check', 'export', '--pretty', '--dry-run']) {
    expect(help.stdout).toContain(name);
  }
});

test('unknown commands fail clearly', () => {
  const result = run('unknown');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('unknown command');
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

test('requirement lists stay compact while lookups include sourced guidance', () => {
  const rows = JSON.parse(run('requirements', 'list').stdout);
  expect(rows).toHaveLength(110);
  const { guidance, objectives, ...summary } = JSON.parse(run('requirements', 'get', 'AC.L2-3.1.19').stdout);
  expect(objectives).toEqual(JSON.parse(run('objectives', 'list', '--requirement', '3.1.19').stdout));
  expect(rows).toContainEqual(summary);
  expect(guidance[0].citation.section).toBe('3.1.19');
});
