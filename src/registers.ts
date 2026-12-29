import { z } from 'zod';
import { text, controlId } from './data.js';
import { evidenceCadence, evidenceTypeSchema } from './domain.js';

const date = z.iso.date();
const answer = z.union([z.boolean(), z.literal('unknown')]);
const role = z.enum(['csp', 'esp', 'msp', 'mssp']);
const jurisdiction = z.enum(['itar', 'ear']);
export const validationFields = {
  holds_cui: z.boolean().optional(),
  provider_type: z.union([role, z.array(role).min(1)]).optional(),
  fedramp_status: z.enum(['authorized', 'equivalency_boe', 'none']).optional(),
  marketplace_id: text.optional(),
  authorized_sku_boundary: text.optional(),
  boe_reviewed_at: date.optional(),
  boe_3pao: text.optional(),
  boe_parts: z
    .strictObject({
      ssp: text,
      sap: text,
      sar: text,
      poam: text,
      monitoring_strategy: text,
      monthly_summary: text,
    })
    .partial()
    .describe('Reviewed artifact references for Moderate equivalency')
    .optional(),
  dfars_7012_cg_flowdown: z.enum(['yes', 'no', 'unknown']).optional(),
  encrypts_cui: z.boolean().optional(),
  cmvp_cert_number: text.optional(),
  cmvp_status: z.enum(['active', 'historical', 'missing']).optional(),
  fips_mode_verified: answer.optional(),
  us_person_confirmed: answer.optional(),
  remote_shell_capability: answer.optional(),
  holds_encryption_keys: answer.optional(),
  cui_leakage_controls: text.optional(),
};
const contractBase = z
  .strictObject({
    id: text,
    prime_or_agency: text,
    clauses: z.array(text),
    flow_downs: z.array(text),
    markings: z.array(text),
    deliverables: z.array(text),
    origin: z.enum(['government', 'contractor', 'both']),
    outcome: z.enum(['cui', 'fci', 'proprietary', 'public', 'potentially_cui_notice_sent']),
    cui_category: z.union([text, z.array(text).min(1)]).optional(),
    export_control: z.union([jurisdiction, z.enum(['none', 'pending']), z.array(jurisdiction).min(1)]),
    classification_authority: text,
    owner: text,
    escalation: text,
  });
const cui = { outcome: z.literal('cui'), cui_category: contractBase.shape.cui_category.unwrap() };
const other = { outcome: contractBase.shape.outcome.exclude(['cui']) };
export const contract = z.union([contractBase.extend(cui), contractBase.extend(other)]);
const input = contractBase.omit({ id: true });
export const contractInput = z.union([input.extend(cui), input.extend(other)]);
export const contractPatch = input.partial();
export const flow = z.strictObject({
  from: text,
  to: text,
  data_type: text,
  medium: text,
  custody: text,
  storage: text,
  disposal: text,
  encrypted: answer,
  external: z.boolean().optional(),
});
export const remoteAccessMethod = z.strictObject({
  id: text,
  name: text,
  category: z.enum(['cloud_saas', 'vpn_ztna', 'rmm_edr', 'vendor_support', 'cloud_admin', 'vdi_mobile']),
  audience: z.enum(['non_privileged', 'privileged_only', 'both']),
  access_point: text,
  encryption: text,
  maintenance: z.boolean(),
});
const plan = z
  .strictObject({
    control_id: controlId,
    root_cause: text,
    milestones: z.array(text).min(1),
    owner: text,
    resources: text,
    target_date: date,
    conditional_status_date: date.optional(),
    closed_at: date.optional(),
    closure_evidence: z.array(text),
  });
export const poam = z.union([
  plan.extend({ closed_at: z.never().optional() }),
  plan.extend({ closed_at: date, closure_evidence: z.array(text).min(1) }),
]);
const validationSchema = z.strictObject(validationFields);
export type ValidationFields = z.infer<typeof validationSchema>;

export function validateProviderFields(
  fields: ValidationFields,
  basePath: (string | number)[],
  context: z.RefinementCtx,
) {
  function conflict(key: keyof ValidationFields, reason: string) {
    context.addIssue({ code: 'custom', path: [...basePath, key], message: key + ' ' + reason });
  }
  if (fields.marketplace_id && fields.fedramp_status !== 'authorized')
    conflict('marketplace_id', 'requires fedramp_status: authorized');
  for (const key of ['boe_reviewed_at', 'boe_3pao', 'boe_parts'] as const) {
    if (fields[key] !== undefined && fields.fedramp_status !== 'equivalency_boe')
      conflict(key, 'requires fedramp_status: equivalency_boe');
  }
  if (fields.fips_mode_verified === true && (fields.cmvp_status === 'missing' || fields.cmvp_status === 'historical'))
    conflict('fips_mode_verified', 'cannot be true when cmvp_status is ' + fields.cmvp_status);
}

export const evidence = z.strictObject({
  path: text,
  description: text,
  status: z.enum(['missing', 'collected', 'partial', 'verified', 'stale', 'contradictory']).optional(),
  evidence_type: evidenceTypeSchema.optional(),
  scope: text.optional(),
  collected_at: date.optional(),
  reviewer: text.optional(),
  test_outcome: text.optional(),
  cadence: evidenceCadence.optional(),
});
export const registers = {
  contracts: z
    .array(contract)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, 'Duplicate contract ID')
    .optional(),
  flows: z.array(flow).optional(),
  remote_access_methods: z
    .array(remoteAccessMethod)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, 'Duplicate remote access method ID')
    .optional(),
  poams: z
    .array(poam)
    .refine((rows) => new Set(rows.map((r) => r.control_id)).size === rows.length, 'Duplicate POA&M control ID')
    .optional(),
  itar: z.boolean().optional(),
  mfa_coverage: z.enum(['none', 'remote_and_privileged_only', 'full', 'unknown']).optional(),
  cui_encryption: z.enum(['none', 'non_fips', 'validated', 'unknown']).optional(),
  cage_codes: z
    .array(text.regex(/^[A-Z0-9]{5}$/))
    .min(1)
    .optional(),
  assessment_type: z.enum(['l1_self', 'l2_self', 'l2_c3pao']).optional(),
  affirming_official: text.optional(),
  certification_date: date.optional(),
};
