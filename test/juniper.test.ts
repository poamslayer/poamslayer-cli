import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { workspaceSchema } from '../src/workspace-schema.js';
import { capture, evaluate } from '../src/assurance.js';
import { report } from '../src/assessment-cli.js';
import { assessmentSchema } from '../src/assessment.js';

test.each(['MET', 'NOT_MET'])('Juniper keeps enclave %s out of Research', proposed => {
  const dir = mkdtempSync(join(tmpdir(), 'juniper-'));
  try {
    cpSync('examples/acme-precision', dir, { recursive: true });
    const read = (path: string) => parse(readFileSync(join(dir, path), 'utf8'));
    const topology = read('topology.yaml');
    const enclave = topology.boundaries[0];
    topology.boundaries.push({ ...enclave, boundary_id: 'research', population: 'Research employees', inheritance: [] });
    const request = read('screening/request.yaml');
    const ids = ['roster', 'grants', 'screenings'];
    if (proposed === 'MET') {
      const put = (name: string, data: unknown) => writeFileSync(join(dir, 'screening', name + '.json'), JSON.stringify(data));
      put('roster', ['A']);
      put('grants', [{ subject: 'A', authorized_at: '2026-05-03' }]);
      put('screenings', [{ subject: 'A', screened_at: '2026-05-01' }]);
    }
    const base = read('workspace.yaml');
    const ws = workspaceSchema.parse({ ...base, topology, evidence: [...base.evidence,
      ...ids.map(id => ({ evidence_id: id, description: id, path: 'screening/' + id + '.json' }))],
      assurance: { requirements: [request], runs: [], artifacts: [] } });
    const data = ws.assurance!;
    for (const id of ids) data.artifacts.push(capture(dir, ws, id, false));
    const run = evaluate(dir, ws, request.request_id);
    expect(run.result).toBe(proposed === 'MET' ? 'pass' : 'fail');
    data.runs.push(run);
    const draft = assessmentSchema.parse({ ...read('assessment.yaml'), scope: request.scope,
      boundary: { boundary_id: 'research', revision: 1 }, decisions: [{ objective_id: '3.9.1[a]', proposed,
        reviewer: 'Analyst', rationale: 'Reviewed exports', observations: [{ method: 'Examine', reference: 'HR',
          note: 'Enclave only', final: true, run_id: run.run_id }] }] });
    const row = () => report(dir, ws, draft).requirements.find(r => r.requirement_id === '3.9.1');
    expect(row()).toMatchObject({ proposed: 'pending', deduction: null });
    const reason = () => report(dir, ws, draft).review['3.9.1[a]'];
    expect(reason()).toBe('unscoped_run');

    const target = { boundary_id: 'enclave', revision: 1, population: enclave.population };
    const coverage = { ...target, reviewer: 'HR lead', rationale: 'Roster reconciled against enclave assignments',
      artifact_ids: data.artifacts.map(a => a.artifact_id) };
    data.requirements[0] = { ...data.requirements[0], coverage };
    expect(workspaceSchema.safeParse(ws).success).toBe(true);
    const scoped = evaluate(dir, ws, request.request_id);
    data.runs.push(scoped);
    const decision = draft.decisions[0];
    decision.observations[0].run_id = scoped.run_id;
    expect(reason()).toBe('boundary_mismatch');
    expect(row()).toMatchObject({ proposed: 'pending', deduction: null });
    // A separate review and run can cover a second boundary with the same population.
    const shared = ws.topology!.boundaries[1];
    shared.population = target.population;
    expect(reason()).toBe('boundary_mismatch');
    data.requirements.push({ ...data.requirements[0], request_id: 'shared',
      coverage: { ...coverage, boundary_id: shared.boundary_id, rationale: 'Verified the same staff and grants' } });
    const second = evaluate(dir, ws, 'shared');
    data.runs.push(second);
    decision.observations[0].run_id = second.run_id;
    expect(row()?.proposed).toBe(proposed);
    expect(shared.inheritance).toEqual([]);
    decision.observations[0].run_id = scoped.run_id;
    shared.population = 'Research employees';
    draft.boundary!.boundary_id = 'enclave';
    expect(row()).toMatchObject({ proposed, deduction: proposed === 'MET' ? 0 : 3 });

    if (proposed === 'NOT_MET') {
      const manual = structuredClone(draft);
      const d = manual.decisions[0];
      d.population_review = target;
      d.proposed = 'MET';
      delete d.observations[0].run_id;
      expect(report(dir, ws, manual).review[d.objective_id]).toBe('conflicting_run');
      manual.boundary!.boundary_id = 'research';
      d.population_review = { ...target, boundary_id: 'research', population: shared.population };
      expect(report(dir, ws, manual).review).toEqual({});
    }

    draft.boundary!.revision = ws.topology!.boundaries[0].revision = 2;
    expect(reason()).toBe('boundary_mismatch');
    draft.boundary!.revision = ws.topology!.boundaries[0].revision = 1;
    ws.topology!.boundaries[0].population = 'New population';
    expect(reason()).toBe('boundary_mismatch');
    expect(evaluate(dir, ws, request.request_id).result).toBe('inconclusive');
    ws.topology!.boundaries[0].population = target.population;

    data.artifacts.push(capture(dir, ws, 'roster', false));
    expect(evaluate(dir, ws, request.request_id).reasons).toContain('coverage_changed');
    expect(reason()).toBe('recheck_evidence');
    data.requirements[0] = { ...data.requirements[0], coverage: { ...coverage, artifact_ids: coverage.artifact_ids.slice(1) } };
    expect(workspaceSchema.safeParse(ws).success).toBe(false);

    delete decision.observations[0].run_id;
    expect(reason()).toBe('review_population');
    decision.population_review = target;
    expect(row()?.proposed).toBe(proposed);
    draft.boundary!.boundary_id = 'research';
    expect(reason()).toBe('review_population');

    if (proposed === 'NOT_MET') {
      const put = (name: string, rows: unknown) =>
        writeFileSync(join(dir, 'screening', name + '.json'), JSON.stringify(rows));
      put('grants', ['A', 'B', 'C', 'D', 'E'].map(subject => ({ subject, authorized_at: '2026-07-01' })));
      put('screenings', ['A', 'B', 'C', 'D', 'E'].map(subject => ({ subject, screened_at: '2026-06-30' })));
      const captures = ids.map(id => capture(dir, ws, id, false));
      data.artifacts.push(...captures);
      data.requirements[0] = { ...data.requirements[0], coverage: {
        ...coverage, artifact_ids: captures.map(c => c.artifact_id),
      } };
      draft.boundary!.boundary_id = 'enclave';
      decision.proposed = 'MET';
      expect(reason()).toBe('conflicting_run');
      const retest = evaluate(dir, ws, request.request_id);
      expect(retest.result).toBe('pass');
      data.runs.push(retest);
      decision.observations[0].run_id = retest.run_id;
      expect(row()?.proposed).toBe('MET');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
