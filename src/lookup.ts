import { type Requirement, type Objective, componentCategorySchema, objectives, pptdfType, requirements } from './data.js';

// Numeric family IDs are stored on requirements. Short codes are lookup aliases only.
const familyCodes = ['AC', 'AT', 'AU', 'CM', 'IA', 'IR', 'MA', 'MP', 'PS', 'PE', 'RA', 'CA', 'SC', 'SI'];

function familyId(value: string) {
  const key = value.trim().toUpperCase();
  const id = familyCodes.includes(key) ? '3.' + (familyCodes.indexOf(key) + 1) : key;
  if (!requirements.some(r => r.family === id)) throw new Error('Unknown requirement family: ' + value);
  return id;
}

function canonicalId(value: string) {
  const key = value.trim().toLowerCase();
  const match = /^([a-z]{2})\.l2-(3\.\d+)(\.\d+(?:\[[a-z]\])?)$/.exec(key);
  if (match && familyId(match[1]) === match[2]) return match[2] + match[3];
  return key;
}

function summary({ guidance, ...fields }: Requirement) {
  return fields;
}

export const requirementSummaries = requirements.map(summary);

export function get(id: string) {
  const key = canonicalId(id);
  const record = requirements.find(r => r.requirement_id === key) ?? objectives.find(o => o.objective_id === key);
  if (!record) throw new Error('Unknown requirement or objective: ' + id);
  if ('objective_id' in record) return record;
  return { ...record, objectives: listObjectives({ requirement: key }) };
}

type ObjectiveFilter = {
  requirement?: string;
  family?: string;
  category?: string;
  pptdf?: string;
};

export function listObjectives(filter: ObjectiveFilter = {}) {
  const family = filter.family === undefined ? undefined : familyId(filter.family);
  const category = filter.category === undefined ? undefined : componentCategorySchema.parse(filter.category.toLowerCase());
  const pptdf = filter.pptdf === undefined ? undefined :
    pptdfType.options.find(t => t.toLowerCase() === filter.pptdf!.toLowerCase());
  if (filter.pptdf !== undefined && !pptdf) throw new Error('Unknown PPTDF classification: ' + filter.pptdf);
  const requirement = filter.requirement === undefined ? undefined : canonicalId(filter.requirement);
  if (requirement !== undefined && !requirements.some(r => r.requirement_id === requirement)) {
    throw new Error('Unknown requirement: ' + filter.requirement);
  }

  return objectives.filter(o =>
    (!family || o.requirement_id.startsWith(family + '.')) &&
    (!requirement || o.requirement_id === requirement) &&
    (!category || o.component_categories.includes(category)) &&
    (!pptdf || o.pptdf.includes(pptdf)));
}

export function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function search(query: string, limit = 10) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('--limit must be a positive integer.');
  const key = canonicalId(query);
  const phrase = normalize(key);
  if (!phrase) throw new Error('Enter a search query containing letters or numbers.');
  const words = phrase.split(' ');

  const matches = (body: string) => words.every(word => body.includes(' ' + word + ' '));
  return [...requirements, ...objectives].flatMap<{ record: Requirement | Objective; score: number }>(record => {
    const isObjective = 'objective_id' in record;
    const id = isObjective ? record.objective_id : record.requirement_id;
    const text = isObjective ? record.objective_text : record.title;
    const details = isObjective ? [...record.pptdf, ...record.component_categories].join(' ') : record.description;
    const body = ' ' + normalize([id, text, details].join(' ')) + ' ';
    if (!matches(body)) {
      if (isObjective) return [];
      const guidance = record.guidance?.filter(entry => matches(' ' + normalize(entry.text) + ' '));
      return guidance?.length ? [{ record: { ...record, guidance }, score: 0 }] : [];
    }
    const score = key === id ? 4 : normalize(text) === phrase ? 3 :
      body.includes(' ' + phrase + ' ') ? 2 : 1;
    return [{ record: isObjective ? record : summary(record), score }];
  }).sort((a, b) => b.score - a.score).slice(0, limit).map(match => match.record);
}
