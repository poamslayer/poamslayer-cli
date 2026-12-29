import { readFileSync } from 'node:fs';
import { contract, contractInput, contractPatch } from './registers.js';
import { pendingContracts, readEnvironment, updateRegister } from './discovery.js';
import { impact } from './impact.js';
import { componentCategoryList, stakeholder } from './domain.js';
import { loadWorkspace } from './workspace-read.js';
import { findScenarios, getScenario, linkedScenarios, reference, scenario, scenarioList } from './scenarios.js';
import { z } from 'zod';
import type { OptionValues } from 'commander';
import { control, controlId, metadata, objective, objectiveId, pptdf, pptdfType, loadDataset, loadProfiles, roleSchema } from './data.js';
import { objectivePatchSchema, objectiveStateSchema, objectiveSetBatchSchema, objectiveSetSchema } from './workspace-schema.js';
import { get, schema, search } from './lookup.js';
import { isStackPreset, matchProducts, stack } from './stack.js';
import { context, definition, getDefinition, listDefinitions, listResult, withDefinitions } from './definitions.js';
import { scopeGuide } from './scope.js';
import { init, workspaceDirectory } from './workspace.js';
import { sync } from './sync.js';
import { setBatch, setObjective } from './set.js';
import { verify } from './verification.js';
import { render } from './render.js';
import { status } from './output.js';

type Flag = {
  syntax: `--${string}`;
  description: string;
  choices?: readonly string[];
  caseInsensitive?: boolean;
  repeat?: boolean;
  fallback?: string;
};

export const globals: Flag[] = [
  { syntax: '--pretty', description: 'Indent JSON output' },
  { syntax: '--dry-run', description: 'Preview changes without writing files' },
];

type Operation = {
  path: string;
  args: (`<${string}>` | `[${string}]`)[];
  summary: string;
  examples: string[];
  writes: boolean;
  flags: Flag[];
  output: z.ZodType;
  stdin?: Record<string, z.ZodType>;
  run: (args: string[], options: OptionValues, dryRun: boolean) => unknown;
};

const dir: Flag = { syntax: '--dir <path>', description: 'Workspace directory (auto-detected by default)' };
const str = z.string();
const count = z.number().int().nonnegative();
const strings = z.array(str);
const jsonSchema = z.object({ $schema: str }).catchall(z.unknown());
const category = z.strictObject({ name: str, in_scope: z.boolean(), definition: str, documentation: strings, assessment: str });
const scoreRow = z.strictObject({
  control_id: controlId, cmmc_id: str, title: str, deduction: count,
  eligibility: z.union([str, z.boolean()]), open_objectives: strings,
});
const sprs = z.strictObject({
  score: z.int(), blocking_controls: strings, conditional_eligible: z.boolean(), below_threshold: z.boolean(),
  deductions: count, poam_eligible: z.array(scoreRow), poam_ineligible: z.array(scoreRow),
});
const preview = { dry_run: z.boolean() };
const guidance = control.shape.guidance.optional();
const finding = z.strictObject({
  code: str, message: str, control_id: str.optional(), objective_id: str.optional(), objective_ids: strings.optional(),
  file: str.optional(), path: str.optional(), asset_id: str.optional(), provider_ref: str.optional(),
  severity: str.optional(), error: z.boolean().optional(),
});
const verdict = z.enum(['red', 'green']);
const unit = z.strictObject({ objective_id: objectiveId, artifact: str, verdict, blockers: z.array(finding) });
const operationInfo = z.object({
  path: str, action: str, identifier: str.nullable(), summary: str, writes: z.boolean(), flags: strings, examples: strings,
});

function fields(value: string, names: string[], flag: string) {
  const parts = value.split('::');
  if (parts.length !== names.length) throw new Error(`--${flag} expects ${names.join('::')}.`);
  return Object.fromEntries(names.map((name, index) => [name, parts[index].trim()]));
}

function edit([id]: string[], options: OptionValues, dryRun: boolean) {
  const { dir, batch, stdin, odp, targetAssets, evidence, exception, ...rest } = options;
  const patch = {
    ...rest,
    ...(odp !== undefined && { odp_value: odp }),
    ...(targetAssets !== undefined && { target_assets: targetAssets === '' ? [] : targetAssets.split(',') }),
    ...(evidence && { evidence: evidence.map((value: string) => fields(value, ['path', 'description'], 'evidence')) }),
    ...(exception && {
      exceptions: exception.map((value: string) => fields(value, ['asset_id', 'reason', 'mechanism', 'status'], 'exception')),
    }),
  };
  if (batch) {
    if (!stdin || id !== undefined || Object.keys(patch).length) {
      throw new Error('Use objectives edit --batch --stdin without an objective ID or field flags.');
    }
    return setBatch(loadDataset(), workspaceDirectory(dir), dryRun);
  }
  if (id === undefined) throw new Error('Provide an objective ID or use --batch --stdin.');
  return setObjective(loadDataset(), id, workspaceDirectory(dir), patch, !!stdin, dryRun);
}

