import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { loadDataset } from '../src/data.js';
import { getDefinition, listDefinitions, loadDefinitions, withDefinitions } from '../src/definitions.js';
import { get } from '../src/lookup.js';

const data = loadDataset();

test('nobody works remotely does not establish N/A for any remote access objective', () => {
  expect(listDefinitions('nobody works remotely').results[0].slug).toBe('remote-access');
  const controls = data.controls.filter(c => /^3\.1\.1[2-5]$/.test(c.id));
  expect(controls).toHaveLength(4);
  const rows = controls.flatMap(c => c.objectives);
  expect(rows).toHaveLength(12);
  for (const id of [...controls.map(c => c.id), ...rows.map(o => o.objective_id)]) {
    const result = withDefinitions(get(data, id, false));
    expect(result).not.toHaveProperty('status');
    if (!('definitions' in result)) throw new Error('Missing context for ' + id);
    const term = result.definitions.find(item => item.slug === 'remote-access')!;
    expect(term.common_trap).toMatch(/Nobody works remotely.*no VPN.*do not establish N\/A/);
    expect(term.questions).toEqual([
      expect.stringMatching(/cloud.*Internet/), expect.stringMatching(/home.*VPN/), expect.stringMatching(/vendors/),
    ]);
    expect(term).not.toHaveProperty('official_definition');
    expect(JSON.stringify(term).length).toBeLessThan(500);
  }
});

test('source text stays separate from guidance and can be looked up offline', () => {
  const entry = getDefinition('remote-access');
  expect(entry.official_definition).toMatchObject({
    publication: 'NIST SP 800-171', revision: 'Rev. 2', section: '3.1.12, Discussion',
    text: expect.stringContaining('communicating through external networks'),
  });
  expect(entry.references.some(ref => ref.url.endsWith('/glossary/term/remote_access'))).toBe(true);
  expect(entry.in_practice).toContain('Microsoft 365');
  expect(listDefinitions('unmatchedterm').results).toEqual([]);
  expect(() => listDefinitions('!')).toThrow(/query/);
  const error = spawnSync(process.execPath, ['dist/cli.js', 'definitions', 'get', 'missing'], { encoding: 'utf8' });
  expect(error).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('Unknown definition') });
});

test('all slugs and links are unique and resolve to the shipped assessment data', () => {
  const { entries } = loadDefinitions();
  const ids = new Set(data.controls.flatMap(c => c.objectives.map(o => o.objective_id)));
  expect(new Set(entries.map(e => e.slug)).size).toBe(entries.length);
  for (const entry of entries) {
    expect(new Set(entry.objective_ids).size).toBe(entry.objective_ids.length);
    for (const id of entry.objective_ids) expect(ids.has(id), entry.slug + ' ' + id).toBe(true);
    expect(listDefinitions(entry.term).results[0].slug).toBe(entry.slug);
  }
});
