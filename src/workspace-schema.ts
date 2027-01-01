import { allocationSchema } from './allocation.js';
import { authoritySchema } from './authority-schema.js';
import { checkBook, remediationSchema } from './remediation.js';
import { assessmentSchema, contextError } from './assessment.js';
import { assuranceSchema } from './assurance-schema.js';
import { topologySchema } from './topology.js';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { componentCategorySchema, objectiveId, objectives, requirementId, requirements, text, uniqueList } from './data.js';

const parentRequirement = new Map(objectives.map(o => [o.objective_id, o.requirement_id]));
const knownRequirements = new Set(requirements.map(r => r.requirement_id));
const objectiveRef = objectiveId.refine(id => parentRequirement.has(id), 'Unknown objective ID');
const requirementRef = requirementId.refine(id => knownRequirements.has(id), 'Unknown requirement ID');

export const componentSchema = z.strictObject({
  component_id: text,
  name: text.optional(),
  type: text,
  categories: uniqueList(componentCategorySchema, 0),
  scope_category: z.enum(['cui', 'spa', 'crma', 'specialized', 'out_of_scope']).optional(),
});

// Portable workspace-relative paths only. Check resolved symlink targets separately.
const attachment = text.regex(/^(?!\/|[A-Za-z][A-Za-z0-9+.-]*:)(?!(?:.*\/)?\.\.(?:\/|$))[^\\\u0000-\u001f]+$/,
  'Expected a relative file path inside the workspace');

export const evidenceSchema = z.strictObject({
  evidence_id: text,
  description: text,
  path: attachment.optional(),
  collected_at: z.iso.date().optional(),
});

const method = z.enum(['Test', 'Interview', 'Examine']);
const review = { scope: text.optional(), reviewer: text.optional() };
export const evidenceLinkSchema = z.discriminatedUnion('status', [
  z.strictObject({ ...review, status: z.literal('missing'), needed: text }),
  z.strictObject({ ...review, status: z.literal('verified'), evidence_id: text, assessment_method: method }),
  z.strictObject({
    ...review,
    status: z.enum(['collected', 'partial', 'stale', 'contradictory']),
    evidence_id: text,
    assessment_method: method.optional(),
  }),
]);

const reviews = z.array(evidenceLinkSchema);
export const implementationStatus = z.enum(['not_assessed', 'planned', 'implemented']);
export const implementationSchema = z.discriminatedUnion('applicability', [
  z.strictObject({
    objective_id: objectiveRef,
    applicability: z.literal('undetermined'),
  }),
  z.strictObject({
    objective_id: objectiveRef,
    applicability: z.literal('not_applicable'),
    applicability_rationale: text,
    evidence: reviews.optional(),
  }),
  z.strictObject({
    objective_id: objectiveRef,
    applicability: z.literal('applicable'),
    applicability_rationale: text.optional(),
    status: implementationStatus,
    allocations: z.array(allocationSchema).min(1).optional(),
    responsibility: z.enum(['osc', 'shared', 'inherited']).optional(),
    conformity_statement: text.optional(),
    component_ids: uniqueList(text, 0),
    evidence: reviews,
  }),
]);

export const planSchema = z.strictObject({
  requirement_id: requirementRef,
  objective_ids: uniqueList(objectiveRef, 0).optional(),
  root_cause: text,
  milestones: z.array(text).min(1),
  owner: text,
  resources: text,
  target_date: z.iso.date(),
  conditional_status_date: z.iso.date().optional(),
  closed_at: z.iso.date().optional(),
  closure_evidence: uniqueList(text, 0),
}).superRefine((plan, ctx) => {
  plan.objective_ids?.forEach((id, index) => {
    if (parentRequirement.get(id) !== plan.requirement_id) {
      ctx.addIssue({ code: 'custom', path: ['objective_ids', index], message: `${id} does not belong to ${plan.requirement_id}` });
    }
  });
  if (plan.closed_at && !plan.closure_evidence.length) {
    ctx.addIssue({ code: 'custom', path: ['closure_evidence'], message: 'A closed plan requires closure evidence' });
  }
}).meta({
  if: { required: ['closed_at'], properties: { closed_at: true } },
  then: { properties: { closure_evidence: { type: 'array', minItems: 1 } } },
});

