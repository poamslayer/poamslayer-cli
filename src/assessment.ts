import { realpathSync } from 'node:fs';
import {
  evidenceTypeCadence,
  isNotApplicable,
  isProviderBacked,
  isSharedResponsibility,
  type ComponentCategory,
  type EvidenceCadence,
  type EvidenceType,
} from './domain.js';
import type { Environment, ObjectiveState } from './workspace-schema.js';
import { evidenceFile } from './workspace-read.js';

type Evidence = ObjectiveState['evidence'][number];

const windows: Record<EvidenceCadence, number> = { weekly: 7, monthly: 30, quarterly: 90, annual: 365 };

const controlCadenceTable: Record<string, EvidenceCadence> = {
  '3.3.1': 'weekly',
  '3.3.5': 'weekly',
  '3.14.1': 'weekly',
  '3.14.2': 'weekly',
  '3.14.4': 'weekly',
  '3.14.6': 'weekly',
  '3.11.2': 'monthly',
  '3.9.2': 'monthly',
  '3.8.9': 'monthly',
  '3.1.1': 'quarterly',
  '3.1.5': 'quarterly',
  '3.4.1': 'quarterly',
  '3.4.2': 'quarterly',
  '3.10.4': 'quarterly',
  '3.13.11': 'quarterly',
  '3.2.1': 'annual',
  '3.2.2': 'annual',
  '3.6.3': 'annual',
  '3.11.1': 'annual',
  '3.12.4': 'annual',
};

const pairingByObjective: Record<string, readonly (readonly EvidenceType[])[]> = {
  '3.1.1[a]': [['directory_export'], ['approval_record']],
  '3.1.10[b]': [['policy', 'config'], ['effective_setting']],
  '3.1.10[c]': [['policy', 'config'], ['effective_setting']],
};

const pairingByControl: Record<string, readonly (readonly EvidenceType[])[]> = {
  '3.4.1': [['policy', 'config'], ['effective_setting']],
  '3.4.2': [['policy', 'config'], ['effective_setting']],
  '3.11.2': [['vuln_scan'], ['remediation', 'retest']],
  '3.11.3': [['vuln_scan'], ['remediation', 'retest']],
  '3.8.9': [['backup_log'], ['restore_test']],
  '3.6.3': [['ir_plan'], ['exercise_report']],
};

export function cadence(id: string, e: Evidence): EvidenceCadence | undefined {
  return e.cadence ?? (e.evidence_type ? evidenceTypeCadence[e.evidence_type] : undefined) ?? controlCadence(id);
}

export function controlCadence(id: string): EvidenceCadence | undefined {
  return controlCadenceTable[id.split('[')[0]];
}

