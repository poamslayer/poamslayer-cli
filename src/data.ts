import { readFileSync } from 'node:fs';
import { catalogSchema, glossarySchema, profilesSchema } from './domain.js';

export * from './domain.js';

function read(name: string): unknown {
  return JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
}

export const { requirements, objectives } = catalogSchema.parse(read('cmmc-l2'));
export const definitions = glossarySchema.parse(read('definitions'));
export const profiles = profilesSchema.parse(read('stack-profiles'));
