import { renderCsv } from './render-csv.js';
import { diagram, register, readiness } from './reports.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Dataset } from './data.js';
import { buildPlan, evidenceMatrix, ssp, type DocumentContent } from './render-content.js';
import { html, markdown, matrix } from './render-text.js';
import { evidenceFile, loadWorkspace } from './workspace-read.js';

const formats = {
  flows: ['mmd'],
  poam: ['md', 'html', 'docx', 'pdf', 'csv'],
  scorecard: ['md','html','docx','pdf'],
  readiness: ['md','html','docx','pdf'],
  ssp: ['md', 'html', 'docx', 'pdf'],
  'evidence-matrix': ['html', 'docx', 'pdf', 'csv'],
  matrix: ['html', 'csv'],
  'build-plan': ['md', 'html', 'csv'],
} as const;

function writeExport(path: string, bytes: Buffer) {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true });
  const staged = join(directory, `.poamslayer-render-${randomUUID()}`);
  try {
    writeFileSync(staged, bytes, { flag: 'wx' });
    renameSync(staged, path);
  } catch (error) {
    try { unlinkSync(staged); } catch { /* The output may not have been staged. */ }
    throw error;
  }
}

async function encode(content: DocumentContent, format: string) {
  switch (format) {
    case 'md': return Buffer.from(markdown(content));
    case 'html': return Buffer.from(html(content));
    case 'docx': return (await import('./render-word.js')).word(content);
    case 'pdf': return (await import('./render-pdf.js')).pdf(content);
    default: throw new Error(`Unsupported format "${format}".`);
  }
}

export async function render(data: Dataset, target: string, options: {
  dir: string; out?: string; format?: string; dryRun: boolean;
}) {
  if (!Object.hasOwn(formats, target)) throw new Error(`Unknown render target "${target}". Choose ${Object.keys(formats).join(', ')}.`);
  const allowed: readonly string[] = formats[target as keyof typeof formats];
  const format = options.format ?? allowed[0];
  if (!allowed.includes(format)) throw new Error(`Format "${format}" is unavailable for ${target}. Choose ${allowed.join(', ')}.`);
  const workspace = resolve(options.dir);
  const path = options.out === undefined ? join(workspace, 'exports', `${target}.${format}`) : resolve(options.out);

  const { environment, controls, errors } = loadWorkspace(data, workspace);
  if (!environment || errors.length) {
    throw new Error(`Cannot render workspace: ${errors[0]?.message ?? 'Missing environment.'} Run poamslayer check for the full report.`);
  }

  const objectives = controls.flatMap(({ state }) => Object.values(state.objectives));
  const exceptions = objectives.flatMap(row => row.exceptions);
  const evidence = objectives.flatMap(row => row.evidence);
  const counts = {
    families: new Set(controls.map(({ control }) => control.family)).size,
    controls: controls.length,
    objectives: objectives.length,
    assets: environment.assets.length,
    control_planes: Object.keys(environment.control_planes).length,
    evidence: evidence.length,
    missing_evidence: evidence.filter(item => !evidenceFile(workspace, item.path)).length,
    exceptions: exceptions.length,
    planned_objectives: objectives.filter(row => row.status === 'planned').length,
    planned_exceptions: exceptions.filter(item => item.status === 'planned').length,
  };
  const summary = { target, format, path, counts, dry_run: options.dryRun };
  if (options.dryRun) return summary;

  let bytes: Buffer;
  if (format === 'csv') {
    bytes = renderCsv(target, environment, controls, workspace);
  } else switch (target) {
    case 'flows':
      bytes = Buffer.from(diagram(environment));
      break;
    case 'poam':
      bytes = await encode(register(environment),format);
      break;
    case 'scorecard':
    case 'readiness':
      bytes = await encode(readiness(environment,controls,workspace,target === 'scorecard'),format);
      break;
    case 'matrix':
      bytes = Buffer.from(matrix(environment, controls));
      break;
    case 'ssp':
      bytes = await encode(ssp(environment, controls), format);
      break;
    case 'evidence-matrix':
      bytes = await encode(evidenceMatrix(environment, controls, workspace, path), format);
      break;
    default:
      bytes = await encode(buildPlan(environment, controls), format);
  }
  writeExport(path, bytes);
  return { ...summary, bytes: bytes.length };
}
