import { definitions, type Definition } from './data.js';
import { normalize } from './lookup.js';

export function getDefinition(slug: string) {
  const entry = definitions.find(item => item.slug === slug.trim().toLowerCase());
  if (!entry) throw new Error('Unknown definition "' + slug + '". Try poamslayer definitions list.');
  return entry;
}

function rank(entry: Definition, query: string) {
  const names = [entry.term, entry.slug, ...entry.aliases].map(normalize);
  if (names.includes(query)) return 3;
  const title = names.join(' ').split(' ');
  const words = query.split(' ');
  if (words.every(word => title.includes(word))) return 2;
  const body = normalize(entry.text).split(' ');
  return words.every(word => title.includes(word) || body.includes(word)) ? 1 : 0;
}

export function listDefinitions(query?: string) {
  const phrase = query === undefined ? undefined : normalize(query);
  if (phrase === '') throw new Error('Enter a definition query containing letters or numbers.');
  return definitions.map(entry => ({ entry, score: phrase ? rank(entry, phrase) : 1 }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.slug.localeCompare(b.entry.slug, 'en'))
    .map(({ entry }) => entry);
}
