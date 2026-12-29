import type { Dataset, Objective } from './data.js';
import { createResolver } from './resolver.js';
import { check, type Issue } from './check.js';
import { isClosedObjective, isNotApplicable } from './domain.js';
import { evidenceFile, loadWorkspace } from './workspace-read.js';

type Selection = {
  objective?: string; control?: string; family?: string; asset?: string;
  scopeOnly?: boolean; gate?: boolean; level?: string; strictEvidence?: boolean; groupBy?: string;
};

const artifacts = {
  Process: 'Written policy, procedure or decision record',
  Technology: 'Live configuration or test result',
  People: 'Personnel or training record',
  Facility: 'Physical inspection or access record',
  Data: 'Data sample or flow record',
};

function artifact(row: Objective) {
  return row.pptdf.map(kind => artifacts[kind]).join(' / ');
}

const boundaryCodes = new Set(['missing_risk_policy', 'missing_ssp_asset', 'missing_boundary_separation',
  'flow_conflict', 'stale_asset_reference', 'uninventoried_remote_access', 'invalid_workspace', 'unexpected_control']);

export function verify(data: Dataset, dir: string, options: Selection, next = false) {
  const { objective, control, family, asset, scopeOnly, gate } = options;
  const selected = !!(objective || control || family || asset);
  if (scopeOnly && selected) throw new Error('--scope-only cannot be combined with unit filters.');
  const level1 = options.level === '1';
  const loaded = loadWorkspace(data, dir);
  const audit = check(data, dir, !!options.strictEvidence, options.groupBy === 'stakeholder', level1, loaded);
  if (!selected && !scopeOnly && !gate && !next) return audit;

  const allIssues = [...audit.errors, ...audit.gaps, ...audit.warnings];
  const boundary = allIssues.filter(i => boundaryCodes.has(i.code));
  if (loaded.environment && (scopeOnly || next || (gate && !selected))) {
    const resolve = createResolver(loaded.environment);
    const drift = loaded.controls.some(({ control, state }) => control.objectives.some(o => {
      const expected = resolve(o).target_assets;
      const actual = state.objectives[o.objective_id].target_assets;
      return expected.length !== actual.length || expected.some(id => !actual.includes(id));
    }));
    if (drift) boundary.push({ code:'scope_drift', message:'Objective targets differ from the graph. Preview sync with --dry-run.' });
  }
  if (loaded.environment && !loaded.environment.assets.length)
    boundary.push({ code:'empty_inventory', message:'Record the asset inventory and sync the workspace.' });
  if (!selected && !scopeOnly) audit.gaps.push(...boundary.filter(i => !allIssues.includes(i)));
  const command = 'poamslayer check --gate' + (level1 ? ' --level 1' : '');
  if (next && boundary.length) return { kind:'scope', blockers:boundary, command:command + ' --scope-only' };

  const rows = loaded.controls.flatMap(({ control: c, state }) => {
    if (scopeOnly || (level1 && !c.level1) || (control && control !== c.id && control !== c.cmmcId)
      || (family && family !== c.family && family.toUpperCase() !== c.cmmcId.split('.')[0])) return [];
    return c.objectives.flatMap(o => {
      const id = o.objective_id;
      const row = state.objectives[id];
      if (objective && objective !== id && objective !== c.cmmcId + id.slice(c.id.length)) return [];
      if (asset && !row.target_assets.includes(asset) && !row.exceptions.some(e => e.asset_id === asset)) return [];
      return [{ c, o, row, id }];
    });
  });
  if (selected && !rows.length && !loaded.errors.length) throw new Error('No objectives match the selected scope.');
  const ids = new Set(rows.map(r => r.id));
  const controls = new Set(rows.map(r => r.c.id));
  const relevant = (i: Issue) => scopeOnly ? boundary.includes(i) : !selected ||
    !!(i.objective_id && ids.has(i.objective_id)) || i.objective_ids?.some(id => ids.has(id))
    || (i.control_id && controls.has(i.control_id)) || (asset && i.asset_id === asset)
    || i.code === 'invalid_workspace' || i.code === 'unexpected_control';
  const errors = audit.errors.filter(relevant);
  const warnings = audit.warnings.filter(relevant);
  const gaps = scopeOnly ? boundary.filter(i => !errors.includes(i)) : audit.gaps.filter(relevant);
  if (audit.stakeholder_agenda) for (const issues of Object.values(audit.stakeholder_agenda))
    issues.splice(0, issues.length, ...issues.filter(relevant));

  const scoredOpen = new Set([...(audit.sprs?.poam_eligible ?? []), ...(audit.sprs?.poam_ineligible ?? [])]
    .flatMap(item => item.open_objectives));
  const units = rows.map(({ c, o, row, id }) => {
    const blockers = allIssues.filter(i => i.objective_id === id || i.objective_ids?.includes(id) || i.control_id === c.id);
    function block(code: string, message: string) { blockers.push({ code, message, objective_id:id }); }
    if (!isClosedObjective(row) || scoredOpen.has(id)) block('open_objective', 'Record the verified implementation or applicability decision.');
    if (!isNotApplicable(row)) {
      if (!row.evidence.some(e => evidenceFile(dir, e.path))) block('no_evidence', 'Link an existing evidence file.');
      if (row.exceptions.some(e => !e.mechanism.trim() || e.status === 'planned'))
        block('open_exception', 'Document and close outstanding asset exceptions.');
    }
    return { objective_id:id, artifact:artifact(o), verdict:blockers.length ? 'red' : 'green', blockers };
  });
  if (next) {
    const pending = rows.map((r, index) => ({ ...r, unit:units[index] })).filter(r => r.unit.blockers.length);
    pending.sort((a,b) => Number(a.c.poamEligible === true) - Number(b.c.poamEligible === true)
      || (b.c.sprsPoints ?? 0) - (a.c.sprsPoints ?? 0)
      || a.c.id.localeCompare(b.c.id, 'en', { numeric:true })
      || Number(b.o.pptdf.includes('Process')) - Number(a.o.pptdf.includes('Process')));
    if (!pending.length) {
      const remaining = allIssues.filter(i => !i.objective_id && !i.objective_ids);
      return remaining.length ? { kind:'workspace', blockers:remaining, command } : { kind:'complete', blockers:[] };
    }
    const { unit, id, o, c } = pending[0];
    return { kind:'objective', ...unit, objective_text:o.objective_text, guidance:c.guidance.howToMeetIt[0],
      command:command + " --objective '" + id + "'" };
  }
  const red = errors.length || warnings.length || gaps.length || units.some(u => u.blockers.length);
  return { ...audit, errors, warnings, gaps, sprs: selected || scopeOnly ? null : audit.sprs,
    completeness: { ...audit.completeness, control_files:controls.size, objectives:rows.length },
    ...(gate && { verdict:red ? 'red' : 'green', units }) };
}