export const workspaceInput = z.strictObject({
  history: z.array(z.strictObject({
    revision: z.number().int().positive(), topology: topologySchema.optional(),
    implementations: z.array(implementationSchema), assessments: z.array(assessmentSchema),
    remediation: z.array(remediationSchema),
  })).optional(),
  schema_version: z.literal(1),
  authority: authoritySchema.optional(),
  customer_name: text,
  boundary: text.optional(),
  topology: topologySchema.optional(),
  assurance: assuranceSchema.optional(),
  assessments: z.array(assessmentSchema).optional(),
  remediation: z.array(remediationSchema).optional(),
  components: z.array(componentSchema),
  evidence: z.array(evidenceSchema),
  implementations: z.array(implementationSchema),
  poams: z.array(planSchema),
  assessment_type: z.enum(['l1_self', 'l2_self', 'l2_c3pao']).optional(),
});
export const workspaceSchema = workspaceInput.superRefine((workspace, ctx) => {
  function error(path: (string | number)[], message: string) {
    ctx.addIssue({ code: 'custom', path, message });
  }

  function indexBy<K extends string, T extends Record<K, string>>(collection: string, rows: T[], key: K) {
    const index = new Map<string, T>();
    rows.forEach((row, i) => {
      if (index.has(row[key])) error([collection, i, key], `Duplicate ${key}: ${row[key]}`);
      index.set(row[key], row);
    });
    return index;
  }

  const components = indexBy('components', workspace.components, 'component_id');
  workspace.topology?.stacks.forEach((stack, i) => {
    stack.component_ids.forEach((id, j) => {
      if (!components.has(id)) error(['topology', 'stacks', i, 'component_ids', j], 'Unknown component ID: ' + id);
    });
  });
  const evidence = indexBy('evidence', workspace.evidence, 'evidence_id');
  workspace.assurance?.requirements.forEach((request, i) => {
    if (request.coverage) {
      const inputs = new Set<string>(Object.values(request.inputs));
      for (const id of request.coverage.artifact_ids) {
        const item = workspace.assurance?.artifacts.find(a => a.artifact_id === id);
        if (!item || !inputs.delete(item.evidence_id)) {
          error(['assurance', 'requirements', i, 'coverage'], 'Unexpected coverage artifact: ' + id);
        }
      }
      if (inputs.size) error(['assurance', 'requirements', i, 'coverage'], 'Review every input artifact');
    }
    for (const [role, id] of Object.entries(request.inputs)) {
      if (!evidence.has(id)) error(['assurance', 'requirements', i, 'inputs', role], 'Unknown evidence ID: ' + id);
    }
  });
  workspace.assurance?.artifacts.forEach((item, i) => {
    if (!evidence.has(item.evidence_id)) error(['assurance', 'artifacts', i], 'Unknown evidence ID: ' + item.evidence_id);
  });
  indexBy('assessments', workspace.assessments ?? [], 'assessment_id');
  indexBy('remediation', workspace.remediation ?? [], 'assessment_id');
  workspace.remediation?.forEach((book, i) => checkBook(workspace, book, message => error(['remediation', i], message)));
  workspace.assessments?.forEach((draft, i) => {
    const message = contextError(workspace, draft);
    if (message) error(['assessments', i], message);
  });
  indexBy('implementations', workspace.implementations, 'objective_id');
  indexBy('poams', workspace.poams, 'requirement_id');

  workspace.implementations.forEach((impl, i) => {
    if (impl.applicability === 'undetermined') return;
    if (impl.applicability === 'applicable') {
      impl.component_ids.forEach((id, j) => {
        if (!components.has(id)) error(['implementations', i, 'component_ids', j], `Unknown component ID: ${id}`);
      });
    }
    impl.evidence?.forEach((link, j) => {
      if (link.status !== 'missing' && !evidence.has(link.evidence_id)) {
        error(['implementations', i, 'evidence', j, 'evidence_id'], `Unknown evidence ID: ${link.evidence_id}`);
      }
    });
  });

  if (workspace.assessment_type === 'l1_self' && workspace.poams.length) {
    error(['poams'], 'Level 1 self-assessments require an empty POA&M list');
  }
  workspace.poams.forEach((plan, i) => {
    plan.closure_evidence.forEach((id, j) => {
      if (!evidence.has(id)) error(['poams', i, 'closure_evidence', j], `Unknown evidence ID: ${id}`);
    });
    if (plan.closed_at && plan.closure_evidence.length && !plan.closure_evidence.some(id => evidence.get(id)?.path)) {
      error(['poams', i, 'closure_evidence'], 'A closed plan requires at least one evidence file');
    }
  });
}).meta({
  if: { required: ['assessment_type'], properties: { assessment_type: { const: 'l1_self' } } },
  then: { properties: { poams: { type: 'array', maxItems: 0 } } },
});

export type Workspace = z.infer<typeof workspaceSchema>;

export function validateFiles(workspace: Workspace, dir: string): void {
  const root = realpathSync(dir);
  for (const { evidence_id, path } of workspace.evidence) {
    if (!path) continue;
    const label = `Evidence ${evidence_id} (${path})`;
    let target: string;
    try {
      target = realpathSync(resolve(root, path));
    } catch {
      throw new Error(`${label}: missing or inaccessible file`);
    }
    const child = relative(root, target);
    if (isAbsolute(child) || child === '..' || child.startsWith(`..${sep}`)) {
      throw new Error(`${label}: file resolves outside the workspace`);
    }
    if (child === '.authority.json' || /^workspace\.yaml(?:\.tmp)?$/i.test(child)) {
      throw new Error(`${label}: workspace metadata cannot be an evidence attachment`);
    }
    if (/^\.poamslayer-[a-f0-9]{64}\.artifact$/i.test(child)) {
      throw new Error(label + ': managed snapshot cannot be an attachment');
    }
    if (!statSync(target).isFile()) throw new Error(`${label}: expected a regular file`);
  }
}
