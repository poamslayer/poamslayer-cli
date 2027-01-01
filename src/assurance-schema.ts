import { originSchema, eventKey } from './integrations/catalog.js';
import { z } from 'zod';
import { text, uniqueList } from './data.js';
import { requestSchema, runSchema } from './validators/registry.js';

export { requestSchema, runSchema };
export const artifactSchema = z.strictObject({
  origin: originSchema.optional(),
  artifact_id: text, evidence_id: text, source: text, captured_at: z.string().refine(v => z.iso.datetime().safeParse(v).success, 'Expected UTC timestamp'),
  collected_at: z.iso.date().optional(), sha256: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().nonnegative(),
});
export const assuranceSchema = z.strictObject({
  requirements: z.array(requestSchema), artifacts: z.array(artifactSchema), runs: z.array(runSchema),
}).superRefine((a, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: 'custom', message });
  for (const ids of [a.requirements.map(r => r.request_id), a.artifacts.map(r => r.artifact_id), a.runs.map(r => r.run_id)]) {
    if (new Set(ids).size !== ids.length) error('Duplicate assurance record ID');
  }
  const events = a.artifacts.flatMap(item => item.origin ? [eventKey(item.origin)] : []);
  if (new Set(events).size !== events.length) error('Duplicate integration event');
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
