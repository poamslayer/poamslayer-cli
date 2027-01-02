import { prowler, prowlerOrigin } from './prowler.js';
import { z } from 'zod';
import { identifier, maxBytes, readReport } from './input.js';
import { maester, maesterOrigin } from './maester.js';

const event = { producer: identifier, tenant: identifier, source_run_id: identifier };
const genericOrigin = z.strictObject({
  adapter: z.literal('results-json'), parser_version: z.literal(1), ...event,
});
export const originSchema = z.discriminatedUnion('adapter', [genericOrigin, maesterOrigin, prowlerOrigin]);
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
  max_bytes: maxBytes,
  description: 'Import external results in results-v1 format as unreviewed evidence.',
  schema: z.toJSONSchema(report),
  normalizeTenant: (value: string) => value,
  parse(bytes: Buffer) {
    const { producer, tenant, source_run_id, tool_version, observed_at, results } = readReport(bytes, report, 'results-v1');
    const keys = results.map(row => JSON.stringify([row.check_id, row.subject]));
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate check and subject');
    const origin: Origin = { adapter: generic.id, parser_version: generic.parser_version, producer, tenant, source_run_id };
    return { origin, tool_version, observed_at, results };
  },
} as const;

const adapters = [generic, maester, prowler];
export type ParsedReport = ReturnType<(typeof adapters)[number]['parse']>;
export const integrations = adapters.map(({ schema, parse, normalizeTenant, ...info }) => info);

export function adapterFor(id: string) {
  const adapter = adapters.find(item => item.id === id);
  if (!adapter) throw new Error('Unknown integration: ' + id);
  return adapter;
}
