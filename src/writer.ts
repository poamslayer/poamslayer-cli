import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { policySchema, writerSchema, type Authority } from './authority-schema.js';
import { assessmentSchema } from './assessment.js';
import { revise } from './revisions.js';
import { conflicts, report } from './assessment-cli.js';
import { assurance, capture, evaluate } from './assurance.js';
import { covers, sameCaptures } from './coverage.js';
import { validateFiles, workspaceSchema, type Workspace } from './workspace-schema.js';
import { readWorkspace, upsert, writerTransaction } from './workspace.js';

const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
const digest = (value: unknown) => hash(JSON.stringify(value));
const envelope = z.strictObject({ token: z.string().regex(/^[0-9a-f]{64}$/), request: writerSchema });

export class Refusal extends Error {
  constructor(readonly code: number, reason: string) { super(reason); }
}
function deny(): never { throw new Refusal(3, 'access_denied'); }
function stale(): never { throw new Refusal(4, 'refresh_and_retry'); }

function dependencies(root: string, ws: Workspace, objective?: string) {
  const { authority, history, ...records } = ws;
  if (objective) {
    const requirement = objective.split('[')[0] + '[';
    records.assessments = ws.assessments?.map(a => ({ ...a,
      decisions: a.decisions.filter(d => d.objective_id.startsWith(requirement)),
    }));
  }
  const files = ws.evidence.map(e => e.path ? hash(readFileSync(join(root, e.path))) : null);
  const approvals = objective ? authority?.proposals.filter(p => p.status === 'approved' &&
    p.decision.objective_id.split('[')[0] === objective.split('[')[0]).map(p => p.proposal_id) ?? [] : [];
  return digest([records, files, approvals]);
}

