import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { objectiveId, text } from './data.js';

export const scenario = z.strictObject({
  slug: text,
  title: text,
  applicability: text,
  source: z.url(),
  objective_ids: z.array(objectiveId).min(1),
  questions: z.array(text).min(1),
  acceptable_proof: z.array(text).min(1),
  common_trap: text,
});
export const snapshot = z.strictObject({ version: z.literal(1), entries: z.array(scenario).length(58) });
export const reference = scenario.pick({ slug: true, title: true });
export const scenarioList = z.object({ version: z.literal(1), results: z.array(reference) });

function entries() {
  return snapshot.parse(JSON.parse(readFileSync(new URL('../data/scenarios.json', import.meta.url), 'utf8')))
    .entries;
}
export function getScenario(slug: string) {
  const result = entries().find((item) => item.slug === slug);
  if (!result) throw new Error(`Unknown scenario "${slug}". Try scenarios list.`);
  return result;
}
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
export function findScenarios(query?: string, ids?: Set<string>) {
  const terms = query === undefined ? [] : words(query);
  if (query !== undefined && !terms.length) throw new Error('Enter a scenario query.');
  const results = entries()
    .flatMap((item) => {
      const { slug, title, objective_ids } = item;
      if (ids && !objective_ids.some(id => ids.has(id))) return [];
      const primary = new Set(words(slug + ' ' + title));
      const body = new Set(words([item.applicability, item.common_trap, ...item.acceptable_proof].join(' ')));
      const direct = query && objective_ids.some((id) => id === query || id.startsWith(query + '['));
      if (!direct && !terms.every((term) => primary.has(term) || body.has(term))) return [];
      return [{ slug, title, score: direct ? 100 : terms.filter((term) => primary.has(term)).length }];
    })
    .sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug))
    .map(({ slug, title }) => ({ slug, title }));
  return { version: 1, results };
}
export function linkedScenarios(row: { objective_id: string } | { objectives: { objective_id: string }[] }) {
  const ids = new Set(('objectives' in row ? row.objectives : [row]).map((item) => item.objective_id));
  return entries()
    .filter((item) => item.objective_ids.some((id) => ids.has(id)))
    .map(({ slug, title }) => ({ slug, title }));
}
