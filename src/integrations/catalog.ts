import { z } from 'zod';
import { jsonInput } from '../json-input.js';

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/);
const event = { producer: identifier, tenant: identifier, source_run_id: identifier };
export const originSchema = z.strictObject({
  adapter: z.literal('results-json'), parser_version: z.literal(1), ...event,
});
export type Origin = z.infer<typeof originSchema>;

export function eventKey(o: Origin) {
  return JSON.stringify([o.adapter, o.producer, o.tenant, o.source_run_id]);
}

const report = z.strictObject({
  format: z.literal('results-v1'), ...event, tool_version: identifier,
  observed_at: z.iso.datetime(),
  results: z.array(z.strictObject({
    check_id: identifier, subject: identifier,
    status: z.enum(['pass', 'fail', 'skipped', 'inconclusive', 'error']),
  })).min(1).max(5000),
});

const generic = {
  id: 'results-json', parser_version: 1, roles: ['evaluate'], transport: 'file',
  max_bytes: 2 * 1024 * 1024,
  description: 'Import external results in results-v1 format as unreviewed evidence.',
  schema: z.toJSONSchema(report),
  parse(bytes: Buffer) {
    if (bytes.length > generic.max_bytes) throw new Error('Integration report too large');
    let input: unknown;
    try { input = jsonInput(bytes); } catch { throw new Error('Expected unambiguous UTF-8 JSON'); }
    const checked = report.safeParse(input);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      throw new Error('Invalid results-v1 report at ' + (issue.path.join('.') || 'root') + ' (' + issue.code + ')');
    }
    const { producer, tenant, source_run_id, tool_version, observed_at, results } = checked.data;
    const keys = results.map(row => JSON.stringify([row.check_id, row.subject]));
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate check and subject');
    const origin: Origin = { adapter: generic.id, parser_version: generic.parser_version, producer, tenant, source_run_id };
    return { origin, tool_version, observed_at, results };
  },
} as const;

const adapters = [generic];
export type ParsedReport = ReturnType<typeof generic.parse>;
export const integrations = adapters.map(({ schema, parse, ...info }) => info);

export function adapterFor(id: string) {
  const adapter = adapters.find(item => item.id === id);
  if (!adapter) throw new Error('Unknown integration: ' + id);
  return adapter;
}
