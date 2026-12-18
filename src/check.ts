import { resolve } from 'node:path';
import type { Dataset, Objective } from './data.js';
import { sspBoundaryObjective } from './scope.js';
import { createResolver } from './resolver.js';
import { controlFile, evidenceFile, loadWorkspace, type WorkspaceControl } from './workspace-read.js';
import type { ObjectiveState } from './workspace-schema.js';

const closedStatuses = new Set(['implemented', 'inherited', 'na']);

export function calculateSprs(controls: WorkspaceControl[]) {
  const open = controls.flatMap(({ control, state }) => {
    const objectives = Object.entries(state.objectives)
      .filter(([, objective]) => !closedStatuses.has(objective.status)).map(([id]) => id);
    return objectives.length ? [{
      control_id: control.id,
      cmmc_id: control.cmmcId,
      title: control.title,
      deduction: control.sprsPoints ?? 0,
      eligibility: control.poamEligible,
      open_objectives: objectives,
    }] : [];
  });
  const deductions = open.reduce((total, control) => total + control.deduction, 0);
  return {
    score: 110 - deductions,
    deductions,
    poam_eligible: open.filter(control => control.eligibility === true),
    poam_ineligible: open.filter(control => control.eligibility !== true),
  };
}

function unresolvedOdp(value: string) {
  const normalized = value.trim().toLowerCase().replace(/^[\s"'([{]+|[\s"')\]}.!?]+$/g, '');
  return /^(?:|t\.?b\.?[dar]|todo|to be (?:determined|defined|decided|confirmed|provided)|pending|unknown|unspecified|undefined|not (?:set|defined|specified|applicable|available)|n\s*\/?\s*a|none|placeholder|defined (?:time ?frame|period|interval|by (?:the )?organization)|(?:as (?:defined|specified) (?:in|by)|per|see) (?:the )?(?:\w+[ -])*?(?:policy|procedure|sop))$/.test(normalized)
    || /^[-–—?]+$/.test(normalized);
}

type Issue = { code: string; message: string; file?: string; objective_id?: string; asset_id?: string; path?: string };
type Stakeholder = 'IT' | 'HR' | 'Physical' | 'Management';

function stakeholder(objective: Objective): Stakeholder {
  if (objective.family === '3.10' || objective.pptdf.includes('Facility')) return 'Physical';
  if (objective.family === '3.9' || objective.family === '3.2') return 'HR';
  if (objective.pptdf.includes('Technology')) return 'IT';
  return 'Management';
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
  if ((state.status === 'na' || state.responsibility === 'na') && !state.narrative.trim()) {
    results.push('Document why this objective is not applicable to the system boundary.');
  }
  return results;
}

export function check(data: Dataset, dir: string, strictEvidence: boolean, groupByStakeholder: boolean) {
  const workspace = resolve(dir);
  const { environment, controls, errors: integrityErrors } = loadWorkspace(data, workspace);
  const errors: Issue[] = [...integrityErrors];
  const warnings: Issue[] = [];
  const gaps: Issue[] = [];
  const agenda: Record<Stakeholder, Issue[]> = { IT: [], HR: [], Physical: [], Management: [] };
  const resolveObjective = environment && createResolver(environment);
  const assetIds = new Set(environment?.assets.map(asset => asset.id));
  const canonicalAssetClasses = new Set(data.controls.flatMap(control =>
    control.objectives.flatMap(row => row.target_assets),
  ));

  const ssp = controls.find(({ state }) => Object.hasOwn(state.objectives, sspBoundaryObjective));
  for (const asset of environment?.assets ?? []) {
    const base = { file: 'environment.yaml', asset_id: asset.id };
    const scopeIssues: Issue[] = [];
    if (asset.scope_category === 'crma' || asset.scope_category === 'specialized') {
      if (!asset.risk_policy?.trim()) scopeIssues.push({
        ...base, code: 'missing_risk_policy',
        message: `Which contractor risk-based policy or procedure governs ${asset.id}?`,
      });
      if (ssp && !ssp.state.objectives[sspBoundaryObjective].target_assets.includes(asset.id)) scopeIssues.push({
        ...base, file: controlFile(ssp.control), objective_id: sspBoundaryObjective,
        code: 'missing_ssp_asset', message: `Include ${asset.id} and its treatment in the SSP boundary.`,
      });
    }
    if (asset.scope_category === 'out_of_scope' && !asset.separation?.trim()) scopeIssues.push({
      ...base, code: 'missing_boundary_separation',
      message: `How is ${asset.id} physically or logically separated from CUI assets?`,
    });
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

      const missingOdp = row.odp_required && unresolvedOdp(row.odp_value);
      const missingMechanism = row.status !== 'na' && row.responsibility !== 'na' && !row.mechanism.trim();
      const combine = missingOdp && missingMechanism;
      const contact = stakeholder(objective);
      if (missingOdp) {
        gap({ code: 'unresolved_odp', message: `What has the organization defined for this parameter: ${objective.odp_parameter}?` },
          contact, !combine);
      }
      if (missingMechanism) {
        gap({ code: 'missing_mechanism', message: `How is this requirement met? ${objective.objective_text}` }, contact, !combine);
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

      const requiredExceptions = resolveObjective?.(objective).exceptions ?? [];
      for (const expected of requiredExceptions) {
        const matching = row.exceptions.filter(exception => exception.asset_id === expected.asset_id);
        const sameAsset = requiredExceptions.filter(exception => exception.asset_id === expected.asset_id);
        const reason = expected.reason.match(/\(([^()]+)\)$/)?.[1] ?? expected.reason;
        const documented = sameAsset.length === 1 ? matching : matching.filter(exception => exception.reason.includes(reason));
        if (documented.some(exception => exception.mechanism.trim())) continue;
        gap({
          code: documented.length ? 'undocumented_exception' : 'missing_exception',
          asset_id: expected.asset_id,
          message: `What separate mechanism covers ${expected.asset_id}? ${expected.reason}.`,
        }, 'IT');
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

  return {
    workspace,
    completeness: {
      control_files: controls.length,
      objectives: controls.reduce((total, { state }) => total + Object.keys(state.objectives).length, 0),
      expected_control_files: data.controls.length,
      expected_objectives: data.controls.reduce((total, control) => total + control.objectives.length, 0),
    },
    errors, warnings, gaps,
    sprs: integrityErrors.length ? null : calculateSprs(controls),
    ...(groupByStakeholder && { stakeholder_agenda: agenda }),
  };
}
