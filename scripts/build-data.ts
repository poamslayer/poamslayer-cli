import { buildScenarios } from './scenarios.js';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { dataset, matrix, metadata, profiles } from '../src/data.js';

const [, , cam = '/home/arnold/working/cmmc-cam',
  guides = '/home/arnold/cmmccomplianceconsultant/src/content/requirements'] = process.argv;
const read = (dir: string, name: string) => readFileSync(join(dir, name), 'utf8').replaceAll('\r\n', '\n');
const rows = matrix.parse(JSON.parse(read(cam, 'cam-320.json')));
const stacks = profiles.parse(JSON.parse(read(cam, 'stack-profiles.json')));
const categories = new Set(rows.flatMap(row => Object.keys(row.roles)));
for (const category of Object.values(stacks).flat()) {
  if (!categories.has(category)) throw new Error(`Unknown stack category: ${category}`);
}

function loadGuide(name: string) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(read(guides, name));
  if (!match) throw new Error(`Missing frontmatter in ${name}`);
  const fields = metadata.parse(parse(match[1]));
  const body = match.input.split(/^## Practitioner Guidance\s*$/m)[1];
  if (!body) throw new Error(`Missing guidance in ${name}`);
  const sections = new Map<string, string[]>();
  for (const block of body.split(/^### /m).slice(1)) {
    const [heading, ...lines] = block.split('\n');
    sections.set(heading.trim(), lines.join('\n').trim().split(/\n{2,}/).filter(Boolean));
  }
  return {
    ...fields,
    guidance: {
      howToMeetIt: sections.get('How to meet it'),
      whatFallsShort: sections.get('What falls short') ?? [],
      edgeCases: sections.get('Edge cases') ?? [],
      overEngineering: sections.get('Over-engineering'),
    },
    objectives: rows.filter(row => row.control_id === fields.id).map(row => fields.level1 ? { ...row, level1: fields.level1 } : row),
  };
}

const controls = readdirSync(guides).filter(f => /^3-\d+-\d+\.md$/.test(f))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(loadGuide);
const bundle = dataset.parse({ controls });
const scenarios = buildScenarios(process.argv[4] ?? join(guides, '..', 'scenarios'), bundle);
mkdirSync('data', { recursive: true });
for (const [file, data] of Object.entries({ 'cmmc-l2': bundle, 'stack-profiles': stacks, scenarios })) {
  writeFileSync(`data/${file}.json`, JSON.stringify(data, null, 2) + '\n');
}
console.error(`Validated ${controls.length} controls, ${rows.length} objectives, 14 domains and ${Object.keys(stacks).length} profiles.`);
