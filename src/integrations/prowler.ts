import { z } from 'zod';
import { identifier, maxBytes, readReport } from './input.js';

const account = z.string().regex(/^\d{12}$/);
const scan = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const uid = z.string().min(1).max(2048).regex(/^\S+$/);
const report = z.array(z.object({
  class_uid: z.literal(2004), type_uid: z.literal(200401),
  metadata: z.object({
    event_code: identifier, version: z.literal('1.5.0'),
    product: z.object({ uid: z.literal('prowler'), name: z.literal('Prowler'), version: z.literal('5.55.0') }),
  }),
  unmapped: z.object({ scan_id: scan, provider: z.literal('aws'), provider_uid: account }),
  cloud: z.object({ provider: z.literal('aws'), account: z.object({ uid: account }), region: identifier }),
  finding_info: z.object({ uid, analytic: z.object({ uid: identifier }), created_time: z.int() }),
  resources: z.array(z.object({
    uid, type: uid, cloud_partition: z.string().regex(/^aws(?:-[a-z0-9]+)*$/), region: identifier,
  })).length(1),
  time: z.int().positive().max(253402300799),
  status: z.enum(['New','Suppressed']), status_id: z.union([z.literal(1),z.literal(3)]),
  status_code: z.enum(['PASS','FAIL','MANUAL','MUTED']),
})).min(1).max(5000);

export const prowlerOrigin = z.strictObject({
  adapter: z.literal('prowler'), parser_version: z.literal(1), producer: z.literal('prowler'),
  tenant: account, source_run_id: scan,
});

const outcomes = { PASS:'pass', FAIL:'fail', MANUAL:'inconclusive', MUTED:'inconclusive' } as const;

export const prowler = {
  id:'prowler', parser_version:1, roles:['evaluate'], transport:'file', max_bytes:maxBytes,
  description:'Prowler 5.55.0 AWS OCSF 1.5.0 JSON array, one account and scan per file.',
  schema:z.toJSONSchema(report, { io:'input' }),
  normalizeTenant: (value: string) => value,
  parse(bytes: Buffer) {
    const rows = readReport(bytes, report, 'Prowler AWS OCSF');
    const first = rows[0];
    const origin = prowlerOrigin.parse({ adapter:'prowler', parser_version:1, producer:'prowler',
      tenant:first.cloud.account.uid, source_run_id:first.unmapped.scan_id });
    const seen = new Set<string>();
    const findings = new Set<string>();
    const results = rows.map((entry, index) => {
      const { cloud, unmapped, finding_info, metadata, status_code, time } = entry;
      const resource = entry.resources[0];
      const suppressed = entry.status === 'Suppressed';
      if (cloud.account.uid !== origin.tenant || unmapped.provider_uid !== origin.tenant ||
        unmapped.scan_id !== origin.source_run_id || cloud.region !== resource.region ||
        resource.cloud_partition !== first.resources[0].cloud_partition ||
        finding_info.analytic.uid !== metadata.event_code || finding_info.created_time !== time ||
        entry.status_id !== (suppressed ? 3 : 1)) throw new Error('Inconsistent Prowler finding at ' + index);
      if (resource.uid.startsWith('arn:')) {
        const [, partition, service, region, owner, name] = resource.uid.split(':');
        if (partition !== resource.cloud_partition || !service || !name ||
          (owner && owner !== origin.tenant) || (region && region !== cloud.region)) {
          throw new Error('Inconsistent resource ARN at ' + index);
        }
      }
      const subject = JSON.stringify([resource.cloud_partition, origin.tenant, cloud.region, resource.type, resource.uid]);
      const key = JSON.stringify([metadata.event_code, subject]);
      if (seen.has(key) || findings.has(finding_info.uid)) throw new Error('Duplicate Prowler finding');
      seen.add(key);
      findings.add(finding_info.uid);
      return { check_id:metadata.event_code, subject, resource, finding_id:finding_info.uid,
        observed_at:new Date(time * 1000).toISOString(), locator:'/' + index, suppressed,
        native_status:status_code, status:suppressed && status_code === 'PASS' ? 'inconclusive' as const : outcomes[status_code] };
    });
    return { origin, tool_version:first.metadata.product.version, coverage:'unknown' as const,
      observed_at:new Date(Math.min(...rows.map(r => r.time)) * 1000).toISOString(), results };
  },
} as const;
