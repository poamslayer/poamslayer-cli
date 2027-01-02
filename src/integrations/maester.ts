import { z } from 'zod';
import { identifier, maxBytes, readReport } from './input.js';

const statuses = {
  Passed: 'pass', Failed: 'fail', Error: 'error', Skipped: 'skipped',
  NotRun: 'skipped', Investigate: 'inconclusive',
} as const;

const tenant = z.string().regex(/^(?!00000000-0000-0000-0000-000000000000$)[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/);
const context = z.object({ TenantId: tenant.nullish() }).nullish();
const count = z.int().min(0).max(5000);
const metadata = z.object({ RunId: identifier });
const report = z.object({
  SchemaVersion: z.literal('2.1'), CatalogVersion: z.literal('3.1.0'),
  CurrentVersion: z.object({ Major: z.literal(3), Minor: z.literal(1), Build: z.literal(0) }),
  TenantId: tenant, TenantContext: context, MgContext: context,
  RunMetadata: metadata, MaesterConfig: z.object({ Metadata: metadata.nullish() }).nullish(),
  ExecutedAt: z.iso.datetime({ offset: true }),
  Selection: z.object({ DryRun: z.literal(false) }),
  Partitions: z.never().optional(),
  TotalCount: count, PassedCount: count, FailedCount: count, SkippedCount: count,
  ErrorCount: count, InvestigateCount: count, NotRunCount: count,
  Tests: z.array(z.object({
    Id: identifier, Result: z.enum(['Passed','Failed','Skipped','NotRun','Investigate','Error']),
  })).min(1).max(5000),
  EndOfJson: z.literal('EndOfJson'),
});

export const maesterOrigin = z.strictObject({
  adapter: z.literal('maester'), parser_version: z.literal(1), producer: z.literal('maester'),
  tenant: tenant.toLowerCase(), source_run_id: identifier,
});

export const maester = {
  id: 'maester', parser_version: 1, roles: ['evaluate'], transport: 'file',
  max_bytes: maxBytes,
  description: 'Import Maester 3.1.0 schema 2.1 with RunMetadata.RunId as unreviewed evidence.',
  schema: z.toJSONSchema(report, { io: 'input' }),
  normalizeTenant: (value: string) => value.toLowerCase(),
  parse(bytes: Buffer) {
    const data = readReport(bytes, report, 'Maester 3.1.0');
    const origin = maesterOrigin.parse({ adapter: 'maester', producer: 'maester', parser_version: 1,
      tenant: data.TenantId, source_run_id: data.RunMetadata.RunId });
    for (const ctx of [data.TenantContext, data.MgContext]) {
      if (ctx?.TenantId && ctx.TenantId.toLowerCase() !== origin.tenant) throw new Error('Conflicting tenant IDs');
    }
    if (data.MaesterConfig?.Metadata && data.MaesterConfig.Metadata.RunId !== origin.source_run_id) {
      throw new Error('Conflicting run IDs');
    }
    const seen = new Set<string>();
    const results = data.Tests.map(({ Id, Result }, index) => {
      if (seen.has(Id.toLowerCase())) throw new Error('Duplicate Maester test ID');
      seen.add(Id.toLowerCase());
      return { check_id: Id, subject: origin.tenant, status: statuses[Result],
        native_status: Result, locator: '/Tests/' + index };
    });
    const mismatch = (Object.keys(statuses) as (keyof typeof statuses)[]).some(native_status =>
      data[`${native_status}Count`] !== results.filter(r => r.native_status === native_status).length);
    if (mismatch || results.length !== data.TotalCount) throw new Error('Inconsistent Maester counts');
    return { origin, tool_version: data.CatalogVersion, observed_at: data.ExecutedAt,
      coverage: 'unknown' as const, results };
  },
} as const;