const level: Flag = { syntax:'--level <level>', choices:['1','2'], description:'Select Level 1 or the complete Level 2 dataset' };
const stakeholders = ['IT','HR','Physical','Management'] as const;
const dataset = loadDataset();
const categories = [...componentCategoryList].sort();
const families = [...new Set(dataset.controls.flatMap(c => [c.family, c.cmmcId.split('.')[0]]))];
const family: Flag = { syntax:'--family <family>', choices:families, caseInsensitive:true, description:'Control family, e.g. 3.1 or AC' };
const filters: Flag[] = [level, dir, family,
  { syntax:'--poam-eligible <true|false>', choices:['true','false'], caseInsensitive:true, description:'Match explicit POA&M eligibility' },
  { syntax:'--sprs-points <1|3|5>', choices:['1','3','5'], description:'Control SPRS weight' },
  { syntax:'--category <category>', choices:categories, caseInsensitive:true, description:'Operational role category' },
  { syntax:'--asset <id>', description:'Workspace target asset' },
  { syntax:'--stakeholder <name>', choices:stakeholders, description:'Discovery contact' },
  { syntax:'--pptdf <type>', choices:pptdfType.options, caseInsensitive:true, description:'Assessment object type (People, Process, Technology, Data, Facility)' },
  { syntax:'--odp', description:'Only include objectives requiring an organization-defined parameter (ODP)' },
];
const scoring = { sprs_points: metadata.shape.sprsPoints, poam_eligible: metadata.shape.poamEligible };
const stackRow = z.object({
  objective_id: objectiveId, control_title: str, objective_text: str, stakeholder: z.enum(stakeholders), pptdf,
});
const stackGaps = z.object({
  uncovered_technology: z.array(objectiveId),
  uncovered_technology_details: z.array(stackRow.extend(scoring)),
  required_odps: z.array(z.object({ objective_id: objectiveId, odp_parameter: str })),
  summary: z.object({
    products: count, covered_objectives: count, by_role: z.partialRecord(roleSchema, count),
    uncovered_technology: count, required_odps: count,
  }),
});
const stackCoverage = stackGaps.extend({
  products: z.array(z.object({ product: str, categories: strings })),
  covered: z.partialRecord(roleSchema, z.array(objectiveId)),
  objectives: z.array(stackRow.extend({ matches: z.array(z.object({ product: str, category: str, role: roleSchema })) })),
});
const objectiveListRow = z.object({
  ...scoring,
  objective_id: objectiveId,
  objective_text: str,
  stakeholder: z.enum(stakeholders),
  level1: str.nullable(),
  pptdf,
  odp_required: z.boolean(),
  odp_parameter: str.optional(),
});
function normalizePptdf(value: unknown) {
  if (value === undefined) return undefined;
  const raw = String(value);
  const matched = pptdfType.options.find(choice => choice.toLowerCase() === raw.toLowerCase());
  if (!matched) throw new Error(`Invalid --pptdf "${raw}". Allowed choices are ${pptdfType.options.join(', ')}.`);
  return matched;
}
function selected(options: OptionValues) {
  const data = dataset;
  const pptdfFilter = normalizePptdf(options.pptdf);
  const targets = new Set<string>();
  if (options.asset) {
    const { controls, errors } = loadWorkspace(data,workspaceDirectory(options.dir));
    if (errors.length) throw new Error(errors[0].message);
    for (const { state } of controls) for (const [id,row] of Object.entries(state.objectives))
      if (row.target_assets.includes(options.asset)) targets.add(id);
  }
  return { controls:data.controls.filter(c => (options.level !== '1' || c.level1) &&
    (!options.poamEligible || c.poamEligible === (options.poamEligible === 'true')) &&
    (!options.sprsPoints || c.sprsPoints === Number(options.sprsPoints)) &&
    (!options.family || [c.family,c.cmmcId.split('.')[0]].includes(options.family))).map(c => ({
      ...c, objectives:c.objectives.filter(o => (!options.asset || targets.has(o.objective_id)) &&
        (!options.category || Object.hasOwn(o.roles, options.category)) &&
        (!options.stakeholder || stakeholder(o) === options.stakeholder) &&
        (!pptdfFilter || o.pptdf.includes(pptdfFilter)) &&
        (!options.odp || o.odp_required)),
    })).filter(c => c.objectives.length) };
}
const linked = { guidance, scenarios: z.array(reference).optional(), definitions: z.array(context).optional() };

