import { advisories, pendingContracts } from './discovery.js';
import { validationIssues, crmIssues, evidenceIssues, flowIssues, hasExternalAccessSignals, poamIssues, remoteAccessSuiteWarnings } from './assessment.js';
import { calculateSprs, isNotApplicable, stakeholder, type Stakeholder } from './domain.js';
import type { Environment, ObjectiveState } from './workspace-schema.js';
import { resolve } from 'node:path';
import type { Dataset } from './data.js';
import { sspBoundaryObjective } from './scope.js';
import { createResolver, exceptionKey } from './resolver.js';
import { controlFile, evidenceFile, loadWorkspace, type WorkspaceControl } from './workspace-read.js';

export { calculateSprs, stakeholder };

function unresolvedOdp(value: string) {
  const normalized = value.trim().toLowerCase().replace(/^[\s"'([{]+|[\s"')\]}.!?]+$/g, '');
  return /^(?:|t\.?b\.?[dar]|todo|to be (?:determined|defined|decided|confirmed|provided)|pending|unknown|unspecified|undefined|not (?:set|defined|specified|applicable|available)|n\s*\/?\s*a|none|placeholder|defined (?:time ?frame|period|interval|by (?:the )?organization)|(?:as (?:defined|specified) (?:in|by)|per|see) (?:the )?(?:\w+[ -])*?(?:policy|procedure|sop))$/.test(normalized)
    || /^[-–—?]+$/.test(normalized);
}

export type Issue = { provider_ref?: string; objective_ids?: string[]; severity?: string; code: string; message: string; file?: string; objective_id?: string; asset_id?: string; path?: string };

export function assetScopeIssues(environment: Environment, controls: WorkspaceControl[]): Issue[] {
  const ssp = controls.find(({ state }) => Object.hasOwn(state.objectives, sspBoundaryObjective));
  const issues: Issue[] = [];
  for (const asset of environment.assets) {
    const base = { file: 'environment.yaml', asset_id: asset.id };
    if (asset.scope_category === 'crma' || asset.scope_category === 'specialized') {
      if (!asset.risk_policy?.trim()) issues.push({
        ...base, code: 'missing_risk_policy',
        message: `Which contractor risk-based policy or procedure governs ${asset.id}?`,
      });
      if (ssp && !ssp.state.objectives[sspBoundaryObjective].target_assets.includes(asset.id)) issues.push({
        ...base, file: controlFile(ssp.control), objective_id: sspBoundaryObjective,
        code: 'missing_ssp_asset', message: `Include ${asset.id} and its treatment in the SSP boundary.`,
      });
    }
    if (asset.scope_category === 'out_of_scope' && !asset.separation?.trim()) issues.push({
      ...base, code: 'missing_boundary_separation',
      message: `How is ${asset.id} physically or logically separated from CUI assets?`,
    });
  }
  return issues;
}

function pitfalls(id: string, state: ObjectiveState) {
  const accountDirectory = /\b(?:entra(?: id)?|active directory|ad|directory (?:export|user list))\b/i;
  const authorization = /\b(?:approv\w* (?:access |account )?(?:tickets?|requests?|records?|forms?|logs?|registers?)|(?:access|account|user) (?:approval|authori[sz]ation) (?:tickets?|requests?|records?|forms?|logs?|registers?|matri(?:x|ces)|lists?)|signed (?:access|account|user) (?:requests?|forms?|lists?|rosters?)|(?:manager|management|supervisor|system owner) approval|(?:account|access)[ -]request (?:workflow|tickets?|forms?))\b/i;
  const endpoint = /\b(?:intune|gpo|group policy|mdm|jamf|endpoint (?:configuration|policy|profile|management|settings)|device (?:configuration|policy|profile|lock)|(?:screen ?saver|registry|operating system) (?:settings|policy|configuration))\b/i;
  const evidence = state.evidence.map(link => `${link.path} ${link.description}`.replace(/[-_]/g, ' '));
  const claim = `${state.narrative}\n${state.mechanism}`;
  const material = [claim, ...evidence].join('\n');
  const results: string[] = [];
  if (id === '3.1.1[a]' && accountDirectory.test(material) &&
      /\b(?:export|user(?:s| list)?|accounts?|roster|directory|csv)\b/i.test(material) && !authorization.test(material)) {
    results.push('Identify an independent authorization record for approved users, such as signed access requests or approval tickets.');
  }
  if ((id === '3.1.10[b]' || id === '3.1.10[c]') && /\bentra(?: id)?\b/i.test(material) && !endpoint.test(material)) {
    results.push('Document the endpoint configuration enforcing session lock or pattern hiding, such as an Intune profile or GPO.');
  }
  if (isNotApplicable(state) && !state.narrative.trim()) {
    results.push('Document why this objective is not applicable to the system boundary.');
  }
  return results;
}

export function check(data: Dataset, dir: string, strictEvidence: boolean, groupByStakeholder: boolean, level1 = false) {
  const workspace = resolve(dir);
  const { environment, controls: all, errors: integrityErrors } = loadWorkspace(data, workspace);
  const controls = level1 ? all.filter(c => c.control.level1) : all;
  const expected = level1 ? data.controls.filter(c => c.level1) : data.controls;
  const errors: Issue[] = [...integrityErrors];
  const warnings: Issue[] = [];
  const gaps: Issue[] = [];
  const agenda: Record<Stakeholder, Issue[]> = { IT: [], HR: [], Physical: [], Management: [] };
  const resolveObjective = environment && createResolver(environment);
  const assetIds = new Set(environment?.assets.map(asset => asset.id));
  const canonicalAssetClasses = new Set(data.controls.flatMap(control =>
    control.objectives.flatMap(row => row.target_assets),
  ));
  const remoteMethods = environment?.remote_access_methods ?? [];
  const externalAccess = !!environment && !level1 && hasExternalAccessSignals(environment);
  const remoteAccessApplicability = new Map<string, string>();
  if (!level1) {
    if (remoteMethods.length || externalAccess) remoteAccessApplicability.set(
      '3.1.12[a]', 'The environment lists remote access methods or has cloud, service provider, or external flow indicators.',
    );
    if (remoteMethods.some(method => method.audience !== 'non_privileged')) remoteAccessApplicability.set(
      '3.1.15[a]', 'The remote access inventory includes methods for privileged users.',
    );
    if (remoteMethods.some(method => method.maintenance)) remoteAccessApplicability.set(
      '3.7.5[a]', 'The remote access inventory includes methods used for nonlocal maintenance.',
    );
  }
  warnings.push(...remoteAccessSuiteWarnings(remoteMethods));

  const findings = environment && !level1 ? advisories(environment,workspace) : [];
  for (const f of findings) {
    if (groupByStakeholder) agenda[f.stakeholder].push({ code:f.id, asset_id:f.asset, message:f.question });
  }
  if (environment && !level1) {
    const management: Issue[] = [...pendingContracts(environment), ...validationIssues(environment), ...flowIssues(environment)];
    if (externalAccess && !remoteMethods.length) management.push({
      code: 'uninventoried_remote_access',
      file: 'environment.yaml',
      message: 'Inventory permitted external-network remote access methods under remote_access_methods, including applicable SaaS workloads, VPN or ZTNA, RMM or EDR, cloud admin portals, vendor support, and VDI or mobile access.',
    });
    gaps.push(...management);
    if (groupByStakeholder) agenda.Management.push(...management);
    for (const issue of poamIssues(environment)) (issue.error ? errors : warnings).push(issue);
    for (const p of environment.poams ?? []) {
      if (!data.controls.some(c => c.id === p.control_id)) errors.push({code:'poam_control', message:'Unknown control ' + p.control_id});
      for (const path of p.closure_evidence) if (!evidenceFile(workspace,path))
        errors.push({code:'closure_evidence',path,message:'Missing POA&M closure evidence for ' + p.control_id});
    }
  }
  const providerGaps = new Map<string, Issue & { objective_ids: string[] }>();
  if (environment && !level1) {
    const scopeIssues = assetScopeIssues(environment, controls);
    gaps.push(...scopeIssues);
    if (groupByStakeholder) agenda.IT.push(...scopeIssues);
  }

  for (const { control, state } of controls) {
    const file = controlFile(control);
    for (const objective of control.objectives) {
      const id = objective.objective_id;
      const row = state.objectives[id];
      const base = { file, objective_id: id };
      function gap(issue: Issue, contact = stakeholder(objective), addToAgenda = true) {
        const entry = { ...base, ...issue };
        gaps.push(entry);
        if (groupByStakeholder && addToAgenda) agenda[contact].push(entry);
      }

      const notApplicable = isNotApplicable(row);
      const applicability = remoteAccessApplicability.get(id);
      if (applicability && notApplicable) gap({
        code: 'remote_access_false_na',
        message: `${applicability} Review the N/A designation for ${id}.`,
      }, 'IT');

      const resolved = resolveObjective?.(objective);
      const missingOdp = row.odp_required && unresolvedOdp(row.odp_value);
      const missingMechanism = !notApplicable && !row.mechanism.trim();
      const combine = missingOdp && missingMechanism;
      const contact = stakeholder(objective);
      if (missingOdp) {
        gap({ code: 'unresolved_odp', message: `What has the organization defined for this parameter: ${objective.odp_parameter}?` },
          contact, !combine);
      }
      if (missingMechanism) {
        gap({ code: 'missing_mechanism', message: `How is this requirement met? ${objective.objective_text}` }, contact, !combine);
      }
      if (objective.pptdf.includes('Technology') && !notApplicable
        && resolved?.supporting_only && row.mechanism.trim() === resolved.mechanism) {
        gap({
          code: 'supporting_mechanism_only',
          message: `Only supporting mechanism(s) matched (${row.mechanism}); no enforcing mechanism is modeled. How is this requirement enforced? ${objective.objective_text}`,
        }, contact);
      }
      if (groupByStakeholder && combine) agenda[contact].push({
        ...base,
        code: 'unresolved_odp_and_missing_mechanism',
        message: `What value has the organization set for “${objective.odp_parameter},” and how is it applied? ${objective.objective_text}`,
      });

      if (environment) {
        const stale = new Set([
          ...row.target_assets.filter(asset => !assetIds.has(asset) && !canonicalAssetClasses.has(asset)),
          ...row.exceptions.map(exception => exception.asset_id).filter(asset => !assetIds.has(asset)),
        ]);
        for (const asset of stale) errors.push({
          ...base, code: 'stale_asset_reference', asset_id: asset,
          message: `Asset "${asset}" is missing from environment.yaml. Run poamslayer sync.`,
        });
      }

      const requiredExceptions = resolved?.exceptions ?? [];
      for (const expected of requiredExceptions) {
        const matching = row.exceptions.filter(exception => exception.asset_id === expected.asset_id);
        const sameAsset = requiredExceptions.filter(exception => exception.asset_id === expected.asset_id);
        const expectedKey = exceptionKey(expected);
        const documented = sameAsset.length === 1
          ? matching
          : matching.filter(exception => exceptionKey(exception) === expectedKey);
        if (documented.some(exception => exception.mechanism.trim())) continue;
        gap({
          code: documented.length ? 'undocumented_exception' : 'missing_exception',
          asset_id: expected.asset_id,
          message: `What separate mechanism covers ${expected.asset_id}? ${expected.reason}.`,
        }, 'IT');
      }

      if (environment && !level1) for (const message of crmIssues(environment, row, workspace)) {
        const key = JSON.stringify([row.provider_ref, message]);
        const issue = providerGaps.get(key) ?? {
          code: 'crm', provider_ref: row.provider_ref, message, objective_ids: [] as string[],
        };
        issue.objective_ids.push(id);
        providerGaps.set(key, issue);
      }
      for (const issue of evidenceIssues(id,row,workspace)) {
        gap(issue,stakeholder(objective));
        if (strictEvidence && ['contradictory','missing','future_date'].includes(issue.code)) errors.push({ ...base, ...issue });
      }
      for (const evidence of row.evidence) {
        if (evidenceFile(workspace, evidence.path)) continue;
        (strictEvidence ? errors : warnings).push({
          ...base, code: 'broken_evidence', path: evidence.path,
          message: 'Evidence must resolve to an existing file inside the workspace.',
        });
      }
      for (const message of pitfalls(id, row)) warnings.push({ ...base, code: 'c3pao_pitfall', message });
    }
  }

  gaps.push(...providerGaps.values());
  if (groupByStakeholder) agenda.Management.push(...providerGaps.values());
  return {
    workspace,
    completeness: {
      control_files: controls.length,
      objectives: controls.reduce((total, { state }) => total + Object.keys(state.objectives).length, 0),
      expected_control_files: expected.length,
      expected_objectives: expected.reduce((total, control) => total + control.objectives.length, 0),
    },
    errors, warnings, gaps, findings,
    sprs: integrityErrors.length || level1 ? null : calculateSprs(controls, environment?.cui_encryption),
    ...(groupByStakeholder && { stakeholder_agenda: agenda }),
  };
}
