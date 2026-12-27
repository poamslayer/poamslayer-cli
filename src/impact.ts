import { execFileSync } from 'node:child_process';
import { sep } from 'node:path';
import { parse } from 'yaml';
import type { Dataset } from './data.js';
import { normalizeAssetKind } from './domain.js';
import { controlSchema, environmentSchema, type Environment } from './workspace-schema.js';
import { controlFile } from './workspace-read.js';
import { createResolver } from './resolver.js';

export function impact(data: Dataset, workspace: string, from: string, to: string) {
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', workspace, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const revision = (name: string) => git('rev-parse', '--verify', '--end-of-options', name + '^{commit}').trim();
  const base = revision(from),
    head = revision(to);
  const read = (sha: string, file: string) => parse(git('show', sha + ':' + file));
  const [a, b] = [base, head].map((sha) => environmentSchema.parse(read(sha, 'environment.yaml')));
  const changed = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y);
  const assets = (env: Environment) => new Map(env.assets.map((x) => [x.id, x]));
  const left = assets(a),
    right = assets(b);
  const asset_ids = [...new Set([...left.keys(), ...right.keys()])].filter((id) =>
    changed(left.get(id), right.get(id)),
  );
  const plane_ids = [...new Set([...Object.keys(a.control_planes), ...Object.keys(b.control_planes)])].filter(
    (id) => changed(a.control_planes[id], b.control_planes[id]),
  );
  const planes = plane_ids.flatMap((id) => [a.control_planes[id], b.control_planes[id]].filter(Boolean));
  const categories = new Set<string>(planes.flatMap((p) => p.categories));
  const boundary =
    changed(a.customer.boundary, b.customer.boundary) ||
    changed(a.flows, b.flows) ||
    asset_ids.some(
      (id) =>
        left.get(id)?.scope_category !== right.get(id)?.scope_category ||
        left.get(id)?.type !== right.get(id)?.type ||
        normalizeAssetKind(right.get(id)?.type ?? '') === 'facility',
    ) ||
    plane_ids.some((id) => {
      const old = a.control_planes[id],
        next = b.control_planes[id];
      return (
        !old ||
        !next ||
        old.product !== next.product ||
        old.instance !== next.instance ||
        old.scope_category !== next.scope_category
      );
    });
  const resolvers = [createResolver(a), createResolver(b)];
  const files = new Set(git('diff', '--name-only', base, head, '--', 'controls').trim().split('\n'));
  const tracked = [base, head].map(
    (sha) => new Set(git('ls-tree', '-r', '--name-only', sha, '--', 'controls').split('\n')),
  );
  // Read both committed trees in one batch. Blob lengths are bytes, including for Unicode YAML.
  const paths = data.controls.map((c) => controlFile(c).split(sep).join('/'));
  const specs = [base, head].flatMap((sha, i) =>
    paths.filter((path) => tracked[i].has(path)).map((path) => sha + ':' + path),
  );
  const blobs = execFileSync('git', ['-C', workspace, 'cat-file', '--batch'], {
    input: specs.length ? specs.join('\n') + '\n' : '',
    maxBuffer: 64 * 1024 * 1024,
  });
  let offset = 0;
  const states = new Map<string, ReturnType<typeof controlSchema.parse>['objectives']>();
  for (const spec of specs) {
    const newline = blobs.indexOf(10, offset);
    const header = blobs.toString('ascii', offset, newline).split(' ');
    if (header[1] !== 'blob') throw new Error('Expected a control file at ' + spec);
    const end = newline + 1 + Number(header[2]);
    states.set(spec, controlSchema.parse(parse(blobs.toString('utf8', newline + 1, end))).objectives);
    offset = end + 1;
  }
  const affected = data.controls.flatMap((control, index) => {
    const file = paths[index];
    const records = [base, head].map((sha) => states.get(sha + ':' + file) ?? {});

    return control.objectives.flatMap((o) => {
      const id = o.objective_id;
      const [prior, current] = records.map((r) => r[id]);
      const targets = [
        ...(prior?.target_assets ?? []),
        ...(current?.target_assets ?? []),
        ...resolvers.flatMap((resolve) => resolve(o).target_assets),
      ];
      if (
        !(files.has(file) && changed(prior, current)) &&
        !targets.some((t) => asset_ids.includes(t)) &&
        !Object.keys(o.roles).some((k) => categories.has(k)) &&
        ![prior, current].some((r) => r?.provider_ref && plane_ids.includes(r.provider_ref)) &&
        !(boundary && control.id === '3.12.4')
      )
        return [];
      return [
        {
          objective_id: id,
          evidence: [...new Set([prior, current].flatMap((r) => r?.evidence.map((e) => e.path) ?? []))],
          ssp_statement: current?.narrative || current?.mechanism || 'Not recorded',
          retest: o.objective_text,
        },
      ];
    });
  });
  return {
    base,
    head,
    asset_ids,
    plane_ids,
    affected,
    classification: boundary ? '3.4.4' : '3.4.3',
    action: boundary
      ? 'Perform a security impact analysis and review potential re-assessment.'
      : 'Record the routine change ticket.',
  };
}
