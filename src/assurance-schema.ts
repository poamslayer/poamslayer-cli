import { coverageSchema } from './coverage.js';
import { z } from 'zod';
import { objectiveId, objectives, text, uniqueList } from './data.js';

const request = {
  coverage: coverageSchema.optional(), request_id: text, question: text, scope: text,
  max_age_days: z.number().int().positive().optional(),
};
export const requestSchema = z.discriminatedUnion('validator', [
  z.strictObject({ ...request, objective_id: objectiveId.refine(id => objectives.some(o => o.objective_id === id), 'Unknown objective'),
    validator: z.literal('nonempty'), inputs: z.strictObject({ file: text }) }),
  z.strictObject({ ...request, objective_id: z.literal('3.9.1[a]'), validator: z.literal('screening-order'),
    inputs: z.strictObject({ roster: text, grants: text, screenings: text }) }),
]).refine(r => new Set(Object.values(r.inputs)).size === Object.keys(r.inputs).length, 'Use distinct evidence IDs');

const timestamp = z.string().refine(v => z.iso.datetime().safeParse(v).success, 'Expected UTC timestamp');
export const artifactSchema = z.strictObject({
  artifact_id: text, evidence_id: text, source: text, captured_at: timestamp,
  collected_at: z.iso.date().optional(), sha256: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().nonnegative(),
});
export const runSchema = z.strictObject({
  run_id: text, evaluated_at: timestamp, validator_version: z.literal(1),
  request: requestSchema, artifact_ids: uniqueList(text, 0),
  result: z.enum(['pass', 'fail', 'inconclusive', 'error']),
  reasons: z.array(text),
  observations: z.array(z.strictObject({
    subject: text, outcome: z.enum(['before', 'late', 'missing_grant', 'missing_screening', 'order_unknown', 'outside_roster']),
  })),
});
export const assuranceSchema = z.strictObject({
  requirements: z.array(requestSchema), artifacts: z.array(artifactSchema), runs: z.array(runSchema),
}).superRefine((a, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: 'custom', message });
  for (const ids of [a.requirements.map(r => r.request_id), a.artifacts.map(r => r.artifact_id), a.runs.map(r => r.run_id)]) {
    if (new Set(ids).size !== ids.length) error('Duplicate assurance record ID');
  }
  const artifacts = new Map(a.artifacts.map(item => [item.artifact_id, item]));
  for (const run of a.runs) {
    const remaining = new Set<string>(Object.values(run.request.inputs));
    for (const id of run.artifact_ids) {
      const item = artifacts.get(id);
      if (!item || !remaining.delete(item.evidence_id)) error('Unexpected artifact: ' + id);
    }
    if (remaining.size && run.result === 'pass') error('Pass requires all inputs');
  }
});
export type Assurance = z.infer<typeof assuranceSchema>;
export type Artifact = z.infer<typeof artifactSchema>;
export type Run = z.infer<typeof runSchema>;
export type Outcome = Pick<Run, 'result' | 'reasons' | 'observations'>;
