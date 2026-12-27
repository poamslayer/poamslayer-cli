import { z } from 'zod';
import type { Objective } from './data.js';

export const dependencies = {
  auth_via: 'standalone',
  managed_by: 'manual',
  protected_by: 'none',
  logs_to: 'none',
} as const;

export type Dependency = keyof typeof dependencies;
export type PlaneSlot = 'idp' | 'mdm' | 'edr' | 'siem' | 'firewall' | 'csp' | 'policy';

type CategorySpec = {
  readonly dependency?: Dependency;
  readonly workspace: boolean;
  readonly defaultSlot?: PlaneSlot;
};

export const componentCategories = {
  idp_directory: { dependency: 'auth_via', workspace: false, defaultSlot: 'idp' },
  mfa: { dependency: 'auth_via', workspace: false },
  pam_admin: { dependency: 'auth_via', workspace: false },
  app_rbac: { dependency: 'auth_via', workspace: false },
  mdm_endpoint_cfg: { dependency: 'managed_by', workspace: false, defaultSlot: 'mdm' },
  patch_mgmt: { dependency: 'managed_by', workspace: false },
  disk_encryption: { dependency: 'managed_by', workspace: false },
  app_allowlist: { dependency: 'managed_by', workspace: false },
  edr_av: { dependency: 'protected_by', workspace: false, defaultSlot: 'edr' },
  vuln_mgmt: { dependency: 'protected_by', workspace: false },
  dns_web_filter: { dependency: 'protected_by', workspace: true },
  siem_logging: { dependency: 'logs_to', workspace: false, defaultSlot: 'siem' },
  esp_msp: { dependency: 'logs_to', workspace: false },
  policy_sop: { workspace: true, defaultSlot: 'policy' },
  firewall_ngfw: { workspace: true, defaultSlot: 'firewall' },
  vpn_remote: { workspace: true },
  csp: { workspace: true, defaultSlot: 'csp' },
  dlp_info_prot: { workspace: true },
  backup_recovery: { workspace: true },
  cameras_alarms: { workspace: true },
  hr_personnel: { workspace: true },
  itam_cmdb: { workspace: true },
  media_sanitization: { workspace: true },
  network_switch: { workspace: true },
  ntp_time: { workspace: true },
  physical_access: { workspace: true },
  training: { workspace: true },
  wireless: { workspace: true },
} as const satisfies Record<string, CategorySpec>;

export type ComponentCategory = keyof typeof componentCategories;

export const componentCategoryList = Object.keys(componentCategories) as [ComponentCategory, ...ComponentCategory[]];
export const componentCategorySchema = z.enum(componentCategoryList);

const categorySpecs: Record<ComponentCategory, CategorySpec> = componentCategories;

export const categoriesByDependency: Record<Dependency, ComponentCategory[]> = {
  auth_via: componentCategoryList.filter((c) => categorySpecs[c].dependency === 'auth_via'),
  managed_by: componentCategoryList.filter((c) => categorySpecs[c].dependency === 'managed_by'),
  protected_by: componentCategoryList.filter((c) => categorySpecs[c].dependency === 'protected_by'),
  logs_to: componentCategoryList.filter((c) => categorySpecs[c].dependency === 'logs_to'),
};

export const workspaceCategories: readonly ComponentCategory[] = componentCategoryList.filter(
  (c) => componentCategories[c].workspace,
);

export const defaultPlaneSlots: Record<PlaneSlot, ComponentCategory> = {
  idp: 'idp_directory',
  mdm: 'mdm_endpoint_cfg',
  edr: 'edr_av',
  siem: 'siem_logging',
  firewall: 'firewall_ngfw',
  csp: 'csp',
  policy: 'policy_sop',
};

// A plane applies its workspace-scoped categories across the workspace when it
// has at least one pure-workspace category (e.g., firewall, AD+NTP, CSP) OR
// every category it declares is workspace-scoped (e.g., standalone DNS filter).
// Endpoint-only protection planes (EDR + vuln_mgmt + dns_web_filter) only apply
// to assets explicitly linked through protected_by.
export function isGlobalPlane(categories: readonly ComponentCategory[]): boolean {
  if (!categories.length) return false;
  const hasPureWorkspace = categories.some(
    (c) => categorySpecs[c].workspace && categorySpecs[c].dependency === undefined,
  );
  return hasPureWorkspace || categories.every((c) => categorySpecs[c].workspace);
}

export const assetKindAliases = {
  workstations: ['workstations', 'workstation', 'laptop', 'desktop', 'vdi'],
  server: ['server', 'servers'],
  mobile_device: ['mobile_device', 'mobile'],
  cui_application: ['cui_application', 'application', 'saas_app', 'erp'],
  network_appliance: ['firewall', 'network_device', 'switch', 'router'],
  printer: ['printer', 'mfp'],
  cnc: ['cnc'],
  vlan: ['vlan'],
  facility: ['facility', 'physical_security'],
} as const;

export type AssetKind = keyof typeof assetKindAliases | 'other';

const aliasToAssetKind = new Map<string, AssetKind>(
  (Object.entries(assetKindAliases) as [keyof typeof assetKindAliases, readonly string[]][]).flatMap(
    ([kind, aliases]) => aliases.map((alias) => [alias, kind] as const),
  ),
);

