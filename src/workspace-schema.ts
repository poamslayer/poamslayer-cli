import { validationFields, validateProviderFields, evidence, registers } from './registers.js';
import { z } from 'zod';
import { controlId, objectiveId, pptdf, text } from './data.js';
import {
  categoriesByDependency,
  componentCategorySchema,
  dependencies,
  responsibilities,
  statusResponsibilityError,
  type Dependency,
} from './domain.js';
import { scopeCategories, specializedTypes } from './scope.js';

export { dependencies, type Dependency };

// Publish the same local implications as the runtime diagnostics. Cross-record
// identity and graph checks still require the complete workspace.
function requires(key: string, field: string, ...values: string[]) {
  return { [key]: { required: [field], properties: { [field]: { enum: values } } } };
}
const providerRules = {
  ...requires('marketplace_id', 'fedramp_status', 'authorized'),
  ...requires('boe_reviewed_at', 'fedramp_status', 'equivalency_boe'),
  ...requires('boe_3pao', 'fedramp_status', 'equivalency_boe'),
  ...requires('boe_parts', 'fedramp_status', 'equivalency_boe'),
  cmvp_status: {
    if: { properties: { cmvp_status: { enum: ['missing', 'historical'] } } },
    then: { properties: { fips_mode_verified: { not: { const: true } } } },
  },
};

const plane = z.strictObject({
  scope_category: z.enum(['spa', 'cui']).default('spa'),
  ...validationFields,
  crm_path: text.optional(), crm_version: text.optional(), crm_reviewed_at: z.iso.date().optional(),
  product: text,
  instance: text.optional(),
  categories: z.array(componentCategorySchema).min(1),
}).meta({ dependentSchemas: providerRules });

const asset = z.strictObject({
  ...validationFields,
  id: text,
  scope_category: z.enum(Object.keys(scopeCategories) as (keyof typeof scopeCategories)[]).default('cui'),
  specialized_type: z.enum(Object.keys(specializedTypes) as (keyof typeof specializedTypes)[]).optional(),
  risk_policy: z.string().optional(),
  separation: z.string().optional(),
  type: text,
  name: text.optional(),
  description: text.optional(),
  count: z.int().positive().optional(),
  auth_via: text.optional(),
  managed_by: text.optional(),
  protected_by: text.optional(),
  logs_to: text.optional(),
  app_rbac: z.enum(['local', 'idp']).optional(),
  has_internal_storage: z.boolean().optional(),
}).meta({ dependentSchemas: {
  ...providerRules,
  ...requires('specialized_type', 'scope_category', 'specialized'),
  ...requires('risk_policy', 'scope_category', 'specialized', 'crma'),
  ...requires('separation', 'scope_category', 'out_of_scope'),
  scope_category: {
    if: { properties: { scope_category: { const: 'out_of_scope' } } },
    then: { properties: Object.fromEntries([...Object.keys(dependencies), 'app_rbac'].map(k => [k, false])) },
  },
} });

export const environmentSchema = z.strictObject({
  ...registers,
  schema_version: z.literal(1),
  customer: z.strictObject({
    name: text,
    boundary: text,
    preset: text.optional(),
  }),
  control_planes: z.record(text, plane),
  assets: z.array(asset),
}).superRefine(({ assets, control_planes }, context) => {
  for (const [planeId, entry] of Object.entries(control_planes)) {
    validateProviderFields(entry, ['control_planes', planeId], context);
  }
  const ids = new Set<string>();
  for (const [index, asset] of assets.entries()) {
    validateProviderFields(asset, ['assets', index], context);
    if (Object.hasOwn(control_planes, asset.id)) {
      context.addIssue({ code: 'custom', path: ['assets', index, 'id'], message: 'Asset ID conflicts with control plane ' + asset.id });
    }
    if (ids.has(asset.id)) {
      context.addIssue({ code: 'custom', path: ['assets', index, 'id'], message: `Duplicate asset ID "${asset.id}"` });
    }
    ids.add(asset.id);
    if (asset.specialized_type !== undefined && asset.scope_category !== 'specialized') {
      context.addIssue({
        code: 'custom', path: ['assets', index, 'specialized_type'],
        message: 'specialized_type requires scope_category: specialized',
      });
    }
    if (asset.risk_policy !== undefined && asset.scope_category !== 'crma' && asset.scope_category !== 'specialized') {
      context.addIssue({
        code: 'custom', path: ['assets', index, 'risk_policy'],
        message: 'risk_policy applies only to crma or specialized assets',
      });
    }
    if (asset.separation !== undefined && asset.scope_category !== 'out_of_scope') {
      context.addIssue({
        code: 'custom', path: ['assets', index, 'separation'],
        message: 'separation applies only to out_of_scope assets',
      });
    }
    if (asset.app_rbac !== undefined && asset.scope_category === 'out_of_scope') {
      context.addIssue({
        code: 'custom', path: ['assets', index, 'app_rbac'],
        message: 'app_rbac cannot be set on out_of_scope assets',
      });
    }
    for (const dependency of Object.keys(dependencies) as Dependency[]) {
      const reference = asset[dependency];
      if (reference === undefined) continue;
      if (asset.scope_category === 'out_of_scope') {
        context.addIssue({
          code: 'custom',
          path: ['assets', index, dependency],
          message: `${dependency} cannot be set on out_of_scope assets`,
        });
        continue;
      }
      if (reference === dependencies[dependency]) continue;
      if (!Object.hasOwn(control_planes, reference)) {
        context.addIssue({
          code: 'custom',
          path: ['assets', index, dependency],
          message: `Unknown control plane "${reference}"`,
        });
      } else if (!control_planes[reference].categories.some(category => categoriesByDependency[dependency].includes(category))) {
        context.addIssue({ code: 'custom', path: ['assets', index, dependency],
          message: `Plane "${reference}" has no category compatible with ${dependency}` });
      }
    }
  }
});

