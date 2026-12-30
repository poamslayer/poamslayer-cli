import { z } from 'zod';

export const text = z.string().regex(/\S/, 'Expected nonblank text');
export const requirementId = z.string().regex(/^3\.\d+\.\d+$/);
export const objectiveId = z.string().regex(/^3\.\d+\.\d+\[[a-z]\]$/);
export const pptdfType = z.enum(['People', 'Process', 'Technology', 'Data', 'Facility']);
export const componentCategories = [
  'idp_directory', 'mfa', 'pam_admin', 'app_rbac', 'mdm_endpoint_cfg', 'patch_mgmt',
  'disk_encryption', 'app_allowlist', 'edr_av', 'vuln_mgmt', 'dns_web_filter', 'siem_logging',
  'esp_msp', 'policy_sop', 'firewall_ngfw', 'vpn_remote', 'csp', 'dlp_info_prot',
  'backup_recovery', 'cameras_alarms', 'hr_personnel', 'itam_cmdb', 'media_sanitization',
  'network_switch', 'ntp_time', 'physical_access', 'training', 'wireless',
] as const;
export const componentCategorySchema = z.enum(componentCategories);

export function uniqueList<T extends z.ZodType>(item: T, min = 1) {
  return z.array(item).min(min).refine(items => new Set(items).size === items.length, 'Duplicate value')
    .meta({ uniqueItems: true });
}

export const citationSchema = z.strictObject({
  publication: text,
  revision: text,
  section: text,
  url: z.url({ protocol: /^https$/ }),
  reviewed_on: z.iso.date(),
});

export const requirementSchema = z.strictObject({
  requirement_id: requirementId,
  family: z.string().regex(/^3\.\d+$/),
  title: text,
  description: text,
  sprs_points: z.literal([1, 3, 5]).nullable(),
  poam_eligible: z.union([z.boolean(), text]),
  guidance: z.array(z.strictObject({
    section: z.enum(['discussion', 'further_discussion', 'example', 'assessment_considerations']),
    text,
    citation: citationSchema,
  })).optional(),
}).refine(r => r.requirement_id.startsWith(r.family + '.'), 'Requirement ID must match family');

export const objectiveSchema = z.strictObject({
  objective_id: objectiveId,
  requirement_id: requirementId,
  objective_text: text,
  pptdf: uniqueList(pptdfType),
  component_categories: uniqueList(componentCategorySchema),
}).refine(o => o.objective_id.startsWith(o.requirement_id + '['), 'Objective ID must match requirement ID');

export const definitionSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  term: text,
  aliases: z.array(text),
  text,
  kind: z.enum(['definition', 'excerpt', 'requirement', 'discussion']),
  citation: citationSchema,
  references: z.array(citationSchema),
});

export const catalogSchema = z.strictObject({
  requirements: z.array(requirementSchema).length(110),
  objectives: z.array(objectiveSchema).length(320),
}).refine(({ requirements, objectives }) => {
  const parents = new Set(objectives.map(o => o.requirement_id));
  return new Set(requirements.map(r => r.family)).size === 14 &&
    new Set(requirements.map(r => r.requirement_id)).size === requirements.length &&
    new Set(objectives.map(o => o.objective_id)).size === objectives.length &&
    parents.size === requirements.length && requirements.every(r => parents.has(r.requirement_id));
}, 'Expected 14 families with distinct IDs and at least one objective per requirement');

export const glossarySchema = z.array(definitionSchema).min(1).refine(entries =>
  new Set(entries.map(entry => entry.slug)).size === entries.length, 'Duplicate glossary slug');
export const profilesSchema = z.record(text, uniqueList(componentCategorySchema));

export type Requirement = z.infer<typeof requirementSchema>;
export type Objective = z.infer<typeof objectiveSchema>;
export type Definition = z.infer<typeof definitionSchema>;
export type Profiles = z.infer<typeof profilesSchema>;
