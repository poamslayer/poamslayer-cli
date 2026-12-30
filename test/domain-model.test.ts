import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  objectiveSchema, objectives, profilesSchema, requirementSchema, requirements,
} from '../src/data.js';

test('reference records have the exact shared field sets', () => {
  expect(Object.keys(requirements[0])).toEqual(['requirement_id', 'family', 'title', 'description', 'sprs_points', 'poam_eligible', 'guidance']);
  expect(Object.keys(objectives[0])).toEqual(['objective_id', 'requirement_id', 'objective_text', 'pptdf', 'component_categories']);
  expect(z.toJSONSchema(objectiveSchema).properties?.component_categories).toMatchObject({
    minItems: 1, uniqueItems: true,
  });
  expect(requirementSchema.safeParse({ ...requirements[0], guidance: {} }).success).toBe(false);
  expect(requirementSchema.safeParse({ ...requirements[0], family: '3.10' }).success).toBe(false);
});

test.each([
  { roles: {} }, { target_assets: [] }, { odp_required: true }, { status: 'implemented' },
  { pptdf: [] }, { pptdf: ['Process', 'Process'] }, { pptdf: ['Unknown'] },
  { component_categories: [] }, { component_categories: ['unknown'] },
  { component_categories: ['mfa', 'mfa'] }, { requirement_id: '3.1.2' },
])('objective schema rejects invalid or obsolete fields %j', patch => {
  expect(objectiveSchema.safeParse({ ...objectives[0], ...patch }).success).toBe(false);
});

test('profiles and the CAM use the same category vocabulary', () => {
  expect(profilesSchema.safeParse({ Sample: ['idp_directory', 'mfa'] }).success).toBe(true);
  expect(profilesSchema.safeParse({ Sample: ['other'] }).success).toBe(false);
});
