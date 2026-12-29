import { supplements } from './reports.js';
import { evidenceIssues, evidenceStatus } from './assessment.js';
import { dirname, relative, sep } from 'node:path';
import { calculateSprs, isNotApplicable } from './domain.js';
import { evidenceFile } from './workspace-read.js';
import type { WorkspaceControl } from './workspace-read.js';
import { dependencies, type Dependency, type Environment, type ObjectiveState } from './workspace-schema.js';
import { scopeCategories, specializedTypes } from './scope.js';

export type Cell = string | { text: string; link?: string }[];
export type Block =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; headers: string[]; rows: Cell[][]; widths?: number[] };

export type DocumentContent = { title: string; customer: string; blocks: Block[] };

function heading(level: 2 | 3 | 4, text: string): Block {
  return { kind: 'heading', level, text };
}

function paragraph(text: string): Block {
  return { kind: 'paragraph', text };
}

function table(headers: string[], rows: Cell[][], widths?: number[]): Block {
  return { kind: 'table', headers, rows, widths };
}

export function families(controls: WorkspaceControl[]) {
  const grouped = new Map<string, WorkspaceControl[]>();
  for (const entry of controls) {
    const name = entry.control.familyName;
    if (!grouped.has(name)) grouped.set(name, []);
    grouped.get(name)!.push(entry);
  }
  return grouped;
}

const display = (text?: string) => text?.trim() ? text : 'Not documented';

export function planeTable(environment: Environment) {
  return table(['Plane', 'Product', 'Instance', 'Categories', 'FedRAMP status'], Object.entries(environment.control_planes)
    .map(([id, plane]) => [id, plane.product, plane.instance ?? '—', plane.categories.join(', '), plane.fedramp_status ?? '—']),
  [1, 1.6, 1.6, 2, 1.4]);
}

const scopeTableTitle = 'CMMC Level 2 Asset Categorization Table (32 CFR § 170.19)';

function assetScopeTable(environment: Environment) {
  const labels: Record<Dependency, string> = {
    auth_via: 'Authentication',
    managed_by: 'Management',
    protected_by: 'Protection',
    logs_to: 'Logging',
  };
  const category = (key: keyof typeof scopeCategories) => `${scopeCategories[key].name} (${key})`;
  const planes = Object.entries(environment.control_planes).map(([id, plane]) => [
    [id, plane.product, plane.instance].filter(Boolean).join('\n'),
    category(plane.scope_category),
    'Control plane',
    '—',
    [plane.categories.join(', '), plane.fedramp_status].filter(Boolean).join('\n'),
  ]);
  const assets = environment.assets.map(asset => {
    const links = (Object.keys(dependencies) as Dependency[]).flatMap(dependency =>
      asset[dependency] ? [`${labels[dependency]}: ${asset[dependency]}`] : [],
    );
    if (asset.app_rbac) links.push(`Application RBAC: ${asset.app_rbac}`);
    const notes = [
      asset.risk_policy?.trim() && `Risk policy: ${asset.risk_policy.trim()}`,
      asset.separation?.trim() && `Separation: ${asset.separation.trim()}`,
    ].filter(Boolean);
    return [
      [asset.id, asset.name, asset.description].filter(Boolean).join('\n'),
      category(asset.scope_category),
      [asset.count?.toString(), asset.specialized_type ? specializedTypes[asset.specialized_type] : asset.type].filter(Boolean).join('\n'),
      links.join('\n') || '—',
      notes.join('\n') || '—',
    ];
  });
  return table(['Asset or Control Plane', 'Scope Category', 'Count / Subtype', 'Control-Plane Links', 'Notes'],
    [...planes, ...assets], [1.65, 1.5, 0.95, 1.5, 1.9]);
}

function stripRoleTags(text: string) {
  return text.replace(/[ \t]*\([ESI](?:\s*\/\s*[ESI])*\)/g, '').trim();
}

