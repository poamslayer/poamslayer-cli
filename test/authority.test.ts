import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { expect, test } from 'vitest';

test('writer checks authority, replay, independent review and import protection', () => {
  const root = mkdtempSync(join(tmpdir(), 'writer-'));
  try {
    cpSync('examples/acme-precision', root, { recursive: true });
    const file = join(root, 'workspace.yaml');
    const read = () => parse(readFileSync(file, 'utf8'));
    const topology = parse(readFileSync(join(root, 'topology.yaml'), 'utf8'));
    const boundary = { boundary_id: 'enclave', revision: 1 };
    const assessment = { ...parse(readFileSync(join(root, 'assessment.yaml'), 'utf8')), boundary, decisions: [] };
    writeFileSync(file, JSON.stringify({ ...read(), topology, assessments: [assessment] }));
    const tokens = [0, 1, 2].map(() => randomBytes(32).toString('hex'));
    const actors = tokens.map((token, i) => ({
      actor: 'user' + i, kind: i ? 'human' : 'agent', token_sha256: createHash('sha256').update(token).digest('hex'),
      grants: i ? ['read', 'propose', 'approve'] : ['read', 'collect', 'propose'],
      evidence_ids: ['device-register'], validator_ids: [],
    }));
    const policy = () => writeFileSync(join(root, '.authority.json'), JSON.stringify({
      workspace_id: 'pilot', assessment_id: assessment.assessment_id, boundary, actors,
    }), { mode: 0o600 });
    policy();
    function run(i: number, request: object, code = 0, args = ['writer']) {
      const input = JSON.stringify({ token: tokens[i], request });
      const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', root, ...args], { input, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(code);
      expect(r.stdout + r.stderr).not.toContain(tokens[i]);
      return JSON.parse(code ? r.stderr : r.stdout);
    }
    expect(run(0, { action: 'read' }).revision).toBe(0);
    const capture = { action: 'capture', evidence_id: 'device-register', request_id: 'c', if_revision: 0 };
    run(0, { ...capture, evidence_id: 'other' }, 3);
    run(0, capture, 0, ['writer', '--dry-run']);
    expect(read().authority).toBeUndefined();
    const receipt = run(0, capture);
    expect(run(0, capture)).toEqual(receipt);
    const proposal = { action: 'propose', request_id: 'p', if_revision: 1, decision: {
      objective_id: '3.1.1[c]', proposed: 'MET', rationale: 'Register reviewed',
      population_review: { ...boundary, population: topology.boundaries[0].population },
      observations: [{ method: 'Examine', final: true, reference: 'Register', note: 'Compared devices', artifact_ids: [receipt.artifact_id] }],
    } };
    run(0, { ...proposal, actor: 'user2' }, 2);
    run(0, { ...proposal, if_revision: 0 }, 4);
    run(1, { ...proposal, decision: { ...proposal.decision,
      observations: [{ ...proposal.decision.observations[0], artifact_ids: ['unknown'] }] } }, 3);
    const p = run(1, proposal);
    run(1, { ...proposal, decision: { ...proposal.decision, rationale: 'changed' } }, 4);
    const approval = { action: 'approve', proposal_id: p.proposal_id, if_revision: 2, request_id: 'a', reason: 'Confirmed' };
    run(0, approval, 3);
    run(1, approval, 3);
    expect(read().assessments[0].decisions).toEqual([]);
    expect(run(2, { action: 'inspect', proposal_id: p.proposal_id }).decision).toEqual(proposal.decision);
    const source = join(root, 'evidence/devices.csv');
    const original = readFileSync(source);
    writeFileSync(source, 'changed');
    run(2, approval, 4);
    writeFileSync(source, original);
    expect(read().authority.audit).toHaveLength(2);
    const lock = file + '.tmp';
    writeFileSync(lock, 'busy');
    run(2, approval, 5);
    expect(readFileSync(lock, 'utf8')).toBe('busy');
    rmSync(lock);
    actors[0].grants.push('approve');
    policy();
    run(0, approval, 3);
    const a = run(2, approval);
    expect(run(2, approval)).toEqual(a);
    expect(read().assessments[0].decisions[0].reviewer).toBe('user2');
    expect(read().authority.audit).toHaveLength(3);
    const second = run(0, { ...proposal, if_revision: 3 });
    const reject = { ...approval, action: 'reject', proposal_id: second.proposal_id, if_revision: 4 };
    run(2, reject);
    run(2, { ...approval, proposal_id: second.proposal_id, request_id: 'new', if_revision: 5 }, 4);
    expect(read().authority.proposals[1].status).toBe('rejected');
    expect(read().authority.audit).toHaveLength(5);
    for (const token of tokens) expect(readFileSync(file, 'utf8')).not.toContain(token);
    const first = run(0, { ...proposal, request_id: 'batch1', if_revision: 5 });
    const other = run(0, { ...proposal, request_id: 'batch2', if_revision: 6,
      decision: { ...proposal.decision, objective_id: '3.9.1[a]' } });
    const competing = run(0, { ...proposal, request_id: 'batch3', if_revision: 7 });
    run(2, { ...approval, request_id: 'one', proposal_id: first.proposal_id, if_revision: 8 });
    run(2, { ...approval, request_id: 'two', proposal_id: other.proposal_id, if_revision: 9 });
    run(2, { ...approval, request_id: 'three', proposal_id: competing.proposal_id, if_revision: 10 }, 4);
    actors.pop();
    policy();
    run(2, approval, 3);
    const imported = read();
    delete imported.authority;
    const r = spawnSync(process.execPath, ['dist/cli.js', '--dir', root, 'workspace', 'put'],
      { input: JSON.stringify(imported), encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(read().authority.audit).toHaveLength(10);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60000);

test('offline screening exercise records a reviewed failure without granting a score', () => {
  const result = spawnSync(process.execPath, ['examples/acme-precision/writer-demo.mjs'], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    validation: 'fail', receipt: { revision: 7, action: 'approve' },
    summary: { pending: [], score: null, pending_objectives: 319, readiness_only: true },
  });
}, 60000);
