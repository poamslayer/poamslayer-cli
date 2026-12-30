import { expect, test } from 'vitest';
import { definitionSchema, definitions, glossarySchema } from '../src/data.js';
import { getDefinition, listDefinitions } from '../src/definitions.js';

test('all entries retain source text and citations', () => {
  expect(definitions).toHaveLength(34);
  for (const entry of definitions) expect(listDefinitions(entry.term)[0].slug).toBe(entry.slug);
  const remote = getDefinition('remote-access');
  expect(Object.keys(remote)).toEqual(['slug', 'term', 'aliases', 'text', 'kind', 'citation', 'references']);
  expect(remote.text).toContain('communicating through an external network');
  expect(remote.citation).toMatchObject({
    publication: 'NIST SP 800-171', revision: 'Rev. 2', section: 'Appendix B, remote access',
  });
  expect(remote.references.some(ref => ref.url.endsWith('/glossary/term/remote_access'))).toBe(true);
  expect(listDefinitions('unmatchedterm')).toEqual([]);
  expect(() => listDefinitions('!')).toThrow(/query/);
  expect(() => getDefinition('missing')).toThrow(/Unknown definition/);
});

test('definitions have unique slugs, valid citations and no workflow prompts', () => {
  const row = definitions[0];
  expect(glossarySchema.safeParse([row, row]).success).toBe(false);
  expect(definitionSchema.safeParse({ ...row, questions: [] }).success).toBe(false);
  expect(definitionSchema.safeParse({ ...row, citation: { ...row.citation, url: 'http://example.org' } }).success).toBe(false);
});

test.each([
  ['console access', 'local-access'],
  ['LAN', 'network-access'],
  ['privileged accounts', 'privileged-account'],
  ['privileged commands', 'privileged-function'],
  ['external systems', 'external-system'],
  ['external networks', 'external-network'],
  ['identity verification', 'authentication'],
  ['RBAC', 'authorization'],
  ['idle lock', 'session-lock'],
  ['logoff', 'session-termination'],
  ['spd', 'security-protection-data'],
  ['CUI', 'cui'],
  ['CMVP', 'fips-validated-cryptography'],
  ['audit log', 'log-collection'],
  ['log monitoring', 'monitoring'],
  ['CRMA', 'contractor-risk-managed-assets'],
  ['OT', 'specialized-assets'],
  ['CUI assets', 'cui-assets'],
])('search ranks %s as %s', (query, slug) => {
  expect(listDefinitions(query)[0].slug).toBe(slug);
});
