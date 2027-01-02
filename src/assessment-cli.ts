import { resultReader } from './integrations/links.js';
import { validatorFor } from './validators/registry.js';
import { allocationReview } from './allocation.js';
import { covers } from './coverage.js';
import { remediationSchema, reviewPlans } from './remediation.js';
import { isDeepStrictEqual } from 'node:util';
import type { Command } from 'commander';
import { assessmentSchema, contextError, methodology, readiness, type Assessment } from './assessment.js';
import { assurance, currentCapture, evaluate } from './assurance.js';
import { get } from './lookup.js';
import { readWorkspace, update, upsert } from './workspace.js';
import { validateFiles, type Workspace } from './workspace-schema.js';

// A failure stays relevant until a current passing retest of the same check.
function conflictReasons(root: string, ws: Workspace, a: Assessment, objective: string) {
  const data = assurance(ws);
  const boundary = ws.topology?.boundaries.find(b => b.boundary_id === a.boundary?.boundary_id);
  const failed = new Map<string, Set<string>>();
  for (const run of data.runs) {
    const request = run.request;
    if (request.objective_id !== objective || (!boundary && request.scope !== a.scope)) continue;
    const coverage = request.coverage;
    if (boundary?.boundary_id !== coverage?.boundary_id) continue;
    const current = !boundary || covers(coverage, boundary);
    const key = JSON.stringify([request.request_id, request.validator, run.validator_version, request.inputs]);
    if (run.result === 'fail') {
      const reasons = failed.get(key) ?? new Set<string>();
      reasons.add(current ? 'conflicting_run' : 'review_scope_change');
      failed.set(key, reasons);
    }
    if (!current) continue;
    if (run.result !== 'pass' || !failed.has(key)) continue;
    if (!isDeepStrictEqual(request, data.requirements.find(r => r.request_id === request.request_id)) ||
      data.runs.findLast(r => r.request.request_id === request.request_id) !== run) continue;
    const fresh = evaluate(root, ws, request.request_id);
    if (fresh.validator_version === run.validator_version && fresh.result === 'pass' && isDeepStrictEqual(fresh.artifact_ids, run.artifact_ids)) failed.delete(key);
  }
  const reasons = new Set([...failed.values()].flatMap(items => [...items]));
  return ['conflicting_run', 'review_scope_change'].filter(reason => reasons.has(reason));
}

export function conflicts(root: string, ws: Workspace, a: Assessment, objective: string) {
  return conflictReasons(root, ws, a, objective).length > 0;
}

export function report(root: string, ws: Workspace, a: Assessment) {
  const error = contextError(ws, a);
  if (error) throw new Error(error);
  const data = assurance(ws);
  const review = new Map<string, string>();
  const boundary = ws.topology?.boundaries.find(b => b.boundary_id === a.boundary?.boundary_id);
  const reader = resultReader(root, ws);
  const imported = new Set(data.artifacts.filter(a => a.origin).map(a => a.sha256));
  const external = new Set(data.artifacts.filter(a => imported.has(a.sha256)).map(a => a.artifact_id));
  const details = new Map<string, string[]>();
  for (const d of a.decisions) {
    const reasons = new Set(d.proposed === 'NOT_MET' ? [] : conflictReasons(root, ws, a, d.objective_id));
    if (d.proposed === 'MET' && allocationReview(ws, d.objective_id, boundary?.boundary_id).length) {
      reasons.add('review_inheritance');
    }
    const manual = !d.observations.length || d.observations.some(o => !o.run_id);
    if ((d.population_review || (boundary && manual)) && !covers(d.population_review, boundary)) {
      reasons.add('review_population');
    }
    const direct = d.observations.flatMap(o => o.result_ref ? [] : o.artifact_ids ?? []);
    if (direct.length) {
      validateFiles(ws, root);
      if (direct.some(id => !currentCapture(root, ws, id))) {
        reasons.add('recheck_evidence');
      }
    }
    let supporting = direct.some(id => external.has(id));
    if (supporting && d.proposed === 'MET') reasons.add('result_reference_required');
    let substantive = d.observations.some(o => !o.run_id && o.artifact_ids?.some(id => !external.has(id)));
    for (const o of d.observations) {
      if (o.result_ref) {
        supporting = true;
        for (const reason of reader.review(o, d.proposed)) reasons.add(reason);
      }
      if (!o.run_id) continue;
      const run = data.runs.find(r => r.run_id === o.run_id)!;
      const rule = validatorFor(run.request.validator, run.validator_version);
      if (rule.description.support === 'supporting') supporting = true;
      else substantive = true;
      const coverage = run.request.coverage;
      if ((boundary || coverage) && !covers(coverage, boundary)) {
        reasons.add(coverage ? 'boundary_mismatch' : 'unscoped_run');
        continue;
      }
      const id = run.request.request_id;
      const current = data.requirements.find(r => r.request_id === id);
      if (!isDeepStrictEqual(current, run.request) || data.runs.findLast(r => r.request.request_id === id) !== run) {
        reasons.add('superseded_run');
        continue;
      }
      const fresh = evaluate(root, ws, id);
      if (fresh.validator_version !== run.validator_version || !isDeepStrictEqual(fresh.artifact_ids, run.artifact_ids) || fresh.result !== run.result ||
        run.result === 'inconclusive' || run.result === 'error') {
        reasons.add('recheck_evidence');
      } else if (d.proposed === 'MET' && run.result === 'fail') {
        reasons.add('conflicting_run');
      }
    }
    if (d.proposed === 'MET' && supporting && !substantive) reasons.add('partial_support');
    const [primary] = reasons;
    if (primary) {
      review.set(d.objective_id, primary);
      details.set(d.objective_id, [...reasons]);
    }
  }
  return readiness(a, review, Object.fromEntries(details));
}

