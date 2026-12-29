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
    publication: 'NIST SP 800-171', revision: 'Rev. 2', section: 'Appendix B, remote access',
    text: expect.stringContaining('communicating through an external network'),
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

test.each([
  ['console access', 'local-access', '3.5.3[b]'],
  ['LAN', 'network-access', '3.5.3[c]'],
  ['privileged accounts', 'privileged-account', '3.1.5[a]'],
  ['privileged commands', 'privileged-function', '3.1.15[a]'],
  ['external systems', 'external-system', '3.1.20[b]'],
  ['external networks', 'external-network', '3.1.14[b]'],
  ['identity verification', 'authentication', '3.5.2[a]'],
  ['RBAC', 'authorization', '3.1.2[b]'],
  ['idle lock', 'session-lock', '3.1.10[a]'],
  ['logoff', 'session-termination', '3.1.11[a]'],
  ['spd', 'security-protection-data', '3.3.8[a]'],
  ['CUI', 'cui', '3.8.2[a]'],
  ['CMVP', 'fips-validated-cryptography', '3.13.11[a]'],
  ['audit log', 'log-collection', '3.3.1[c]'],
  ['log monitoring', 'monitoring', '3.14.6[a]'],
  ['CRMA', 'contractor-risk-managed-assets', '3.12.4[b]'],
  ['OT', 'specialized-assets', '3.12.4[b]'],
  ['CUI assets', 'cui-assets', '3.12.4[b]'],
])('search ranks %s and links it to the intended assessment objective', (query, slug, id) => {
  expect(listDefinitions(query).results[0].slug).toBe(slug);
  expect(withDefinitions(get(data, id, false))).toMatchObject({
    definitions: expect.arrayContaining([expect.objectContaining({ slug })]),
  });
});

test('curated glossary covers high-frequency terms and preserves requirement references', () => {
  for (const slug of ['remote-access','fips-validated-cryptography','least-privilege','incident','mobile-device',
    'multifactor-authentication','nonlocal-maintenance','portable-storage-device','replay-resistance',
    'sanitization','split-tunneling','system-security-plan']) {
    expect(getDefinition(slug).official_definition.section).toMatch(/^Appendix B,/);
  }
  expect(getDefinition('remote-access').references.some(r => r.section.includes('3.1.12'))).toBe(true);
  for (const query of ['ESP','CSP','SPA','FCI','out of scope','MFA','SSP']) {
    expect(listDefinitions(query).results.length).toBeGreaterThan(0);
  }
});