function implementationStatement(record: ObjectiveState) {
  const narrative = stripRoleTags(record.narrative);
  if (!narrative) return 'Implementation Status: Open / Pending discovery';
  if (isNotApplicable(record)) return `Applicability Rationale: ${narrative}`;
  const label = record.status === 'planned' || record.status === 'shared'
    ? 'Planned Implementation Statement' : 'Implementation Statement';
  return `${label}: ${narrative}`;
}

export function ssp(environment: Environment, controls: WorkspaceControl[]): DocumentContent {
  const sprs = calculateSprs(controls, environment.cui_encryption, environment.mfa_coverage);
  const objectives = controls.reduce((total, { control }) => total + control.objectives.length, 0);

  const blocks: Block[] = [
    heading(2, 'Executive Overview'),
    paragraph(`This target-state System Security Plan documents the CMMC Level 2 implementation for ${environment.customer.name} across ${controls.length} controls and ${objectives} assessment objectives.`),
    heading(2, 'System Boundary'),
    paragraph(environment.customer.boundary),
    heading(2, scopeTableTitle),
    assetScopeTable(environment),
    ...supplements(environment,controls),
    ...(environment.remote_access_methods?.length ? [
      heading(2, 'Permitted Remote Access Methods'),
      table(['ID', 'Name', 'Category', 'Audience', 'Access Point (3.1.14)', 'Encryption (3.1.13)', 'Nonlocal Maintenance (3.7.5)'],
        environment.remote_access_methods.map(method => [
          method.id, method.name, method.category, method.audience, method.access_point, method.encryption,
          method.maintenance ? 'Yes' : 'No',
        ]), [1.1, 1.4, 1, 1.1, 1.4, 1.1, 1.1]),
    ] : []),
    heading(2, 'SPRS Summary'),
    table(['Score', 'Deductions', 'POA&M-eligible Open Controls', 'Other Open Controls'],
      [[String(sprs.score), String(sprs.deductions), String(sprs.poam_eligible.length), String(sprs.poam_ineligible.length)]]),
  ];
  for (const [family, entries] of families(controls)) {
    blocks.push(heading(2, family));
    for (const { control, state } of entries) {
      blocks.push(heading(3, `${control.cmmcId} · ${state.title}`), paragraph(control.description));
      for (const row of control.objectives) {
        const record = state.objectives[row.objective_id];
        blocks.push(
          heading(4, row.objective_id),
          paragraph(row.objective_text),
          paragraph(`Status: ${record.status} | Responsibility: ${record.responsibility} | PPTDF: ${record.pptdf.join(', ')}`),
          paragraph(`Owner: ${display(record.owner)} | Operator: ${display(record.operator)} | Target assets: ${record.target_assets.join(', ') || 'Not documented'}`),
          paragraph(`Mechanism: ${display(stripRoleTags(record.mechanism))}`),
          ...(record.odp_required ? [paragraph(`ODP — ${row.odp_parameter}: ${display(record.odp_value)}`)] : []),
          paragraph(implementationStatement(record)),
        );
        if (record.exceptions.length) {
          blocks.push(table(['Asset Exception', 'Reason', 'Mechanism', 'Status'],
            record.exceptions.map(item => [item.asset_id, item.reason, display(stripRoleTags(item.mechanism)), item.status]), [1, 2, 2, 1]));
        }
      }
    }
  }

  return { title: 'Target-State System Security Plan', customer: environment.customer.name, blocks };
}

