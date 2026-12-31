import { parseCapabilities } from '../src/capabilities.js';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { catalogSchema, glossarySchema, profilesSchema } from '../src/domain.js';

const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const json = (file: string): unknown => JSON.parse(read(file));

function importCatalog(cam: string, guides: string) {
  // The source spreadsheet export still encodes categories as keys of a role map.
  const rows = z.array(z.object({
    objective_id: z.string(), control_id: z.string(), objective_text: z.string(),
    pptdf: z.array(z.string()), roles: z.record(z.string(), z.string()),
  })).parse(json(join(cam, 'cam-320.json')));
  const objectives = rows.map(row => ({
    objective_id: row.objective_id, requirement_id: row.control_id, objective_text: row.objective_text,
    pptdf: row.pptdf, component_categories: Object.keys(row.roles),
  }));
  // The upstream Markdown supplies metadata only. Keep the reviewed guidance by ID.
  const guidance = new Map(catalogSchema.parse(json(file)).requirements.map(r => [r.requirement_id, r.guidance]));
  const requirements = readdirSync(guides).filter(name => /^3-\d+-\d+\.md$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(name => {
      const match = /^---\n([\s\S]*?)\n---\n/.exec(read(join(guides, name)));
      if (!match) throw new Error('Missing frontmatter in ' + name);
      const { id, family, title, description, sprsPoints, poamEligible } = parse(match[1]);
      return { requirement_id: id, family, title, description, sprs_points: sprsPoints, poam_eligible: poamEligible, guidance: guidance.get(id) };
    });
  return catalogSchema.parse({ requirements, objectives });
}

const args = process.argv.slice(2);
if (args.length !== 0 && args.length !== 2) {
  throw new Error('Usage: npm run build:data [-- <cam-directory> <requirements-directory>]');
}
const file = 'data/cmmc-l2.json';
const catalog = args.length ? importCatalog(args[0], args[1]) : catalogSchema.parse(json(file));
const definitions = glossarySchema.parse(json('data/definitions.json'));
const profiles = profilesSchema.parse(json('data/stack-profiles.json'));
const capabilities = parseCapabilities(json('data/capabilities.json'), catalog.objectives);
console.error('Validated %d capability definitions.', capabilities.length);
if (args.length) writeFileSync(file, JSON.stringify(catalog, null, 2) + '\n');
console.error('Validated %d requirements, %d objectives, %d terms and %d product profiles.',
  catalog.requirements.length, catalog.objectives.length, definitions.length, Object.keys(profiles).length);
