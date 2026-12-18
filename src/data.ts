import { z } from 'zod';

const text = z.string().trim().min(1);
const list = z.array(text).min(1);
const objective = z.object({
  cmmc_id: text,
  control_id: text,
  objective_id: z.string().regex(/^3\.\d+\.\d+\[[a-z]\]$/),
  family: text,
  family_name: text,
  control_title: text,
  objective_text: text,
  pptdf: z.array(z.enum(['People', 'Process', 'Technology', 'Data', 'Facility'])).min(1),
  odp_required: z.boolean(),
  odp_parameter: z.string(),
  target_assets: list,
  roles: z.record(text, z.enum(['E', 'S', 'T', 'I'])).refine(r => Object.keys(r).length > 0),
}).refine(o => o.odp_required ? !!o.odp_parameter.trim() : o.odp_parameter === '', 'Invalid ODP parameter');

export const metadata = z.object({
  id: z.string().regex(/^3\.\d+\.\d+$/),
  cmmcId: text,
  title: text,
  family: text,
  familyName: text,
  sprsPoints: z.union([z.literal(1), z.literal(3), z.literal(5)]).nullable(),
  poamEligible: z.union([z.boolean(), text]),
  level1: text.nullable(),
  description: text,
});

const control = metadata.extend({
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

export const profiles = z.record(text, list).refine(p => !!p['Microsoft Defender for Endpoint']);
export const matrix = z.array(objective).length(320);
