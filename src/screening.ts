import { parseDocument } from 'yaml';
import { z } from 'zod';
import { text, uniqueList } from './domain.js';

export const screeningObservations = z.array(z.strictObject({
  subject: text, outcome: z.enum(['before', 'late', 'missing_grant', 'missing_screening', 'order_unknown', 'outside_roster']),
}));
type Outcome = { observations: z.infer<typeof screeningObservations>; result: 'pass' | 'fail' | 'inconclusive'; reasons: string[] };

export function screeningInput(bytes: Buffer): unknown {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const value: unknown = JSON.parse(source);
  // JSON.parse discards duplicate keys. Check the original tokens before using the result.
  const document = parseDocument(source, { schema: 'json', uniqueKeys: true });
  if (document.errors.length) throw new Error('Ambiguous screening input');
  return value;
}

const instant = z.union([z.iso.date(), z.iso.datetime({ precision: 0 }), z.iso.datetime({ precision: 3 })]);
const grants = z.array(z.strictObject({ subject: text, authorized_at: instant }));
const screenings = z.array(z.strictObject({ subject: text, screened_at: instant }));

function compare(screen: string | undefined, grant: string) {
  if (!screen) return 'missing_screening';
  if (screen.length === 10 || grant.length === 10) {
    const day = screen.slice(0, 10);
    if (day === grant.slice(0, 10)) return 'order_unknown';
    return day < grant.slice(0, 10) ? 'before' : 'late';
  }
  return Date.parse(screen) < Date.parse(grant) ? 'before' : 'late';
}

export function screeningOrder(population: unknown, authorizations: unknown, records: unknown): Outcome {
  const roster = new Set(uniqueList(text).parse(population));
  const events = grants.parse(authorizations);
  const completed = new Map<string, string>();
  for (const row of screenings.parse(records)) {
    if (completed.has(row.subject)) throw new Error('Ambiguous screening');
    completed.set(row.subject, row.screened_at);
  }
  const observations: Outcome['observations'] = [];
  const seen = new Set<string>();
  for (const { subject, authorized_at } of events) {
    seen.add(subject);
    observations.push({ subject, outcome: roster.has(subject)
      ? compare(completed.get(subject), authorized_at) : 'outside_roster' });
  }
  for (const subject of roster) {
    if (!seen.has(subject)) observations.push({ subject, outcome: 'missing_grant' });
  }
  const failed = observations.some(o => o.outcome === 'late');
  const incomplete = observations.some(o => o.outcome !== 'before' && o.outcome !== 'late');
  return { observations, result: failed ? 'fail' : incomplete ? 'inconclusive' : 'pass',
    reasons: [...(failed ? ['late'] : []), ...(incomplete ? ['incomplete_coverage'] : [])] };
}