const status = z.enum(['implemented', 'planned', 'inherited', 'shared', 'na']);

const responsibility = z.enum(['osc', 'shared', 'inherited', 'na']);
export const derivedFieldsSchema = z.strictObject({ mechanism: z.string(), responsibility });

const objectiveStateBaseSchema = z.strictObject({
  pptdf,
  responsibility: z.union([responsibility, z.literal('')]),
  auto_derived: derivedFieldsSchema.optional(),
  status,
  odp_required: z.boolean(),
  odp_value: z.string(),
  mechanism: z.string(),
  owner: z.string(),
  operator: z.string(),
  target_assets: z.array(text),
  narrative: z.string(),
  provider_ref: text.optional(), provider_responsibility: text.optional(), customer_responsibility: text.optional(),
  evidence: z.array(evidence),
  exceptions: z.array(z.strictObject({
    asset_id: text,
    key: text.optional(),
    reason: text,
    mechanism: z.string(),
    status,
  })),
});

export const objectiveStateSchema = objectiveStateBaseSchema.superRefine((row, context) => {
  if (!row.odp_required && row.odp_value !== '')
    context.addIssue({ code: 'custom', path: ['odp_value'], message: 'odp_value must be empty when odp_required is false.' });
  const message = statusResponsibilityError(row.status, row.responsibility);
  if (message) {
    context.addIssue({ code: 'custom', path: ['status'], message });
  }
 }).meta({
  anyOf: Object.entries(responsibilities).map(([status, allowed]) => ({
    properties: { status: { const: status }, responsibility: { enum: allowed } },
  })),
  if: { properties: { odp_required: { const: false } } },
  then: { properties: { odp_value: { const: '' } } },
});

const objectiveStates = z.record(objectiveId, objectiveStateSchema).refine(
  objectives => Object.keys(objectives).length > 0, 'Expected at least one objective',
).meta({ minProperties: 1 });

export const objectivePatchSchema = objectiveStateBaseSchema.omit({ pptdf: true, odp_required: true, auto_derived: true })
  .extend({ responsibility }).partial();
export const objectiveSetSchema = z.union([
  objectivePatchSchema,
  z.record(objectiveId, objectivePatchSchema),
]);

const batchUpdates = z.array(objectivePatchSchema.extend({
  objective_id: text.regex(/^(?:[A-Z]{2}\.L2-)?3\.\d+\.\d+\[[a-z]\]$/i),
}).refine(update => Object.keys(update).length > 1, 'Provide at least one objective field to update').meta({ minProperties: 2 })).min(1);

export const objectiveSetBatchSchema = z.union([batchUpdates, z.strictObject({ updates: batchUpdates })]);

export const controlSchema = z.strictObject({
  control_id: controlId,
  cmmc_id: z.string().regex(/^(?:AC|AT|AU|CM|IA|IR|MA|MP|PS|PE|RA|CA|SC|SI)\.L2-3\.\d+\.\d+$/),
  title: text,
  objectives: objectiveStates,
}).refine(control => control.cmmc_id.endsWith('-' + control.control_id) &&
  Object.keys(control.objectives).every(id => id.startsWith(control.control_id + '[')),
'Objective and CMMC IDs must belong to the control');

export type Environment = z.infer<typeof environmentSchema>;
export type ControlState = z.infer<typeof controlSchema>;
export type ObjectiveState = z.infer<typeof objectiveStateSchema>;
