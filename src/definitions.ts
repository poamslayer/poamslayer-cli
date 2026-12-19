import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { objectiveId, text } from './data.js';

const citation = z.strictObject({
  publication: text, revision: text, section: text, url: z.url({ protocol: /^https$/ }),
  reviewed_on: z.iso.date(),
});
export const definition = z.strictObject({
  slug: text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  term: text,
  aliases: z.array(text),
  official_definition: citation.extend({ text, kind: z.enum(['definition', 'excerpt', 'requirement', 'discussion']) }),
  references: z.array(citation),
  brief: text,
  in_practice: text,
  common_trap: text,
  questions: z.array(text).min(1),
  objective_ids: z.array(objectiveId).min(1),
});
export const definitions = z.strictObject({
  version: z.literal(1),
  entries: z.array(definition).min(1),
});
export const context = definition.pick({ slug: true, brief: true, common_trap: true })
  .extend({ questions: definition.shape.questions.optional() });
const listing = definition.pick({ slug: true, term: true, brief: true });
export const listResult = z.object({ version: definitions.shape.version, results: z.array(listing) });

type Entry = z.infer<typeof definition>;

export function loadDefinitions() {
  return definitions.parse(JSON.parse(readFileSync(new URL('../data/definitions.json', import.meta.url), 'utf8')));
}

export function getDefinition(slug: string) {
  const entry = loadDefinitions().entries.find(item => item.slug === slug.trim().toLowerCase());
  if (!entry) throw new Error(`Unknown definition "${slug}". Try poamslayer definitions list.`);
  return entry;
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function rank(entry: Entry, query: string) {
  const names = [entry.term, entry.slug, ...entry.aliases].map(normalize);
  if (names.includes(query)) return 3;
  const title = names.join(' ').split(' ');
  const words = query.split(' ');
  if (words.every(word => title.includes(word))) return 2;
  const body = normalize([entry.brief, entry.in_practice, entry.common_trap,
    ...entry.questions, entry.official_definition.text].join(' ')).split(' ');
  return words.every(word => title.includes(word) || body.includes(word)) ? 1 : 0;
}

export function listDefinitions(query?: string) {
  const { version, entries } = loadDefinitions();
  const phrase = query === undefined ? undefined : normalize(query);
  if (phrase === '') throw new Error('Enter a definition query containing letters or numbers.');
  const results = entries.map(entry => ({ entry, score: phrase ? rank(entry, phrase) : 1 }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.slug.localeCompare(b.entry.slug, 'en'))
    .map(({ entry: { slug, term, brief } }) => ({ slug, term, brief }));
  return { version, results };
}

// Keep full source text out of routine lookups and preserve the original assessment rows.
export function withDefinitions(row: { objective_id: string } | { objectives: { objective_id: string }[] }) {
  const ids = new Set(('objectives' in row ? row.objectives : [row]).map(item => item.objective_id));
  const matches = loadDefinitions().entries.filter(entry => entry.objective_ids.some(id => ids.has(id)))
    .map(({ slug, brief, common_trap, questions }) => ({
      slug, brief, common_trap, ...(slug === 'remote-access' && { questions }),
    }));
  return matches.length ? { ...row, definitions: matches } : row;
}