export function registerAssessments(cli: Command, dir: () => string, dry: () => boolean,
  stdin: () => unknown, send: (value: unknown) => void) {
  const commands = cli.command('assessments').description('CMMC Level 2 readiness drafts and estimates');
  const work = cli.command('remediation').description('Internal findings and proposed POA&M entries');
  work.command('put').description('Replace one assessment’s remediation draft from stdin').action(() => {
    const book = remediationSchema.parse(stdin());
    const saved = update(dir(), dry(), ws => ({ ...ws, remediation: upsert(ws.remediation ?? [], book, 'assessment_id') }));
    send(saved.remediation!.find(b => b.assessment_id === book.assessment_id));
  });
  function records(id: string) {
    const data = load(id);
    const book = data.ws.remediation?.find(b => b.assessment_id === id) ?? { assessment_id: id, scope: data.a.scope, boundary: data.a.boundary, findings: [], entries: [] };
    return { ...data, book };
  }
  work.command('get <id>').description('Read remediation by assessment ID').action(id => send(records(id).book));
  work.command('review <id>').description('Check plan coverage, exclusions and deadlines').action(id => {
    const { root, ws, a, book } = records(id);
    validateFiles(ws, root);
    send(reviewPlans(report(root, ws, a), book, new Date().toISOString().slice(0, 10)));
  });
  commands.command('methodology').description('Show supported methods, rules and sources').action(() => send(methodology));
  commands.command('preview').description('Estimate readiness from a draft on stdin without saving').action(() => {
    const root = dir();
    send(report(root, readWorkspace(root), assessmentSchema.parse(stdin())));
  });
  commands.command('put').description('Save or replace a complete readiness draft from stdin').action(() => {
    const a = assessmentSchema.parse(stdin());
    const saved = update(dir(), dry(), ws => ({ ...ws, assessments: upsert(ws.assessments ?? [], a, 'assessment_id') }));
    send(saved.assessments!.find(d => d.assessment_id === a.assessment_id));
  });
  commands.command('list').description('List saved draft IDs').action(() => {
    send((readWorkspace(dir()).assessments ?? []).map(a => a.assessment_id));
  });
  function load(id: string) {
    const root = dir();
    const ws = readWorkspace(root);
    const a = ws.assessments?.find(item => item.assessment_id === id);
    if (!a) throw new Error('Unknown assessment: ' + id);
    return { root, ws, a };
  }
  commands.command('get <id>').description('Read the saved readiness draft').action(id => send(load(id).a));
  commands.command('impact <id>').description('Trace active observations to evidence, review flags and findings').action(id => {
    const { root, ws, a, book } = records(id);
    const { review, review_reasons } = report(root, ws, a);
    const data = assurance(ws);
    const sources = new Map(data.artifacts.map(item => [item.artifact_id, item.evidence_id]));
    const reader = resultReader(root, ws);
    send(a.decisions.flatMap(d => d.observations.map(o => {
      const run = data.runs.find(r => r.run_id === o.run_id);
      const ids = new Set([...(o.artifact_ids ?? []), ...(run?.artifact_ids ?? [])]);
      const findings = book.findings.filter(f => !f.origin_revision && f.objective_id === d.objective_id &&
        f.observation === o.reference);
      return { assessment_id: id, objective_id: d.objective_id, observation_id: o.observation_id,
        related_results: o.result_ref ? reader.changes(o) : undefined,
        result_ref: o.result_ref, pinned_result: reader.resolve(o)?.row,
        reference: o.reference, run_id: o.run_id, linked: ids.size > 0,
        artifacts: [...ids].map(artifact_id => ({ artifact_id, evidence_id: sources.get(artifact_id) })),
        review: review[d.objective_id] ?? null, review_reasons: review_reasons[d.objective_id] ?? [],
        finding_ids: findings.map(f => f.finding_id) };
    })));
  });
  commands.command('report <id>').description('Estimate score and conditional POA&M eligibility').action(id => {
    const { root, ws, a } = load(id);
    send(report(root, ws, a));
  });
  commands.command('explain <id> <requirement-id>').description('Trace a requirement to its objective proposals').action((id, ref) => {
    const { root, ws, a } = load(id);
    const req = get(ref);
    if ('objective_id' in req) throw new Error('Expected a requirement ID.');
    const result = report(root, ws, a);
    const row = result.requirements.find(r => r.requirement_id === req.requirement_id)!;
    const scoring_input = row.requirement_id === '3.5.3' ? a.mfa : row.requirement_id === '3.13.11' ? a.encryption
      : row.requirement_id === '3.12.4' ? a.ssp_status : undefined;
    send({ ...row, readiness_only: true, sources: result.sources, assessment_id: id, methodology: a.methodology,
      scope: a.scope, boundary: a.boundary, scoring_input, catalog_points: req.sprs_points,
      objectives: req.objectives.map(({ objective_id }) => ({
        objective_id, decision: a.decisions.find(d => d.objective_id === objective_id) ?? null,
        review: result.review[objective_id] ?? null, review_reasons: result.review_reasons[objective_id] ?? [],
      })) });
  });
}
