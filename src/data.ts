import { parseCapabilities } from './capabilities.js';
import { readFileSync } from 'node:fs';
import { catalogSchema, glossarySchema, profilesSchema } from './domain.js';

export * from './domain.js';

function read(name: string): unknown {
  return JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
}

export const { requirements, objectives } = catalogSchema.parse(read('cmmc-l2'));
export const definitions = glossarySchema.parse(read('definitions'));
export const profiles = profilesSchema.parse(read('stack-profiles'));
export const capabilities = parseCapabilities(read('capabilities'), objectives);

export function suggestionsFor(objectiveId: string) {
  return capabilities.flatMap(({ capability_id, version, name, suggested_mappings }) => {
    const link = suggested_mappings.find(m => m.objective_id === objectiveId);
    return link ? [{ capability_id, version, name, relationship: link.relationship, rationale: link.rationale }] : [];
  });
}