export const catalog: Operation[] = [
  {
    path:'workspace diff', args:['<from>','[to]'], flags:[dir], summary:'Trace Git revisions to retests and SSP impact',
    examples:['workspace diff HEAD~1 HEAD'], writes:false, output:z.strictObject({
      base:str, head:str, asset_ids:strings, plane_ids:strings, classification:str, action:str,
      affected:z.array(z.strictObject({objective_id:str,evidence:strings,ssp_statement:str,retest:str})),
    }),
    run:([from,to],o) => impact(loadDataset(),workspaceDirectory(o.dir),from,to ?? 'HEAD'),
  },
  {
    path:'contracts list', args:[], flags:[dir], summary:'List contract determinations',
    examples:['contracts list'], writes:false, output:z.object({contracts:z.array(contract)}),
    run:(_,o) => ({contracts:readEnvironment(workspaceDirectory(o.dir)).contracts ?? []}),
  },
  {
    path:'contracts validate', args:[], flags:[dir], summary:'Validate determinations and identify pending decisions',
    examples:['contracts validate'], writes:false, output:z.object({pending:z.array(finding)}),
    run:(_,o) => ({pending:pendingContracts(readEnvironment(workspaceDirectory(o.dir)))}),
  },
  ...['contracts add','contracts edit'].map((path): Operation => ({
    path, args:['<id>'], flags:[dir,{syntax:'--stdin',description:'Read a JSON object from stdin'}],
    summary:'Write a contract determination',
    examples:[path + ' example --stdin --dry-run'], writes:true,
    stdin:{ record:path === 'contracts add' ? contractInput : contractPatch },
    output:z.strictObject({ ...preview, before:contract.optional(), after:contract }),
    run:([id],o,dry) => {
      if (!o.stdin) throw new Error('Supply a JSON record with --stdin.');
      return updateRegister(workspaceDirectory(o.dir),'contracts',
        id,JSON.parse(readFileSync(0,'utf8')),dry,path === 'contracts add');
    },
  })),
  {
    path:'objectives list', args:[], flags:[...filters, { syntax:'--guidance', description:'Include guidance once per matched control' }],
    summary:'Filter objectives by scope, stakeholder, PPTDF, category, scoring, or ODP requirements, with optional control guidance',
    examples:[
      'objectives list --level 1',
      'objectives list --poam-eligible false --sprs-points 5',
      'objectives list --family AC --guidance',
      'objectives list --pptdf Process --stakeholder HR',
      'objectives list --pptdf Process --odp',
    ],
    writes:false, output:z.object({
      results:z.array(objectiveListRow),
      guidance:z.record(controlId, control.shape.guidance.extend({ title:str })).optional(),
    }),
    run:(_,o) => {
      const { controls } = selected(o);
      const results = controls.flatMap(c => c.objectives.map(row => ({
        objective_id:row.objective_id,
        objective_text:row.objective_text,
        stakeholder:stakeholder(row),
        level1:c.level1,
        sprs_points:c.sprsPoints,
        poam_eligible:c.poamEligible,
        pptdf:row.pptdf,
        odp_required:row.odp_required,
        ...(row.odp_required && { odp_parameter:row.odp_parameter }),
      })));
      if (!o.guidance) return { results };
      return { results, guidance:Object.fromEntries(controls.map(c => [c.id, { title:c.title, ...c.guidance }])) };
    },
  },
  {
    path: 'scenarios list', args: [], summary: 'List practitioner scenarios by family, control or objective',
    examples: ['scenarios list --family MP', "scenarios list --objective '3.5.3[a]'"],
    writes: false, flags: [family, { syntax:'--objective <id>', description:'Control or objective ID' }], output: scenarioList,
    run: (_, { family, objective }) => {
      if (objective === undefined && !family) return findScenarios();
      const row = objective === undefined ? undefined : get(dataset, objective, false);
      const rows = row ? ('objectives' in row ? row.objectives : [row]) : dataset.controls.flatMap(c => c.objectives);
      const ids = rows.filter(o => !family || family === o.family || family === o.cmmc_id.split('.')[0]);
      return findScenarios(undefined, new Set(ids.map(o => o.objective_id)));
    },
  },
  {
    path: 'scenarios get', args: ['<slug>'], summary: 'Inspect questions and acceptable proof',
    examples: ['scenarios get erp-generated-cui-boundary'], writes: false, flags: [], output: scenario,
    run: ([slug]) => getScenario(slug),
  },
  {
    path: 'scenarios search', args: ['<query>'], summary: 'Search scenarios by topic or objective',
    examples: ['scenarios search "printer"'], writes: false, flags: [], output: scenarioList,
    run: ([query]) => findScenarios(query),
  },
  {
    path: 'definitions list', args: [], summary: 'List annotated terms and brief definitions',
    examples: ['definitions list'], writes: false, flags: [], output: listResult,
    run: () => listDefinitions(),
  },
  {
    path: 'definitions get', args: ['<slug>'], summary: 'Read source text, citations, examples and discovery questions',
    examples: ['definitions get remote-access'], writes: false, flags: [], output: definition,
    run: ([slug]) => getDefinition(slug),
  },
  {
    path: 'definitions search', args: ['<query>'], summary: 'Search terms, aliases and practitioner guidance',
    examples: ['definitions search "remote access"'], writes: false, flags: [], output: listResult,
    run: ([query]) => listDefinitions(query),
  },
  {
    path: 'objectives search', args: ['<query>'], summary: 'Search objectives and guidance',
    examples: ['objectives search "session lock" --limit 3'], writes: false,
    flags: [...filters, { syntax: '--limit <n>', description: 'Maximum results', fallback: '10' }],
    output: z.object({ query: str, total: count, results: z.array(objective.safeExtend({ score: count })) }),
    run: ([query], o) => search(selected(o), query, /^\d+$/.test(o.limit) ? Number(o.limit) : NaN),
  },
  {
    path: 'objectives get', args: ['<id>'], summary: 'Look up a control or objective',
    examples: ["objectives get '3.1.12[b]' --guidance"], writes: false,
    flags: [level, { syntax: '--guidance', description: 'Include practitioner guidance' }],
    output: z.union([
      z.object({ ...control.shape, ...linked }),
      z.object({ ...metadata.shape, ...objective.shape, ...linked }),
    ]),
    run: ([id], o) => {
      const { guidance } = o;
      const row = withDefinitions(get(selected(o), id, !!guidance));
      return guidance ? { ...row, scenarios: linkedScenarios(row) } : row;
    },
  },
  {
    path: 'objectives edit', args: ['[objective-id]'], summary: 'Update one objective or a batch of objectives',
    examples: ["objectives edit '3.1.10[a]' --odp '15 minutes' --dry-run", 'objectives edit --batch --stdin --dry-run'],
    writes: true, stdin: { single: objectiveSetSchema, batch: objectiveSetBatchSchema },
    flags: [
      dir,
      { syntax: '--batch', description: 'Apply a batch of patches with --stdin' },
      { syntax: '--stdin', description: 'Read JSON patches from standard input' },
      { syntax: '--odp <value>', description: 'Organization-defined parameter value' },
      { syntax: '--mechanism <text>', description: 'Implementation mechanism' },
      { syntax: '--owner <text>', description: 'Control owner' },
      { syntax: '--operator <text>', description: 'Control operator' },
      { syntax: '--status <status>', description: 'Implementation status', choices: objectiveStateSchema.shape.status.options },
      { syntax: '--responsibility <type>', description: 'Implementation responsibility', choices: objectivePatchSchema.shape.responsibility.unwrap().options },
      { syntax: '--narrative <text>', description: 'Conformity narrative' },
      { syntax: '--target-assets <csv>', description: 'Comma-separated asset list' },
      { syntax: '--evidence <path::description>', description: 'Evidence link (repeatable)', repeat: true },
      { syntax: '--exception <asset_id::reason::mechanism::status>', description: 'Asset exception (repeatable)', repeat: true },
    ],
    output: z.union([
      z.object({ ...preview, file: str, objective_id: str, before: objectiveStateSchema, after: objectiveStateSchema }),
      z.object({ ...preview, file: str, objective_id: str, bytes: count }),
      z.object({ ...preview, updated_objectives: count, updated_files: count, files: z.array(z.strictObject({
        file: str, objectives: z.array(z.strictObject({ objective_id: str, before: objectiveStateSchema, after: objectiveStateSchema })),
      })).optional() }),
    ]),
    run: edit,
  },
  {
    path: 'stack inspect', args: ['[products...]'], summary: 'Inspect product coverage',
    examples: ['stack inspect --preset m365-gcch --gaps'], writes: false,
    flags: [
      { syntax: '--preset <name>', description: 'Use a named stack preset' },
      { syntax: '--gaps', description: 'Show only technology gaps, required ODPs and summary' },
      { syntax: '--role <role>', description: 'Show matches with this role', choices: roleSchema.options },
    ],
    output: z.union([stackCoverage, stackGaps]),
    run: (products, { preset, role, gaps }) => {
      const result = stack(dataset, matchProducts(loadProfiles(), products, preset), role);
      return gaps ? stackGaps.parse(result) : result;
    },
  },
  {
    path: 'scope guide', args: [], summary: 'Show the CMMC Level 2 asset categorization guide',
    examples: ['scope guide'], writes: false, flags: [],
    output: z.object({ title: str, authority: str, source: str, categories: z.record(str, category), specialized_types: z.record(str, str), discovery_questions: strings }),
    run: () => scopeGuide,
  },
  {
    path: 'init', args: ['<client>'], summary: 'Create a client workspace',
    examples: ['init "Acme Precision" --dry-run'], writes: true,
    flags: [
      { syntax: '--stack <preset|products>', description: 'Named preset or list of products', fallback: 'm365-gcch' },
      { syntax: '--dir <path>', description: 'Workspace directory' },
      { syntax: '--git', description: 'Initialize Git when scaffolding into an existing directory' },
      { syntax: '--sample', description: 'Include example machine-shop assets' },
    ],
    output: z.object({ ...preview, workspace: str, git: str, environment_file: str, agent_files: strings, control_files: count,
      objectives: count, evidence_folders: count, exceptions: count, control_directories: strings, evidence_directories: strings }),
    run: ([client], { stack, dir, git, sample }, dryRun) => {
      const selection = stack.trim().toLowerCase();
      const preset = isStackPreset(selection) ? selection : undefined;
      const products = matchProducts(loadProfiles(), preset ? [] : [stack], preset);
      return init(loadDataset(), products, { client, dir, git, preset, sample: !!sample, dryRun });
    },
  },
  {
    path: 'sync', args: [], summary: 'Reconcile control files with the current workspace asset graph',
    examples: ['sync --dry-run'], writes: true, flags: [dir],
    output: z.object({ ...preview, updated_files: count, added_exceptions: count, removed_stale_exceptions: count, updated_targets: count }),
    run: (_, { dir }, dryRun) => sync(loadDataset(), workspaceDirectory(dir), dryRun),
  },
  {
    path: 'next', args: [], summary: 'Find the first unresolved boundary or objective check',
    examples: ['next'], writes: false, flags: [dir, level],
    output: z.union([
      z.strictObject({ kind:z.enum(['scope', 'workspace']), command:str, blockers:z.array(finding) }),
      unit.extend({ kind:z.literal('objective'), objective_text:str, guidance:str, command:str }),
      z.strictObject({ kind:z.literal('complete'), blockers:z.array(finding) }),
    ]),
    run: (_, options) => verify(loadDataset(), workspaceDirectory(options.dir), options, true),
  },
  {
    path: 'check', args: [], summary: 'Validate and audit a workspace',
    examples: ['check --group-by stakeholder'], writes: false,
    flags: [
      dir, level, family,
      { syntax: '--objective <id>', description: 'Limit the audit to one objective' },
      { syntax: '--control <id>', description: 'Limit the audit to one control' },
      { syntax: '--asset <id>', description: 'Limit the audit to objectives targeting this asset' },
      { syntax: '--scope-only', description: 'Check the scope and asset graph' },
      { syntax: '--gate', description: 'Fail on unresolved units or missing proof' },
      { syntax: '--group-by <group>', description: 'Include a grouped discovery agenda', choices: ['stakeholder'] },
      { syntax: '--strict-evidence', description: 'Treat invalid evidence links as errors' },
    ],
    output: z.object({ workspace: str, completeness: z.strictObject({ control_files:count, objectives:count, expected_control_files:count, expected_objectives:count }), errors: z.array(finding), warnings: z.array(finding),
      gaps: z.array(finding), sprs: sprs.nullable(), verdict:verdict.optional(), units:z.array(unit).optional(),
      stakeholder_agenda: z.strictObject({ IT:z.array(finding), HR:z.array(finding), Physical:z.array(finding), Management:z.array(finding) }).optional() }),
    run: (_, options) => {
      const result = verify(loadDataset(), workspaceDirectory(options.dir), options);
      if ('errors' in result && (result.errors.length || ('verdict' in result && result.verdict === 'red'))) {
        status(result.errors.length ? `error: Workspace audit found ${result.errors.length} error(s).` : 'error: Verification gate is red.');
        process.exitCode = 1;
      }
      return result;
    },
  },
  {
    path: 'render', args: ['<target>'], summary: 'Generate assessment documents (ssp, evidence-matrix, matrix, build-plan, poam, flows, scorecard, readiness)',
    examples: ['render ssp --format md --dry-run'], writes: true,
    flags: [
      dir,
      { syntax: '--format <format>', description: 'Output format (md, html, docx, pdf, mmd, csv)' },
      { syntax: '--out <path>', description: 'Override the output file path' },
    ],
    output: z.object({ ...preview, target: str, format: str, path: str, counts: z.strictObject({
      families:count, controls:count, objectives:count, assets:count, control_planes:count, evidence:count,
      missing_evidence:count, exceptions:count, planned_objectives:count, planned_exceptions:count,
    }), bytes: count.optional() }),
    run: ([target], options, dryRun) => render(loadDataset(), target, { ...options, dir: workspaceDirectory(options.dir), dryRun }),
  },
  {
    path: 'cli search', args: ['<query>'], summary: 'Find commands by path, description, flag, or example',
    examples: ['cli search "evidence"'], writes: false, flags: [],
    output: z.object({ query: str, results: z.array(operationInfo) }),
    run: ([query]) => {
      const terms = query.trim().toLowerCase().split(/\s+/);
      const results = catalog.map(describe).filter(op => {
        const content = [op.path, op.summary, ...op.flags, ...op.examples].join(' ').toLowerCase();
        return terms.every(term => content.includes(term));
      });
      return { query, results };
    },
  },
  {
    path: 'schema', args: ['[resource]', '[action]'], summary: 'Show a data schema or command input and output schemas',
    examples: ['schema objectives get', 'schema environment'], writes: false, flags: [{ syntax:'--metadata', description:'Show environment category and dependency tables' }],
    output: z.union([
      operationInfo.extend({ input: jsonSchema, output: jsonSchema, stdin: z.record(str, jsonSchema).optional() }),
      z.object({ schemas: strings }),
      jsonSchema,
      z.strictObject({
        dependency_categories: z.record(str, z.strictObject({ categories: strings, examples: z.record(str, strings), exception_value: str })),
        workspace_categories: strings, component_categories: strings, asset_kinds: z.record(str, strings),
        scope_categories: z.record(str, category),
      }),
    ]),
    run: ([resource, action], options) => {
      const path = [resource, action].filter(Boolean).join(' ');
      const op = catalog.find(entry => entry.path === path);
      if (op) return operationSchema(op);
      if (action) throw new Error(`Unknown operation "${path}".`);
      return schema(resource, options.metadata);
    },
  },
];

