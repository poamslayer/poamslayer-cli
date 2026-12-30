import { expect, test } from 'vitest';
import { render } from '../src/render.js';
import type { Workspace } from '../src/workspace-schema.js';

const workspace: Workspace = {
  schema_version: 1, customer_name: 'Office', components: [], poams: [], evidence: [],
  implementations: [
    { objective_id: '3.1.1[a]', applicability: 'undetermined' },
    { objective_id: '3.1.1[b]', applicability: 'not_applicable', applicability_rationale: 'No "service", accounts' },
    {
      objective_id: '3.1.1[c]', applicability: 'applicable', status: 'planned',
      conformity_statement: '=1+1', component_ids: [], evidence: [{ status: 'missing', needed: 'Device list' }],
    },
  ],
};

test('CSV escapes quotes and neutralizes spreadsheet formulas without editing the input', () => {
  const csv = render(workspace, 'csv');
  expect(csv).toContain('"No ""service"", accounts"');
  expect(csv).toContain(`"'=1+1"`);
  expect(JSON.parse(render(workspace, 'json'))).toEqual(workspace);
});

test('reports preserve missing evidence and undecided applicability', () => {
  const text = render(workspace, 'markdown');
  expect(text).toContain('Applicability: undetermined');
  expect(text).toContain('Missing: Device list');
  expect(text).not.toMatch(/verified|implemented|score/i);
  expect(() => render(workspace, 'unknown')).toThrow(/format/);
});
