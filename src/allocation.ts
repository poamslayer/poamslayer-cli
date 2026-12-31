import { z } from 'zod';
import { text } from './data.js';
import type { Workspace } from './workspace-schema.js';

const revision = z.number().int().positive();
export const allocationSchema = z.strictObject({
  boundary_id: text, boundary_revision: revision, provider_id: text, consumer_id: text,
  service_id: text, service_revision: revision, rationale: text,
});

export function allocationReview(ws: Workspace, objective: string, boundaryId?: string) {
  const impl = ws.implementations.find(i => i.objective_id === objective);
  if (impl?.applicability !== 'applicable') return [];
  const links = (impl.allocations ?? []).filter(a => !boundaryId || a.boundary_id === boundaryId);
  if (!links.length) return impl.responsibility === 'inherited' || impl.allocations?.length ? ['missing_allocation'] : [];
  const issues = new Set<string>();
  for (const a of links) {
    const b = ws.topology?.boundaries.find(b => b.boundary_id === a.boundary_id);
    const agreement = b?.inheritance.find(i => i.provider_id === a.provider_id &&
      i.consumer_id === a.consumer_id && i.service_id === a.service_id);
    if (!agreement) issues.add('missing_agreement');
    else if (agreement.service_revision !== a.service_revision) issues.add('service_changed');
    if (b?.revision !== a.boundary_revision) issues.add('boundary_changed');
  }
  return [...issues];
}