function describe(op: Operation) {
  const parts = op.path.split(' ');
  return {
    path: op.path, action: parts.at(-1)!, identifier: op.args[0]?.slice(1, -1).replace('...', '') ?? null,
    summary: op.summary, writes: op.writes, flags: op.flags.map(flag => flag.syntax), examples: op.examples,
  };
}

export function operationSchema(op: Operation) {
  const fields: Record<string, z.ZodType> = {};
  for (const arg of op.args) {
    const value = arg.includes('...') ? strings : str;
    fields[arg.slice(1, -1).replace('...', '')] = arg.startsWith('<') ? value : value.optional();
  }
  for (const flag of [...globals, ...op.flags]) {
    const [key, parameter] = flag.syntax.slice(2).split(' ');
    const value: z.ZodType = flag.choices ? z.enum(flag.choices) : flag.repeat ? strings : parameter ? str : z.boolean();
    fields[key] = (flag.fallback ? value.default(flag.fallback) : value).describe(flag.description).optional();
  }
  return {
    ...describe(op),
    input: z.toJSONSchema(z.strictObject(fields), { io: 'input' }),
    output: z.toJSONSchema(op.output),
    ...(op.stdin && { stdin: Object.fromEntries(Object.entries(op.stdin).map(([mode, value]) =>
      [mode, z.toJSONSchema(value, { io: 'input' })])) }),
  };
}
