import { evidenceIssues, evidenceStatus } from './assessment.js';
import { buildPlanGroups } from './render-content.js';
import { registerRows } from './reports.js';
import { evidenceFile, type WorkspaceControl } from './workspace-read.js';
import type { Environment } from './workspace-schema.js';

type Value = string | number | boolean | null | undefined;

function field(value: Value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csv(headers: string[], rows: Value[][]) {
  return Buffer.from([headers, ...rows].map(row => row.map(field).join(',')).join('\r\n') + '\r\n');
}

export function renderCsv(target: string, env: Environment, controls: WorkspaceControl[], workspace: string) {
  switch (target) {
    case 'poam':
      return csv([
        'control_id', 'root_cause', 'milestones', 'owner', 'resources', 'conditional_status_date',
        'target_date', 'closed_at', 'closure_evidence', 'status', 'issues',
      ], registerRows(env).map(p => [
        p.control_id, p.root_cause, p.milestones.join('\n'), p.owner, p.resources, p.conditional_status_date,
        p.target_date, p.closed_at, p.closure_evidence.join('\n'), p.closed_at ? 'Closed' : 'Open', p.issues.join('\n'),
      ]));
    case 'build-plan':
      return csv([
        'priority_tier', 'family', 'target', 'sprs_points', 'poam_eligible', 'owner',
        'work_required', 'target_mechanism', 'odp_parameter', 'odp_value',
      ], Array.from(buildPlanGroups(controls)).flatMap(({ tier, family, tasks }) => tasks.map(task => [
        tier, family, task.target, task.points, task.eligibility, task.owner,
        task.work, task.mechanism, task.parameter, task.value,
      ])));
    case 'evidence-matrix':
      return csv([
        'family', 'control_id', 'objective_id', 'objective_text', 'status', 'responsibility', 'owner',
        'mechanism', 'odp_parameter', 'odp_value', 'evidence_paths', 'evidence_status', 'issues',
      ], controls.flatMap(({ control, state }) => control.objectives.map(row => {
        const item = state.objectives[row.objective_id];
        const statuses = item.evidence.map(e =>
          `${evidenceFile(workspace, e.path) ? 'Exists' : 'Missing'} — ${evidenceStatus(row.objective_id, e)}`);
        return [
          control.familyName, control.id, row.objective_id, row.objective_text, item.status, item.responsibility,
          item.owner, item.mechanism, row.odp_parameter, item.odp_value, item.evidence.map(e => e.path).join('\n'),
          statuses.join('\n') || 'No evidence linked',
          evidenceIssues(row.objective_id, item, workspace).map(issue => issue.message).join('\n'),
        ];
      })));
    case 'matrix':
      return csv([
        'family', 'control_id', 'cmmc_id', 'objective_id', 'objective_text', 'level1', 'sprs_points', 'poam_eligible',
        'pptdf', 'status', 'responsibility', 'owner', 'operator', 'mechanism', 'odp_parameter', 'odp_value',
        'target_assets', 'evidence_count', 'exception_count',
      ], controls.flatMap(({ control, state }) => control.objectives.map(row => {
        const item = state.objectives[row.objective_id];
        return [
          control.familyName, control.id, control.cmmcId, row.objective_id, row.objective_text, control.level1,
          control.sprsPoints, control.poamEligible, item.pptdf.join(', '), item.status, item.responsibility, item.owner,
          item.operator, item.mechanism, row.odp_parameter, item.odp_value, item.target_assets.join(', '),
          item.evidence.length, item.exceptions.length,
        ];
      })));
    default:
      throw new Error(`Unknown CSV target "${target}".`);
  }
}
