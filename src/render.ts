import type { Workspace } from './workspace-schema.js';
import { yaml } from './workspace.js';

function csvField(value: string) {
  // Spreadsheet viewers may evaluate cells beginning with a formula character.
  const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function csv(ws: Workspace) {
  const rows = ws.implementations.map(row => {
    const active = row.applicability === 'applicable' ? row : undefined;
    return [
      row.objective_id, row.applicability,
      row.applicability === 'undetermined' ? '' : row.applicability_rationale ?? '',
      active?.status ?? '', active?.responsibility ?? '', active?.conformity_statement ?? '',
      JSON.stringify(active?.component_ids ?? []),
      JSON.stringify(row.applicability === 'undetermined' ? [] : row.evidence ?? []),
    ];
  });
  const header = 'objective_id,applicability,applicability_rationale,status,responsibility,conformity_statement,component_ids,evidence';
  return [header, ...rows.map(row => row.map(csvField).join(','))].join('\r\n') + '\r\n';
}

function markdown(ws: Workspace) {
  const lines = ['# ' + ws.customer_name, ''];
  if (ws.boundary) lines.push(ws.boundary, '');
  for (const row of ws.implementations) {
    lines.push('## ' + row.objective_id, '', 'Applicability: ' + row.applicability, '');
    if (row.applicability === 'undetermined') continue;
    if (row.applicability_rationale) lines.push(row.applicability_rationale, '');
    if (row.applicability === 'applicable') {
      lines.push('Status: ' + row.status, '');
      if (row.responsibility) lines.push('Responsibility: ' + row.responsibility, '');
      if (row.conformity_statement) lines.push(row.conformity_statement, '');
      if (row.component_ids.length) lines.push('Components: ' + row.component_ids.join(', '), '');
    }
    for (const link of row.evidence ?? []) {
      lines.push(link.status === 'missing' ? '- Missing: ' + link.needed :
        '- ' + [link.evidence_id, link.status, link.assessment_method, link.scope, link.reviewer].filter(Boolean).join(' · '));
    }
    if (row.evidence?.length) lines.push('');
  }
  return lines.join('\n');
}

export function render(ws: Workspace, format: string) {
  switch (format) {
    case 'json': return JSON.stringify(ws, null, 2) + '\n';
    case 'yaml': return yaml(ws);
    case 'markdown': return markdown(ws);
    case 'csv': return csv(ws);
    default: throw new Error('Export format must be json, yaml, markdown or csv.');
  }
}