export function normalizeAssetKind(type: string): AssetKind {
  return aliasToAssetKind.get(type.trim().toLowerCase()) ?? 'other';
}

export const evidenceCadence = z.enum(['weekly', 'monthly', 'quarterly', 'annual']);
export type EvidenceCadence = z.infer<typeof evidenceCadence>;

export const evidenceTypeCadence = {
  siem: 'weekly',
  audit_log: 'weekly',
  patch: 'weekly',
  edr: 'weekly',
  vuln_scan: 'monthly',
  onboarding: 'monthly',
  offboarding: 'monthly',
  backup_log: 'monthly',
  retention: 'monthly',
  remediation: 'monthly',
  retest: 'monthly',
  restore_test: 'monthly',
  access_review: 'quarterly',
  config_drift: 'quarterly',
  physical_log: 'quarterly',
  fedramp: 'quarterly',
  cmvp: 'quarterly',
  directory_export: 'quarterly',
  approval_record: 'quarterly',
  config: 'quarterly',
  effective_setting: 'quarterly',
  training: 'annual',
  exercise_report: 'annual',
  risk_assessment: 'annual',
  ssp: 'annual',
  policy: 'annual',
  sprs_affirmation: 'annual',
  ir_plan: 'annual',
} as const satisfies Record<string, EvidenceCadence>;

export type EvidenceType = keyof typeof evidenceTypeCadence;
export const evidenceTypeList = Object.keys(evidenceTypeCadence) as [EvidenceType, ...EvidenceType[]];
export const evidenceTypeSchema = z.enum(evidenceTypeList);

export type ObjectiveStatus = 'implemented' | 'planned' | 'inherited' | 'shared' | 'na';
export type ObjectiveResponsibility = 'osc' | 'shared' | 'inherited' | 'na' | '';

export function isNotApplicable(row: { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }): boolean {
  return row.status === 'na' || row.responsibility === 'na';
}

export function isSharedResponsibility(row: { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }): boolean {
  return row.status === 'shared' || row.responsibility === 'shared';
}

export function isInheritedResponsibility(row: { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }): boolean {
  return row.status === 'inherited' || row.responsibility === 'inherited';
}

export function isProviderBacked(row: { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }): boolean {
  return isSharedResponsibility(row) || isInheritedResponsibility(row);
}

export function isClosedObjective(row: { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }): boolean {
  return row.status === 'implemented' || row.status === 'inherited' || isNotApplicable(row);
}

export function statusResponsibilityError(
  status: ObjectiveStatus,
  responsibility: ObjectiveResponsibility,
): string | undefined {
  if (responsibility === 'na' && (status === 'implemented' || status === 'inherited' || status === 'shared')) {
    return `status "${status}" conflicts with responsibility "na".`;
  }
  if (status === 'na' && (responsibility === 'inherited' || responsibility === 'shared')) {
    return `status "na" conflicts with responsibility "${responsibility}".`;
  }
  if (status === 'inherited' && responsibility === 'osc') {
    return 'status "inherited" conflicts with responsibility "osc"; set responsibility to "inherited".';
  }
  if (status === 'shared' && responsibility === 'osc') {
    return 'status "shared" conflicts with responsibility "osc"; set responsibility to "shared".';
  }
  return undefined;
}

export type Stakeholder = 'IT' | 'HR' | 'Physical' | 'Management';

export function stakeholder(objective: Objective): Stakeholder {
  if (objective.family === '3.10' || objective.pptdf.includes('Facility')) return 'Physical';
  if (objective.family === '3.9' || objective.family === '3.2') return 'HR';
  if (objective.pptdf.includes('Technology')) return 'IT';
  return 'Management';
}

export function calculateSprs(
  controls: {
    control: { id: string; cmmcId: string; title: string; sprsPoints: 1 | 3 | 5 | null; poamEligible: boolean | string };
    state: { objectives: Record<string, { status: ObjectiveStatus; responsibility: ObjectiveResponsibility }> };
  }[],
  encryption?: 'none' | 'non_fips' | 'validated' | 'unknown',
) {
  const open = controls.flatMap(({ control, state }) => {
    const exception = control.id === '3.13.11' && encryption === 'non_fips';
    const encryptionMiss = control.id === '3.13.11' && (exception || encryption === 'none');
    const objectives = Object.entries(state.objectives)
      .filter(([, objective]) => encryptionMiss || !isClosedObjective(objective))
      .map(([id]) => id);
    return objectives.length
      ? [{
          control_id: control.id,
          cmmc_id: control.cmmcId,
          title: control.title,
          deduction: exception ? 3 : control.sprsPoints ?? 0,
          eligibility: exception || control.poamEligible,
          open_objectives: objectives,
        }]
      : [];
  });
  const deductions = open.reduce((total, control) => total + control.deduction, 0);
  const score = 110 - deductions;
  const poam_eligible = open.filter((control) => control.eligibility === true);
  const poam_ineligible = open.filter((control) => control.eligibility !== true);
  const blocking_controls = poam_ineligible.map((control) => control.control_id);
  return {
    score,
    blocking_controls,
    conditional_eligible: score >= 88 && !blocking_controls.length,
    below_threshold: score < 88,
    deductions,
    poam_eligible,
    poam_ineligible,
  };
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}
