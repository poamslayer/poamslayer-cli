// Offline exercise only. This process plays both sides with ephemeral credentials.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = mkdtempSync(join(tmpdir(), 'acme-review-'));
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const token = () => randomBytes(32).toString('hex');
const bot = token();
const human = token();
const inputs = { roster: 'roster', grants: 'grants', screenings: 'screenings' };
const scope = 'Engineering employees assigned laptops';
const boundary = { boundary_id: 'enclave', revision: 1 };
const actor = (actor, kind, secret, grants) => ({
  actor, kind, token_sha256: createHash('sha256').update(secret).digest('hex'),
  grants, evidence_ids: Object.values(inputs), validator_ids: ['screening'],
});
function call(secret, request) {
  const input = JSON.stringify({ token: secret, request });
  return JSON.parse(execFileSync(process.execPath, [cli, '--dir', root, 'writer'], { input, encoding: 'utf8' }));
}
try {
  const read = name => parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
  cpSync(fileURLToPath(new URL('screening/', import.meta.url)), join(root, 'screening'), { recursive: true });
  const assessment = { ...read('assessment.yaml'), boundary, scope, decisions: [] };
  const evidence = Object.keys(inputs).map(id => ({ evidence_id: id, description: id, path: 'screening/' + id + '.json' }));
  const assurance = { requirements: [{ ...read('screening/request.yaml'), scope }], runs: [], artifacts: [] };
  const ws = { ...read('workspace.yaml'), topology: read('topology.yaml'), evidence,
    implementations: [], assessments: [assessment], assurance };
  writeFileSync(join(root, 'workspace.yaml'), JSON.stringify(ws), { mode: 0o600 });
  const policy = { workspace_id: 'demo', assessment_id: assessment.assessment_id, boundary, actors: [
    actor('collector', 'agent', bot, ['read', 'collect', 'propose']),
    actor('reviewer', 'human', human, ['read', 'approve']),
  ] };
  writeFileSync(join(root, '.authority.json'), JSON.stringify(policy), { mode: 0o600 });
  const artifact_ids = Object.keys(inputs).map((id, i) => call(bot, {
    action: 'capture', evidence_id: id, if_revision: i, request_id: id,
  }).artifact_id);
  call(human, { action: 'cover', validator_id: 'screening', if_revision: 3, request_id: 'coverage',
    population: scope, reason: 'Checked the synthetic roster and export scope', artifact_ids });
  const run = call(bot, { action: 'validate', validator_id: 'screening', if_revision: 4, request_id: 'check' });
  const proposal = call(bot, { action: 'propose', request_id: 'draft', if_revision: 5, decision: {
    objective_id: '3.9.1[a]', proposed: 'NOT_MET', rationale: 'A confirmed late screening requires review',
    observations: [{ method: 'Examine', reference: 'HR exports', note: 'Screening followed authorization',
      final: true, run_id: run.run_id }],
  } });
  const review = call(human, { action: 'inspect', proposal_id: proposal.proposal_id });
  const receipt = call(human, { action: 'approve', proposal_id: review.proposal_id, if_revision: review.revision,
    request_id: 'review', reason: 'Synthetic exercise only. Checked timing in the fixture.' });
  console.log(JSON.stringify({ validation: run.result, receipt, summary: call(bot, { action: 'read' }) }));
} finally {
  rmSync(root, { recursive: true, force: true });
}
