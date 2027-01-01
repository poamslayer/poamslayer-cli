import { z } from 'zod';
import { text, uniqueList } from './data.js';
import type { Topology } from './topology.js';

export const populationSchema = z.strictObject({
  boundary_id: text, revision: z.number().int().positive(), population: text,
});

export const coverageSchema = populationSchema.extend({
  artifact_ids: uniqueList(text), reviewer: text, rationale: text,
});

type Population = z.infer<typeof populationSchema>;

export function covers(target: Population | undefined, boundary: Topology['boundaries'][number] | undefined) {
  return !!target && !!boundary && target.boundary_id === boundary.boundary_id &&
    target.revision === boundary.revision && target.population === boundary.population;
}

export function sameCaptures(reviewed: string[], actual: string[]) {
  return reviewed.length === actual.length && actual.every(id => reviewed.includes(id));
}
