import { z } from 'zod';
import { decision } from './assessment.js';
import { text, uniqueList } from './data.js';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().nonnegative();
const grant = z.enum(['read', 'collect', 'propose', 'approve']);
const binding = {
  workspace_id: id, assessment_id: text,
  boundary: z.strictObject({ boundary_id: text, revision: z.number().int().positive() }),
};
export const policySchema = z.strictObject({
  ...binding,
  actors: z.array(z.strictObject({
    actor: id, kind: z.enum(['agent', 'human']), token_sha256: digest,
    grants: uniqueList(grant, 0), evidence_ids: uniqueList(text, 0), validator_ids: uniqueList(text, 0),
  })),
}).refine(p => new Set(p.actors.map(a => a.actor)).size === p.actors.length &&
  new Set(p.actors.map(a => a.token_sha256)).size === p.actors.length, 'Duplicate identity or credential');

const proposed = z.strictObject({
  objective_id: decision.shape.objective_id, proposed: decision.shape.proposed,
  rationale: text, population_review: decision.shape.population_review, observations: decision.shape.observations,
});
const write = { request_id: id, if_revision: revision };
export const writerSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('read') }),
  z.strictObject({ action: z.literal('inspect'), proposal_id: id }),
  z.strictObject({ action: z.literal('capture'), ...write, evidence_id: text }),
  z.strictObject({ action: z.literal('cover'), ...write, validator_id: text, artifact_ids: uniqueList(text),
    population: text, reason: text }),
  z.strictObject({ action: z.literal('validate'), ...write, validator_id: text }),
  z.strictObject({ action: z.literal('propose'), ...write, decision: proposed }),
  z.strictObject({ action: z.literal('approve'), ...write, proposal_id: id, reason: text }),
  z.strictObject({ action: z.literal('reject'), ...write, proposal_id: id, reason: text }),
]);
const receipt = z.strictObject({
  revision, request_id: id, action: z.enum(['capture', 'cover', 'validate', 'propose', 'approve', 'reject']),
  proposal_id: id.optional(), artifact_id: text.optional(), run_id: text.optional(),
  result: z.enum(['pass', 'fail', 'error', 'inconclusive']).optional(),
});
export const authoritySchema = z.strictObject({
  ...binding,
  proposals: z.array(z.strictObject({
    proposal_id: id, actor: id, decision: proposed, dependencies: digest,
    status: z.enum(['pending', 'approved', 'rejected']),
  })),
  audit: z.array(z.strictObject({
    actor: id, grant, at: text, payload: digest, reason: text, receipt,
    before: digest, after: digest,
  })),
});
export type Authority = z.infer<typeof authoritySchema>;