export function days(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86400000;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function evidenceStatus(id: string, e: Evidence, now = today()) {
  const period = cadence(id, e);
  if (e.status === 'missing' || e.status === 'contradictory') return e.status;
  if (period && e.collected_at && days(e.collected_at, now) > windows[period]) return 'stale';
  return e.status ?? 'collected';
}

export function pairing(id: string): string[][] {
  const groups = pairingByObjective[id] ?? pairingByControl[id.split('[')[0]];
  return groups ? groups.map((group) => [...group]) : [];
}

export function evidenceIssues(id: string, row: ObjectiveState, workspace: string) {
  const issues: { code: string; message: string; path?: string }[] = [];
  const usable = row.evidence.flatMap((e) => {
    const status = evidenceStatus(id, e);
    if (['stale', 'contradictory', 'missing', 'partial'].includes(status)) {
      issues.push({
        code: status,
        path: e.path,
        message: `${e.path} is ${status} (${cadence(id, e) ?? 'review'}).`,
      });
      return [];
    }
    if (e.collected_at && e.collected_at > today()) {
      issues.push({ code: 'future_date', path: e.path, message: 'Collection date is in the future.' });
      return [];
    }
    const file = evidenceFile(workspace, e.path);
    if (cadence(id, e) && !e.collected_at) {
      issues.push({
        code: 'undated_evidence',
        path: e.path,
        message: 'Supply a collection date to evaluate evidence freshness.',
      });
    }
    return file ? [{ ...e, path: realpathSync(file) }] : [];
  });
  const groups = pairing(id);
  if (groups.length && !isNotApplicable(row) && (row.evidence.length || row.status === 'implemented')) {
    const candidates = groups.map((group) => usable.filter((e) => e.evidence_type !== undefined && group.includes(e.evidence_type)));
    const scopes = new Set(row.evidence.length ? row.evidence.map((e) => e.scope ?? '') : ['']);
    if (
      [...scopes].some(
        (scope) =>
          !candidates[0].some(
            (a) =>
              (a.scope ?? '') === scope &&
              candidates[1].some((b) => a.path !== b.path && (b.scope ?? '') === scope),
          ),
      )
    ) {
      issues.push({
        code: 'evidence_pair',
        message: 'Supply distinct records for the same scope: ' + groups.map((g) => g.join(' or ')).join(' + '),
      });
    }
  }
  return issues;
}

export function providers(env: Environment) {
  return [
    ...Object.entries(env.control_planes).map(([id, p]) => ({ kind: 'plane' as const, id, ...p })),
    ...env.assets
      .filter((a) => a.scope_category !== 'out_of_scope')
      .map((a) => ({ kind: 'asset' as const, ...a, product: a.name ?? a.id, categories: [] as ComponentCategory[] })),
  ];
}

export function validationIssues(env: Environment) {
  const issues: { code: string; asset_id: string; message: string; severity: string }[] = [];
  const itar = env.itar || env.contracts?.some((c) => c.export_control === 'itar');
  for (const p of providers(env)) {
    const flag = (code: string, message: string, severity = 'review') =>
      issues.push({ code, asset_id: p.id, message, severity });
    const cloud = p.provider_type === 'csp' || p.categories.includes('csp');
    if (
      cloud &&
      (p.holds_cui || p.scope_category === 'cui' || env.flows?.some((f) => [f.from, f.to].includes(p.id)))
    ) {
      const authorized = p.fedramp_status === 'authorized' && p.marketplace_id;
      const equivalent =
        p.fedramp_status === 'equivalency_boe' &&
        p.boe_reviewed_at &&
        p.boe_reviewed_at <= today() &&
        p.boe_3pao &&
        new Set(Object.values(p.boe_parts ?? {})).size === 6;
      if (!(authorized || equivalent) || !p.authorized_sku_boundary)
        flag(
          'fedramp',
          'Verify the exact service boundary and Marketplace ID or six-part 3PAO equivalency review.',
        );
      if (p.dfars_7012_cg_flowdown !== 'yes') flag('flowdown', 'Verify DFARS 252.204-7012(c)–(g) obligations.');
    }
    if (
      p.encrypts_cui ||
      (p.categories.includes('disk_encryption') && p.encrypts_cui !== false) ||
      p.cmvp_status ||
      p.cmvp_cert_number ||
      p.fips_mode_verified !== undefined
    ) {
      if (!p.cmvp_cert_number || p.cmvp_status !== 'active' || p.fips_mode_verified !== true)
        flag('cmvp', 'Review the active CMVP certificate, module version and verified approved mode.');
    }
    if (
      itar &&
      p.us_person_confirmed !== true &&
      (p.remote_shell_capability === true || p.holds_encryption_keys === true)
    )
      flag(
        'itar_access',
        'Potential ITAR deemed-export exposure. Escalate shell or key access to export counsel for review.',
        'high',
      );
    if (
      (p.categories.includes('esp_msp') || (p.provider_type && !cloud)) &&
      (!p.cui_leakage_controls ||
        [p.us_person_confirmed, p.remote_shell_capability, p.holds_encryption_keys].some(
          (v) => typeof v !== 'boolean',
        ))
    )
      flag('esp_review', 'Confirm personnel, shell access, key custody and CUI leakage controls.');
  }
  return issues;
}

export function crmIssues(env: Environment, row: ObjectiveState, workspace: string) {
  const result: string[] = [];
  if (!isProviderBacked(row)) return result;
  const shared = isSharedResponsibility(row);
  const provider =
    row.provider_ref && Object.hasOwn(env.control_planes, row.provider_ref) && env.control_planes[row.provider_ref];
  if (!provider || !provider.crm_path || !evidenceFile(workspace, provider.crm_path))
    result.push('Reference an existing provider with a workspace CRM file.');
  if (shared && (!row.provider_responsibility || !row.customer_responsibility))
    result.push('Identify both provider and customer responsibilities.');
  return result;
}

export function flowIssues(env: Environment) {
  const nodes = new Map([
    ...env.assets.map((a) => [a.id, a.scope_category] as const),
    ...Object.entries(env.control_planes).map(([id, p]) => [id, p.scope_category] as const),
  ]);
  return (env.flows ?? []).flatMap((f) => {
    const messages: string[] = [];
    for (const id of [f.from, f.to]) {
      if (!nodes.has(id)) messages.push('Unknown endpoint ' + id);
      if (['out_of_scope', 'crma'].includes(nodes.get(id) ?? '')) messages.push('Scope conflict at ' + id);
    }
    if ((f.external || /external|internet|public network/i.test(f.medium)) && f.encrypted !== true)
      messages.push('Verify encryption across the external network.');
    return messages.map((message) => ({ code: 'flow_conflict', message: `${f.from} → ${f.to}: ${message}` }));
  });
}

export function hasExternalAccessSignals(env: Environment) {
  return Object.values(env.control_planes).some((plane) =>
    plane.provider_type !== undefined || plane.categories.some((category) => category === 'csp' || category === 'esp_msp'),
  ) || (env.flows ?? []).some((flow) => flow.external === true);
}

export function remoteAccessSuiteWarnings(methods: NonNullable<Environment['remote_access_methods']>) {
  const suite = /\b(?:microsoft[\s-]*365|m365|office[\s-]*365|o365|google[\s-]+workspace|gws)\b/i;
  const workload = /\b(?:exchange|sharepoint|onedrive|teams|entra|intune|defender|purview|admin|gmail|drive|meet)\b/i;
  return methods.filter(({ name }) => suite.test(name) && !workload.test(name)).map(({ id, name }) => ({
    code: 'remote_access_suite_blob',
    file: 'environment.yaml',
    message: `Remote access method "${id}" (${name}) names a bundled suite. Inventory individual workloads and admin portals in remote_access_methods.`,
  }));
}

export function poamIssues(env: Environment, now = today()) {
  return (env.poams ?? []).flatMap((p) => {
    const start = p.conditional_status_date;
    const result: { code: string; control_id: string; message: string; error: boolean }[] = [];
    function flag(message: string, error = true) {
      result.push({ code: 'poam_date', control_id: p.control_id, message: p.control_id + ' ' + message, error });
    }
    if (start) {
      const age = days(start, p.closed_at ?? now);
      if (days(start, p.target_date) > 180 || age > 180) flag('exceeds the 180-day closeout window.');
      else if (!p.closed_at && age > 120) flag('is past day 120. Schedule closeout verification.', false);
      if (start > now || (p.closed_at && p.closed_at > now)) flag('has a future status or closure date.');
      if (p.target_date < start || (p.closed_at && p.closed_at < start))
        flag('has dates before conditional status.');
    }
    return result;
  });
}
