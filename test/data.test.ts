import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { dataset, profiles } from '../src/data.js';

const read = (file: string) => JSON.parse(readFileSync('data/' + file + '.json', 'utf8'));
const { controls } = dataset.parse(read('cmmc-l2'));
const rows = controls.flatMap(c => c.objectives);

test('complete assessment and practitioner guidance', () => {
  expect(controls).toHaveLength(110);
  expect(new Set(controls.map(c => c.family)).size).toBe(14);
  expect(rows).toHaveLength(320);
  expect(controls.filter(c => c.guidance.whatFallsShort.length)).toHaveLength(86);
  expect(controls.filter(c => c.guidance.edgeCases.length)).toHaveLength(89);
  expect(controls.find(c => c.id === '3.12.4')?.sprsPoints).toBeNull();
  expect(controls.find(c => c.id === '3.13.11')?.poamEligible).toMatch(/FIPS/);
});

test('rejects missing metadata and duplicate objectives', () => {
  const copy = structuredClone(controls);
  copy[0].objectives[1] = copy[0].objectives[0];
  expect(dataset.safeParse({ controls: copy }).success).toBe(false);
  expect(dataset.safeParse({ controls: controls.map(c => ({ ...c, level1: undefined })) }).success).toBe(false);
});

test('only parameter definitions are flagged', () => {
  expect(rows.filter(o => o.odp_required)).toHaveLength(57);
  for (const id of ['3.1.1[a]', '3.1.1[b]', '3.1.1[c]', '3.1.8[b]', '3.1.10[b]', '3.5.7[c]']) {
    expect(rows.find(o => o.objective_id === id)).toMatchObject({ odp_required: false, odp_parameter: '' });
  }
  for (const id of ['3.1.2[a]', '3.1.8[a]', '3.1.10[a]', '3.5.7[a]', '3.14.1[c]']) {
    expect(rows.find(o => o.objective_id === id)).toMatchObject({
      odp_required: true, odp_parameter: expect.stringMatching(/\S/),
    });
  }
});

test('stack profiles include Defender for Endpoint', () => {
  const stacks = profiles.parse(read('stack-profiles'));
  expect(Object.keys(stacks)).toHaveLength(10);
  expect(stacks['Microsoft Defender for Endpoint']).toEqual(['edr_av', 'vuln_mgmt', 'dns_web_filter']);
});
