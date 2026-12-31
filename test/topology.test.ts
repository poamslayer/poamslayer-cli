import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { workspaceSchema } from '../src/workspace-schema.js';

const sample = 'examples/acme-precision';
const topology = readFileSync(sample + '/topology.yaml', 'utf8');

test('scope is explicit even when a stack inherits a shared service', () => {
  const dir = mkdtempSync(join(tmpdir(), 'poam-topology-'));
  try {
    cpSync(sample, dir, { recursive: true });
    function run(args: string[], input = '', success = true) {
      const result = spawnSync(process.execPath, ['dist/cli.js', '--dir', dir, ...args], { encoding: 'utf8', input });
      expect(result.status, result.stderr).toBe(success ? 0 : 1);
      return success ? JSON.parse(result.stdout) : result.stderr;
    }
    const before = run(['workspace', 'get']);
    expect(run(['stacks', 'list'])).toEqual([]);
    run(['topology', 'put', '--dry-run'], topology);
    expect(run(['workspace', 'get'])).toEqual(before);
    run(['topology', 'put'], topology);
    expect(run(['stacks', 'get', 'people']).owner).toBe('HR lead');
    const result = run(['boundaries', 'explain', 'enclave']);
    expect(result.boundary.stack_ids).toEqual(['engineering']);
    expect(result.boundary.component_ids).toEqual(['laptops', 'entra']);
    expect(result.dependencies[0]).toMatchObject({
      provider_owner: 'HR lead', consumer_owner: 'Engineering IT lead',
      service: { capability_id: 'personnel-screening' },
      agreement: { local_duties: 'Check completion before granting access.' },
    });
    expect(run(['topology', 'put'], topology.replace('service_revision: 1', 'service_revision: 2'), false)).toContain('revision');
    const changed = topology.replace('Complete and record', 'Review and document');
    expect(run(['topology', 'put'], changed, false)).toContain('revision');
    expect(run(['workspace', 'put'], JSON.stringify({ ...before, topology: parse(changed) }), false)).toContain('revision');
    expect(run(['workspace', 'get'])).toEqual({ ...before, topology: parse(topology) });
    const revised = changed.replaceAll('revision: 1', 'revision: 2');
    expect(run(['topology', 'put'], revised)).toEqual(parse(revised));
    expect(run(['topology', 'put'], topology, false)).toContain('revision');
    expect(run(['boundaries', 'get', 'unknown'], '', false)).toContain('No record');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);

const acme = parse(readFileSync(sample + '/workspace.yaml', 'utf8'));

test.each([
  ['unknown component', 'component_ids: []', 'component_ids: [missing]'],
  ['multiple owners', 'component_ids: []', 'component_ids: [entra]'],
  ['wrong version', 'capability_version: 1', 'capability_version: 99'],
  ['unknown capability', 'personnel-screening', 'missing'],
  ['scope conflict', 'component_id: intune', 'component_id: laptops'],
  ['unselected owner', 'stack_ids: [engineering]', 'stack_ids: [people]'],
  ['absent owner acceptance', 'provider: HR lead', 'provider: Other'],
  ['absent local duties', 'Check completion before granting access.', '""'],
  ['unknown provider', 'provider_id: people', 'provider_id: missing'],
])('reject %s', (_, from, to) => {
  const data = parse(topology.replace(from, to));
  expect(workspaceSchema.safeParse({ ...acme, topology: data }).success).toBe(false);
});

test('reject reciprocal inheritance within a boundary even when both services resolve', () => {
  const data = parse(topology);
  data.stacks[1].services = data.stacks[0].services;
  const scope = data.boundaries[0];
  scope.stack_ids.push('people');
  scope.inheritance.push({
    ...scope.inheritance[0], consumer_id: 'people', provider_id: 'engineering',
    acceptance: { provider: 'Engineering IT lead', consumer: 'HR lead' },
  });
  expect(() => workspaceSchema.parse({ ...acme, topology: data })).toThrow('Inheritance cycle');
});
