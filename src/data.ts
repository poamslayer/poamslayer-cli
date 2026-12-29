import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { componentCategorySchema } from './domain.js';

export const text = z.string().trim().min(1).regex(/\S/);
const list = z.array(text).min(1);
export const controlId = z.string().regex(/^3\.\d+\.\d+$/);
export const objectiveId = z.string().regex(/^3\.\d+\.\d+\[[a-z]\]$/);
export const pptdfType = z.enum(['People', 'Process', 'Technology', 'Data', 'Facility']);
export const pptdf = z.array(pptdfType).min(1);
export const roleSchema = z.enum(['E', 'S', 'T', 'I']);

export const objective = z.object({
  level1: text.nullish(),
  cmmc_id: text,
  control_id: text,
  objective_id: objectiveId,
  family: text,
  family_name: text,
  control_title: text,
  objective_text: text,
  pptdf,
  odp_required: z.boolean(),
  odp_parameter: z.string(),
  target_assets: list,
  roles: z.partialRecord(componentCategorySchema, roleSchema).refine(r => Object.keys(r).length > 0).meta({ minProperties: 1 }),
}).refine(o => o.odp_required ? !!o.odp_parameter.trim() : o.odp_parameter === '', 'Invalid ODP parameter').meta({
  if: { properties: { odp_required: { const: true } } },
  then: { properties: { odp_parameter: { type: 'string', pattern: '\\S' } } },
  else: { properties: { odp_parameter: { const: '' } } },
});

export const metadata = z.object({
  id: controlId,
  cmmcId: text,
  title: text,
  family: text,
  familyName: text,
  sprsPoints: z.union([z.literal(1), z.literal(3), z.literal(5)]).nullable(),
  poamEligible: z.union([z.boolean(), text]),
  level1: text.nullable(),
  description: text,
});

export const control = metadata.extend({
  guidance: z.object({
    howToMeetIt: list,
    whatFallsShort: z.array(text),
    edgeCases: z.array(text),
    overEngineering: list,
  }),
  objectives: z.array(objective).min(1),
}).refine(c => c.id.startsWith(c.family + '.') && c.objectives.every(o =>
  o.control_id === c.id && o.objective_id.startsWith(c.id + '[') &&
  o.cmmc_id === c.cmmcId && o.family === c.family &&
  o.family_name === c.familyName && o.control_title === c.title
), 'CAM and guide metadata disagree');

export const dataset = z.object({
  controls: z.array(control).length(110),
}).refine(({ controls }) => {
  const rows = controls.flatMap(c => c.objectives);
  return new Set(controls.map(c => c.id)).size === 110 &&
    new Set(controls.map(c => c.family)).size === 14 &&
    rows.length === 320 && new Set(rows.map(o => o.objective_id)).size === 320;
}, 'Expected 110 distinct controls, 14 domains and 320 distinct objectives');

export const profiles = z.record(text, z.array(componentCategorySchema).min(1)).refine(p => !!p['Microsoft Defender for Endpoint']);
export const matrix = z.array(objective).length(320);

export type Dataset = z.infer<typeof dataset>;
export type Objective = z.infer<typeof objective>;
export type Profiles = z.infer<typeof profiles>;
export type Role = z.infer<typeof roleSchema>;

export function loadDataset(): Dataset {
  return dataset.parse(JSON.parse(readFileSync(new URL('../data/cmmc-l2.json', import.meta.url), 'utf8')));
}

export function loadProfiles(): Profiles {
  return profiles.parse(JSON.parse(readFileSync(new URL('../data/stack-profiles.json', import.meta.url), 'utf8')));
}
