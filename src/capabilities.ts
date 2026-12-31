import { z } from 'zod';
import { objectiveId, text, uniqueList, type Objective } from './domain.js';

const elementType = z.enum(['component', 'party', 'role', 'procedure', 'location', 'data']);
export const elementTypeSchema = z.strictObject({ element_type: elementType, description: text });
const descriptions: Record<z.infer<typeof elementType>, string> = {
  component: 'A product, device or service that performs work.',
  party: 'A person, team or organization that participates in the work.',
  role: 'A set of duties that a party can assume.',
  procedure: 'A repeatable sequence of actions.',
  location: 'A physical place where activities occur.',
  data: 'Information used or produced by an activity.',
};
export const elementTypes = elementType.options.map(element_type => ({ element_type, description: descriptions[element_type] }));

export const capabilitySchema = z.strictObject({
  capability_id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  version: z.number().int().positive(),
  family: text,
  name: text,
  outcome: text,
  element_types: uniqueList(elementType),
  suggested_mappings: z.array(z.strictObject({
    objective_id: objectiveId,
    relationship: z.enum(['direct', 'supporting']),
    rationale: text,
  })).refine(rows => new Set(rows.map(r => r.objective_id)).size === rows.length, 'Duplicate objective mapping'),
});

export function parseCapabilities(input: unknown, objectives: readonly Objective[]) {
  const known = new Set(objectives.map(o => o.objective_id));
  const rows = z.array(capabilitySchema).min(1).parse(input);
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.capability_id)) throw new Error('Duplicate capability: ' + row.capability_id);
    seen.add(row.capability_id);
    for (const link of row.suggested_mappings) {
      if (!known.has(link.objective_id)) throw new Error('Unknown mapped objective: ' + link.objective_id);
    }
  }
  return rows;
}
