import { policySchema, writerSchema } from './authority-schema.js';
import { remediationSchema } from './remediation.js';
import { assessmentSchema } from './assessment.js';
import { artifactSchema, requestSchema, runSchema } from './assurance-schema.js';
import { topologySchema } from './topology.js';
import { capabilitySchema, elementTypeSchema } from './capabilities.js';
import { camRowSchema } from './cam.js';
import { z } from 'zod';
import { citationSchema, definitionSchema, objectiveSchema, requirementSchema } from './data.js';
import {
  componentSchema, evidenceSchema, evidenceLinkSchema, implementationSchema, planSchema, workspaceSchema,
} from './workspace-schema.js';

export const schemas = {
  requirement: requirementSchema.safeExtend({ objectives: z.array(objectiveSchema).optional() }),
  objective: objectiveSchema,
  definition: definitionSchema,
  citation: citationSchema,
  workspace: workspaceSchema,
  component: componentSchema,
  implementation: implementationSchema,
  evidence: evidenceSchema,
  'evidence-link': evidenceLinkSchema,
  poam: planSchema,
  'cam-row': camRowSchema,
  capability: capabilitySchema,
  'element-type': elementTypeSchema,
  topology: topologySchema,
  'evidence-requirement': requestSchema,
  artifact: artifactSchema,
  validation: runSchema,
  assessment: assessmentSchema,
  remediation: remediationSchema,
  policy: policySchema,
  writer: writerSchema,
};

export function schema(name?: string) {
  if (!name) return { schemas: Object.keys(schemas) };
  if (!Object.hasOwn(schemas, name)) throw new Error(`Unknown schema: ${name}`);
  return z.toJSONSchema(schemas[name as keyof typeof schemas], { io: 'input', target: 'draft-2020-12' });
}
