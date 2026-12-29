import {
  isProviderBacked,
  isSharedResponsibility,
  type ComponentCategory,
  type EvidenceCadence,
} from './domain.js';
import type { Environment, ObjectiveState } from './workspace-schema.js';
import { evidenceFile } from './workspace-read.js';

type Evidence = ObjectiveState['evidence'][number];

const windows: Record<EvidenceCadence, number> = { weekly: 7, monthly: 30, quarterly: 90, annual: 365 };

export function days(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86400000;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function evidenceStatus(e: Evidence, now = today()) {
  if (e.status === 'missing' || e.status === 'contradictory') return e.status;
  if (e.cadence && e.collected_at && days(e.collected_at, now) > windows[e.cadence]) return 'stale';
  return e.status ?? 'collected';
}

export function evidenceIssues(row: ObjectiveState) {
  const issues: { code: string; message: string; path?: string }[] = [];
  for (const e of row.evidence) {
    const status = evidenceStatus(e);
    if (['stale', 'contradictory', 'missing', 'partial'].includes(status)) {
      issues.push({
        code: status,
        path: e.path,
        message: `${e.path} is ${status} (${e.cadence ?? 'review'}).`,
      });
    } else if (e.collected_at && e.collected_at > today()) {
      issues.push({ code: 'future_date', path: e.path, message: 'Collection date is in the future.' });
    } else if (e.cadence && !e.collected_at) {
      issues.push({
        code: 'undated_evidence',
        path: e.path,
        message: 'Supply a collection date to evaluate evidence freshness.',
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
  for (const p of providers(env)) {
    const flag = (code: string, message: string) =>
      issues.push({ code, asset_id: p.id, message, severity: 'review' });
    const cloud = (Array.isArray(p.provider_type) ? p.provider_type.includes('csp') : p.provider_type === 'csp') || p.categories.includes('csp');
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
    if (f.external === true && f.encrypted !== true)
      messages.push('Verify encryption across the external network.');
    return messages.map((message) => ({ code: 'flow_conflict', message: `${f.from} → ${f.to}: ${message}` }));
  });
}

export function hasExternalAccessSignals(env: Environment) {
  return Object.values(env.control_planes).some((plane) =>
    plane.provider_type !== undefined || plane.categories.some((category) => category === 'csp' || category === 'esp_msp'),
  ) || (env.flows ?? []).some((flow) => flow.external === true);
}

export function poamIssues(env: Environment, now = today()) {
  return (env.poams ?? []).flatMap((p) => {
    const start = p.conditional_status_date;
    const result: { code: string; control_id: string; message: string; error: boolean }[] = [];
    function flag(message: string, error = true) {
      result.push({ code: 'poam_date', control_id: p.control_id, message: p.control_id + ' ' + message, error });
    }
    if (p.closed_at && p.closed_at > now) flag('has a future closure date.');
    if (start) {
      const age = days(start, p.closed_at ?? now);
      if (days(start, p.target_date) > 180 || age > 180) flag('exceeds the 180-day closeout window.');
      else if (!p.closed_at && age > 120) flag('is past day 120. Schedule closeout verification.', false);
      if (start > now) flag('has a future status or closure date.');
      if (p.target_date < start || (p.closed_at && p.closed_at < start))
        flag('has dates before conditional status.');
    }
    return result;
  });
}
