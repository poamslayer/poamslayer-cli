import { expect, test } from 'vitest';
import { objectives, profiles, requirements } from '../src/data.js';
import { get, listObjectives, search } from '../src/lookup.js';
import { stack } from '../src/stack.js';

test('get resolves exact ID and CMMC aliases without leaking fields across record types', () => {
  for (const row of requirements) {
    expect(get(row.requirement_id)).toEqual({
      ...row, objectives: objectives.filter(o => o.requirement_id === row.requirement_id),
    });
  }
  expect(get('ac.l2-3.1.1[A]')).toEqual(objectives[0]);
  expect(get('3.1.1[a]')).toEqual({
    objective_id: '3.1.1[a]', requirement_id: '3.1.1', objective_text: 'authorized users are identified;',
    pptdf: ['Process'], component_categories: ['policy_sop', 'hr_personnel'],
  });
  expect(get('3.1.1[f]')).toMatchObject({
    pptdf: ['Technology'],
    component_categories: ['idp_directory', 'mdm_endpoint_cfg', 'firewall_ngfw', 'vpn_remote', 'wireless', 'network_switch'],
  });
  expect(() => get('IA.L2-3.1.1')).toThrow(/Unknown/);
});

test('search returns direct matches first, including aliases, and searches PPTDF and categories', () => {
  expect(search('AC.L2-3.1.10[b]', 1)).toEqual([get('3.1.10[b]')]);
  expect(search('session lock', 3)).toHaveLength(3);
  const { guidance, ...summary } = requirements.find(r => r.requirement_id === '3.1.10')!;
  expect(search('session lock')[0]).toEqual(summary);
  expect(search('idp_directory Technology', 320)).toEqual(listObjectives({ category: 'idp_directory', pptdf: 'Technology' }));
  expect(search('zxqv')).toEqual([]);
  expect(() => search('!')).toThrow(/query/);
  expect(() => search('idp', 0)).toThrow(/limit/);
});

test('filters intersect and resolve family boundaries exactly', () => {
  expect(listObjectives()).toEqual(objectives);
  expect(listObjectives({ family: 'ac' })).toEqual(objectives.filter(o => o.objective_id.startsWith('3.1.')));
  expect(listObjectives({ family: '3.1', requirement: '3.1.1', category: 'IDP_DIRECTORY', pptdf: 'technology' }))
    .toEqual([get('3.1.1[d]'), get('3.1.1[e]'), get('3.1.1[f]')]);
  expect(listObjectives({ family: 'MP', requirement: '3.1.1' })).toEqual([]);
  expect(() => listObjectives({ category: 'unknown' })).toThrow();
  expect(() => listObjectives({ pptdf: 'unknown' })).toThrow();
  expect(() => listObjectives({ requirement: '3.1.999' })).toThrow();
});

test('stack joins categories without inferring gaps, roles or compliance', () => {
  const report = stack(['Entra, Intune']);
  expect(Object.keys(report)).toEqual(['products', 'objectives']);
  expect(report.objectives.find(o => o.objective_id === '3.1.1[f]')).toEqual({
    ...get('3.1.1[f]'),
    matches: [
      { product: 'Microsoft Entra ID', category: 'idp_directory' },
      { product: 'Microsoft Intune', category: 'mdm_endpoint_cfg' },
    ],
  });
  for (const [name, categories] of Object.entries(profiles)) {
    expect(stack([name]).objectives.map(o => o.objective_id)).toEqual(
      objectives.filter(o => o.component_categories.some(c => categories.includes(c))).map(o => o.objective_id));
  }
});

test('product aliases, presets and duplicate inputs resolve deterministically', () => {
  expect(stack(['GWS'])).toEqual(stack(['Google Workspace']));
  expect(stack(['Azure AD', 'Entra'])).toEqual(stack(['Microsoft Entra ID']));
  expect(stack(['Okta'])).toEqual(stack(['Okta Workforce Identity']));
  expect(stack(['Intune,SIEM'], 'm365-gcch').products).toHaveLength(6);
  expect(() => stack(['unknown'])).toThrow(/Unknown product/);
  expect(() => stack([], 'unknown')).toThrow(/Unknown preset/);
});

test('offline guidance is attributed, searchable by section and separate from direct hits', () => {
  const record = get('AC.L2-3.1.19');
  expect(record).toMatchObject({ guidance: [
    { section: 'discussion', text: expect.stringMatching(/full-device encryption or container-based encryption/),
      citation: { publication: 'NIST SP 800-171', section: '3.1.19' } },
    { section: 'further_discussion', citation: { section: 'AC.L2-3.1.19' } },
    { section: 'example' },
    { section: 'assessment_considerations' },
  ] });
  expect(search('container-based', 1)).toMatchObject([
    { requirement_id: '3.1.19', guidance: [{ section: 'discussion' }] },
  ]);
  expect(search('3.1.19')[0]).not.toHaveProperty('guidance');
  expect(search('3.1.19').filter(hit => !('objective_id' in hit) && hit.requirement_id === '3.1.19')).toHaveLength(1);
});
