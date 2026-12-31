import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { capabilities, text, uniqueList } from './data.js';

const revision = z.number().int().positive();
const service = z.strictObject({
  service_id: text, revision, capability_id: text, capability_version: revision,
  scope: text, duties: text,
});
const stack = z.strictObject({
  stack_id: text, owner: text, component_ids: uniqueList(text, 0), services: z.array(service),
});
const agreement = z.strictObject({
  consumer_id: text, provider_id: text, service_id: text, service_revision: revision,
  scope: text, inherited_duties: text, local_duties: text, evidence_access: text,
  acceptance: z.strictObject({ provider: text, consumer: text }),
});
const boundary = z.strictObject({
  boundary_id: text, program: text, revision, population: text,
  stack_ids: uniqueList(text), component_ids: uniqueList(text, 0),
  exclusions: z.array(z.strictObject({ component_id: text, reason: text })),
  inheritance: z.array(agreement),
});

function hasCycle(edges: Map<string, Set<string>>) {
  const done = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string): boolean {
    if (visiting.has(id)) return true;
    if (done.has(id)) return false;
    visiting.add(id);
    for (const next of edges.get(id) ?? []) if (visit(next)) return true;
    visiting.delete(id);
    done.add(id);
    return false;
  }
  return [...edges.keys()].some(visit);
}

export const topologySchema = z.strictObject({
  stacks: z.array(stack), boundaries: z.array(boundary),
}).superRefine((data, ctx) => {
  function reject(message: string) {
    ctx.addIssue({ code: 'custom', message });
  }
  const stacks = new Map(data.stacks.map(s => [s.stack_id, s]));
  const owners = new Map<string, string>();
  if (stacks.size !== data.stacks.length) reject('Duplicate stack ID');
  for (const s of data.stacks) {
    for (const id of s.component_ids) {
      if (owners.has(id)) reject('Multiple owners for component ' + id);
      owners.set(id, s.stack_id);
    }
    const services = new Set<string>();
    for (const item of s.services) {
      if (services.has(item.service_id)) reject('Duplicate service in ' + s.stack_id);
      services.add(item.service_id);
      if (!capabilities.some(c => c.capability_id === item.capability_id && c.version === item.capability_version)) {
        reject('Unknown capability or version: ' + item.capability_id);
      }
    }
  }
  const ids = new Set<string>();
  for (const b of data.boundaries) {
    if (ids.has(b.boundary_id)) reject('Duplicate boundary: ' + b.boundary_id);
    ids.add(b.boundary_id);
    for (const id of b.stack_ids) if (!stacks.has(id)) reject('Unknown stack: ' + id);
    const listed = new Set(b.component_ids);
    for (const id of b.component_ids) {
      const owner = owners.get(id);
      if (!owner || !b.stack_ids.includes(owner)) reject('Component outside selected stacks: ' + id);
    }
    for (const { component_id: id } of b.exclusions) {
      if (!owners.has(id)) reject('Unknown or unowned exclusion: ' + id);
      if (listed.has(id)) reject('Repeated or conflicting boundary component: ' + id);
      listed.add(id);
    }
    const edges = new Map<string, Set<string>>();
    const links = new Set<string>();
    for (const link of b.inheritance) {
      const { consumer_id, provider_id, service_id, acceptance } = link;
      const key = JSON.stringify([consumer_id, provider_id, service_id]);
      if (links.has(key)) reject('Duplicate inheritance: ' + key);
      links.add(key);
      const provider = stacks.get(provider_id);
      const consumer = stacks.get(consumer_id);
      if (!provider || !consumer || !b.stack_ids.includes(consumer_id)) {
        reject('Unknown provider or out-of-scope consumer: ' + key);
        continue;
      }
      const offered = provider.services.find(s => s.service_id === service_id);
      if (offered?.revision !== link.service_revision) reject('Unknown service or stale revision: ' + key);
      if (acceptance.provider !== provider.owner || acceptance.consumer !== consumer.owner) {
        reject('Acceptance must name both stack owners: ' + key);
      }
      const providers = edges.get(consumer_id) ?? new Set<string>();
      providers.add(provider_id);
      edges.set(consumer_id, providers);
    }
    if (hasCycle(edges)) reject('Inheritance cycle in boundary ' + b.boundary_id);
  }
});

export type Topology = z.infer<typeof topologySchema>;

export function explainBoundary(data: Topology, record: Topology['boundaries'][number]) {
  const stacks = new Map(data.stacks.map(s => [s.stack_id, s]));
  const dependencies = record.inheritance.map(agreement => {
    const provider = stacks.get(agreement.provider_id)!;
    return {
      agreement, provider_owner: provider.owner,
      consumer_owner: stacks.get(agreement.consumer_id)!.owner,
      service: provider.services.find(s => s.service_id === agreement.service_id)!,
    };
  });
  return { boundary: record, dependencies };
}

export function checkRevisions(previous: Topology | undefined, next: Topology | undefined) {
  if (!previous || !next) return;
  function check(old: { revision: number } | undefined, current: { revision: number }, label: string) {
    if (old && (current.revision < old.revision ||
      (current.revision === old.revision && !isDeepStrictEqual(old, current)))) {
      throw new Error('Increase revision for ' + label);
    }
  }
  for (const scope of next.boundaries) {
    check(previous.boundaries.find(b => b.boundary_id === scope.boundary_id), scope, scope.boundary_id);
  }
  for (const stack of next.stacks) {
    const old = previous.stacks.find(s => s.stack_id === stack.stack_id);
    for (const item of stack.services) {
      check(old?.services.find(s => s.service_id === item.service_id), item, stack.stack_id + '/' + item.service_id);
    }
  }
}
