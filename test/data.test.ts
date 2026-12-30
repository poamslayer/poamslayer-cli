import { expect, test } from 'vitest';
import { catalogSchema, componentCategories, objectives, profiles, requirements } from '../src/data.js';

test('the catalog retains 110 requirements across 14 families and 320 objectives', () => {
  expect(requirements).toHaveLength(110);
  expect(new Set(requirements.map(r => r.family)).size).toBe(14);
  expect(objectives).toHaveLength(320);
  expect(requirements.find(r => r.requirement_id === '3.12.4')?.sprs_points).toBeNull();
  expect(requirements.find(r => r.requirement_id === '3.13.11')?.poam_eligible).toMatch(/FIPS/);
});

test('each category is represented in the 1,371 curated links', () => {
  const links = objectives.flatMap(o => o.component_categories);
  expect(links).toHaveLength(1371);
  expect(componentCategories).toHaveLength(28);
  expect(new Set(links)).toEqual(new Set(componentCategories));
  expect(Object.keys(profiles)).toHaveLength(11);
  expect(profiles['Microsoft Defender for Endpoint']).toEqual(['edr_av', 'vuln_mgmt', 'dns_web_filter']);
});

test('catalog rejects duplicate IDs and broken references even when counts are correct', () => {
  const rows = structuredClone(objectives);
  rows[1] = rows[0];
  expect(catalogSchema.safeParse({ requirements, objectives: rows }).success).toBe(false);
  rows[1] = { ...rows[0], objective_id: '3.1.999[b]', requirement_id: '3.1.999' };
  expect(catalogSchema.safeParse({ requirements, objectives: rows }).success).toBe(false);
  expect(catalogSchema.safeParse({ requirements: [...requirements.slice(1), requirements[1]], objectives }).success).toBe(false);
});