export function evidenceMatrix(
  environment: Environment, controls: WorkspaceControl[], workspace: string, output: string,
): DocumentContent {
  const blocks: Block[] = [paragraph(environment.customer.boundary)];
  for (const [family, entries] of families(controls)) {
    blocks.push(heading(2, family), table(
      ['Objective', 'Status', 'Responsibility', 'Conformity Summary', 'Evidence'],
      entries.flatMap(({ control, state }) => control.objectives.map(row => {
        const record = state.objectives[row.objective_id];
        const evidence = record.evidence.map(item => {
          const file = evidenceFile(workspace, item.path);
          const link = file && relative(dirname(output), file).split(sep).map(encodeURIComponent).join('/');
          return { text: `${file ? 'Exists' : 'Missing'} — ${item.path} — ${item.description} — ${[evidenceStatus(item),item.evidence_type,item.scope,item.collected_at,item.reviewer,item.test_outcome].filter(Boolean).join(" · ")}`, link };
        });
        for (const issue of evidenceIssues(record)) evidence.push({text:issue.message,link:undefined});
        return [row.objective_id, record.status, record.responsibility, display(record.narrative), evidence.length ? evidence : 'No evidence linked'];
      })), [1.25, 1.1, 1.1, 2.8, 3.2],
    ));
  }
  return { title: 'Evidence Traceability Matrix', customer: environment.customer.name, blocks };
}

function priority(control: WorkspaceControl['control']) {
  if (control.sprsPoints === 5) return 0;
  if (control.sprsPoints === 3) return 1;
  return control.poamEligible !== true ? 2 : 3;
}

export function* buildPlanGroups(controls: WorkspaceControl[], environment: Environment) {
  const score = calculateSprs(controls, environment.cui_encryption, environment.mfa_coverage);
  const open = new Set([...score.poam_eligible, ...score.poam_ineligible].flatMap(c => c.open_objectives));
  const priorities = [
    '5-point controls', '3-point controls', 'Other controls with no or conditional POA&M eligibility', 'Remaining planned work',
  ];
  for (const [index, tier] of priorities.entries()) {
    const entries = controls.filter(({ control }) => priority(control) === index);
    for (const [family, members] of families(entries)) {
      const tasks = members.flatMap(({ control, state }) => [...control.objectives]
        .sort((a, b) => Number(b.pptdf.includes('Process')) - Number(a.pptdf.includes('Process')))
        .flatMap(row => {
        const record = state.objectives[row.objective_id];
        const common = {
          points: control.sprsPoints ?? 0,
          eligibility: typeof control.poamEligible === 'string' ? control.poamEligible : control.poamEligible ? 'Eligible' : 'Ineligible',
          owner: record.owner.trim() ? record.owner : 'Unassigned',
        };
        const tasks = [];
        if (isNotApplicable(record)) return [];
        if (open.has(row.objective_id)) tasks.push({
          ...common, target: row.objective_id, work: row.objective_text, mechanism: record.mechanism,
          parameter: record.odp_required ? row.odp_parameter : '', value: record.odp_required ? record.odp_value : '',
        });
        for (const item of record.exceptions) {
          if (item.status === 'planned') tasks.push({
            ...common, target: `${row.objective_id} · ${item.asset_id}`, work: item.reason,
            mechanism: item.mechanism, parameter: '', value: '',
          });
        }
        return tasks;
      }));
      if (tasks.length) yield { tier, family, tasks };
    }
  }
}

export function buildPlan(environment: Environment, controls: WorkspaceControl[]): DocumentContent {
  const blocks: Block[] = [];
  let previousTier;
  for (const { tier, family, tasks } of buildPlanGroups(controls, environment)) {
    if (tier !== previousTier) blocks.push(heading(2, tier));
    previousTier = tier;
    blocks.push(heading(3, family), table(
      ['Objective / Asset Exception', 'SPRS / POA&M', 'Owner', 'Work Required', 'Target Mechanism / Parameter'],
      tasks.map(task => [
        task.target, `${task.points} points\n${task.eligibility}`, task.owner, task.work,
        display(task.mechanism) + (task.parameter ? `\nODP: ${task.parameter} — ${display(task.value)}` : ''),
      ]), [1.5, 1.2, 1, 2.4, 2.2],
    ));
  }
  if (!blocks.length) blocks.push(paragraph('No objectives or asset exceptions are planned.'));
  return { title: 'Implementation Build Plan', customer: environment.customer.name, blocks };
}