export function writer(root: string, input: unknown, dry: boolean) {
  const { token, request: q } = envelope.parse(input);
  let reply: unknown;
  writerTransaction(root, dry, () => {
    const path = join(root, '.authority.json');
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat?.isFile() || (stat.mode & 0o077)) deny();
    const { actors, ...binding } = policySchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    const credential = Buffer.from(hash(token), 'hex');
    const actor = actors.find(a => timingSafeEqual(credential, Buffer.from(a.token_sha256, 'hex')));
    const action = q.action;
    const grant = action === 'read' ? 'read' : action === 'capture' || action === 'validate' ? 'collect'
      : action === 'propose' ? 'propose' : 'approve';
    if (!actor || !actor.grants.includes(grant) || (grant === 'approve' && actor.kind !== 'human')) deny();
    const ws = readWorkspace(root);
    const target = ws.assessments?.find(a => a.assessment_id === binding.assessment_id);
    const boundaries = ws.topology?.boundaries ?? [];
    const b = boundaries[0];
    if (!target || boundaries.length !== 1 || !isDeepStrictEqual(target.boundary, binding.boundary)) deny();
    const ledger: Authority = ws.authority ?? { ...binding, proposals: [], audit: [] };
    if (ledger.workspace_id !== binding.workspace_id || ledger.assessment_id !== binding.assessment_id ||
      !isDeepStrictEqual(ledger.boundary, binding.boundary)) deny();
    const revision = ledger.audit.length;
    const data = assurance(ws);
    const validation = 'validator_id' in q ? data.requirements.find(r => r.request_id === q.validator_id) : undefined;
    if (q.action === 'capture' && !actor.evidence_ids.includes(q.evidence_id)) deny();
    if ('validator_id' in q && (!validation || !actor.validator_ids.includes(q.validator_id) ||
      (q.action === 'validate' && !covers(validation.coverage, b)) || !Object.values(validation.inputs).every(id => actor.evidence_ids.includes(id)))) deny();
    if (q.action === 'read') {
      const result = report(root, ws, target);
      reply = { ...binding, revision, score: result.score, pending_objectives: result.pending_objectives,
        readiness_only: true, pending: ledger.proposals.filter(p => p.status === 'pending').map(p => p.proposal_id) };
      return;
    }
    const proposal = 'proposal_id' in q ? ledger.proposals.find(p => p.proposal_id === q.proposal_id) : undefined;
    if ('proposal_id' in q && (!proposal || proposal.actor === actor.actor)) deny();
    if (q.action === 'inspect') {
      reply = { ...proposal, revision, ...binding,
        conflicting_run: conflicts(root, ws, target, proposal!.decision.objective_id) };
      return;
    }
    const payload = digest(q);
    const prior = ledger.audit.find(e => e.actor === actor.actor && e.receipt.action === q.action &&
      e.receipt.request_id === q.request_id);
    if (prior) {
      if (payload !== prior.payload) throw new Refusal(4, 'request_id_conflict');
      reply = prior.receipt;
      return;
    }
    if (q.if_revision !== revision) stale();
    validateFiles(ws, root);
    const before = dependencies(root, ws);
    const original = ws.assessments;
    const receipt: Authority['audit'][number]['receipt'] = {
      revision: revision + 1, request_id: q.request_id, action: q.action,
    };
    function allowedInputs(d: Authority['proposals'][number]['decision'], principal: typeof actors[number]) {
      for (const observation of d.observations) {
        for (const id of observation.artifact_ids ?? []) {
          const artifact = data.artifacts.find(item => item.artifact_id === id);
          if (!artifact || !principal.evidence_ids.includes(artifact.evidence_id)) deny();
        }
        if (!observation.run_id) continue;
        const run = data.runs.find(item => item.run_id === observation.run_id);
        if (!run || !principal.validator_ids.includes(run.request.request_id) ||
          !Object.values(run.request.inputs).every(id => principal.evidence_ids.includes(id))) deny();
      }
    }
    const candidate = (d: Authority['proposals'][number]['decision']) => {
      allowedInputs(d, actor);
      const a = assessmentSchema.parse({ ...target, decisions: upsert(target.decisions,
        { ...d, reviewer: actor.actor }, 'objective_id') });
      const issue = report(root, ws, a).review[d.objective_id];
      if (issue) throw new Refusal(4, issue);
      return a;
    };
    switch (q.action) {
      case 'capture': {
        const artifact = capture(root, ws, q.evidence_id, dry);
        receipt.artifact_id = artifact.artifact_id;
        data.artifacts.push(artifact);
        ws.assurance = data;
        break;
      }
      case 'cover': {
        if (!validation || q.population !== b.population || validation.scope !== target.scope) deny();
        const latest = Object.values(validation.inputs).map(id => {
          const item = data.artifacts.findLast(a => a.evidence_id === id);
          if (!item) stale();
          return item.artifact_id;
        });
        if (!sameCaptures(q.artifact_ids, latest)) stale();
        validation.coverage = { ...binding.boundary, population: q.population,
          reviewer: actor.actor, rationale: q.reason, artifact_ids: q.artifact_ids };
        break;
      }
      case 'validate': {
        const run = evaluate(root, ws, q.validator_id);
        receipt.run_id = run.run_id;
        receipt.result = run.result;
        data.runs.push(run);
        break;
      }
      case 'propose':
        candidate(q.decision);
        receipt.proposal_id = randomUUID();
        ledger.proposals.push({ proposal_id: receipt.proposal_id, actor: actor.actor, decision: q.decision,
          dependencies: dependencies(root, ws, q.decision.objective_id), status: 'pending' });
        break;
      case 'approve':
      case 'reject':
        if (!proposal || proposal.status !== 'pending') stale();
        receipt.proposal_id = proposal.proposal_id;
        if (q.action === 'approve') {
          const author = actors.find(a => a.actor === proposal.actor && a.grants.includes('propose'));
          if (proposal.dependencies !== dependencies(root, ws, proposal.decision.objective_id) || !author) stale();
          allowedInputs(proposal.decision, author);
          ws.assessments = upsert(ws.assessments!, candidate(proposal.decision), 'assessment_id');
          proposal.status = 'approved';
        } else proposal.status = 'rejected';
        break;
    }
    if (q.action === 'approve' && before !== dependencies(root, { ...ws, assessments: original })) stale();
    const next = q.action === 'approve' ? revise({ ...ws, assessments: original }, ws) : ws;
    const after = dependencies(root, next);
    ledger.audit.push({ actor: actor.actor, grant, at: new Date().toISOString(), payload,
      reason: 'reason' in q ? q.reason : q.action, before, after, receipt });
    reply = receipt;
    return workspaceSchema.parse({ ...next, authority: ledger });
  });
  return dry ? { dry_run: true, preview: reply } : reply;
}
