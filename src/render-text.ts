import { createResolver } from './resolver.js';
import { families, planeTable, type Block, type Cell, type DocumentContent } from './render-content.js';
import type { WorkspaceControl } from './workspace-read.js';
import type { Environment } from './workspace-schema.js';

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, char => entities[char]);
const htmlText = (text: string) => escape(text).replace(/\r?\n/g, '<br>');

const css = `
  :root { color-scheme: light; font-family: system-ui, sans-serif; color: #192735; background: #f4f6f8; }
  body { margin: 0; }
  main { background: white; max-width: 78rem; margin: 0 auto; padding: clamp(1rem, 4vw, 3rem); }
  h1, h2, h3, h4 { line-height: 1.2; color: #162f4a; margin-bottom: .55em; }
  h1 { font-size: clamp(1.8rem, 4vw, 2.6rem); margin-top: 0; }
  h2 { margin-top: 2em; padding-bottom: .35em; border-bottom: 1px solid #b6c6d6; }
  h3, h4 { margin-top: 1.4em; }
  p { max-width: 85ch; line-height: 1.55; margin: .5em 0; overflow-wrap: anywhere; }
  .customer { color: #46617b; font-size: 1.15rem; }
  .table-wrap { overflow-x: auto; margin: 1em 0; }
  table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: .88rem; }
  th, td { padding: .65rem .75rem; text-align: left; vertical-align: top; border-bottom: 1px solid #dce4ec; }
  th { background: #16334f; color: white; }
  tbody tr:nth-child(even) { background: #f4f7fa; }
  td { overflow-wrap: anywhere; }
  a { color: #115890; }
  .filters { display: flex; flex-wrap: wrap; gap: 1rem; margin-top: 1rem; }
  .filters label { display: grid; gap: .25em; font-weight: 600; font-size: .9rem; }
  select { max-width: 17rem; font: inherit; padding: .4em; }
  .matrix { height: 560px; overflow: auto; border: 1px solid #b6c6d6; }
  .matrix table { min-width: 60rem; }
  .matrix th { position: sticky; top: 0; }
  .objective { min-width: 15rem; }
  @media print { body { background: white; } main { padding: 0; } thead { display: table-header-group; }
    h2, h3, h4 { break-after: avoid; } .table-wrap { overflow: visible; } .matrix { height: auto; } }
`;

function page(title: string, customer: string, content: string, script = '') {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} | ${escape(customer)}</title><style>${css}</style></head>
<body><main><h1>${escape(title)}</h1><p class="customer">${htmlText(customer)}</p>${content}</main>${script}</body></html>\n`;
}

function htmlCell(cell: Cell) {
  if (typeof cell === 'string') return htmlText(cell);
  return cell.map(({ text, link }) => link ? `<a href="${escape(link)}">${htmlText(text)}</a>` : htmlText(text)).join('<br>');
}

function tableHead(headers: string[]) {
  return `<thead><tr>${headers.map(header => `<th scope="col">${escape(header)}</th>`).join('')}</tr></thead>`;
}

function htmlBlock(block: Block): string {
  switch (block.kind) {
    case 'heading': return `<h${block.level}>${htmlText(block.text)}</h${block.level}>`;
    case 'paragraph': return `<p>${htmlText(block.text)}</p>`;
    case 'table': return `<div class="table-wrap"><table>${tableHead(block.headers)}<tbody>${block.rows.map(row =>
      `<tr>${row.map(cell => `<td>${htmlCell(cell)}</td>`).join('')}</tr>`).join('\n')}</tbody></table></div>`;
  }
}

export function html(document: DocumentContent) {
  return page(document.title, document.customer, document.blocks.map(htmlBlock).join('\n'));
}

const markdownText = (text: string) => escape(text).replace(/[\\`*_{}\[\]#!|+~]/g, '\\$&');
const markdownCell = (cell: Cell) => (typeof cell === 'string' ? markdownText(cell)
  : cell.map(({ text, link }) => link ? `[${markdownText(text)}](${link})` : markdownText(text)).join('<br>'))
  .replace(/\r?\n/g, '<br>');

export function markdown(document: DocumentContent) {
  return [`# ${markdownText(document.title)}`, markdownText(document.customer), ...document.blocks.map(block => {
    switch (block.kind) {
      case 'heading': return `${'#'.repeat(block.level)} ${markdownText(block.text).replace(/\r?\n/g, ' ')}`;
      case 'paragraph': return markdownText(block.text);
      case 'table': return [block.headers, block.headers.map(() => '---'), ...block.rows]
        .map(row => `| ${row.map(markdownCell).join(' | ')} |`).join('\n');
    }
  })].join('\n\n') + '\n';
}

const matrixScript = `<script>
  const filters = document.querySelector('.filters');
  const rows = Array.from(document.querySelectorAll('.matrix tbody tr'), row => ({
    row, products: JSON.parse(row.dataset.products), pptdf: JSON.parse(row.dataset.pptdf),
  }));
  const count = document.querySelector('#visible-count');
  filters.addEventListener('submit', event => event.preventDefault());
  filters.addEventListener('change', () => {
    const { product, family, pptdf, odp } = Object.fromEntries(new FormData(filters));
    let visible = 0;
    for (const entry of rows) {
      const { row } = entry;
      row.hidden = !((!product || entry.products.includes(product)) &&
        (!family || row.dataset.family === family) && (!pptdf || entry.pptdf.includes(pptdf)) &&
        (!odp || row.dataset.odp === odp || (odp === 'required' && row.dataset.odp !== 'no')));
      if (!row.hidden) visible++;
    }
    count.textContent = visible + ' of ' + rows.length + ' objectives';
  });
</script>`;

export function matrix(environment: Environment, controls: WorkspaceControl[]) {
  const resolve = createResolver(environment);
  const products = [...new Set(Object.values(environment.control_planes).map(plane => plane.product))].sort();
  const filter = (name: string, label: string, options: [string, string][]) =>
    `<label>${label}<select name="${name}"><option value="">All</option>${options.map(([value, label]) =>
      `<option value="${escape(value)}">${escape(label)}</option>`).join('')}</select></label>`;
  const choices = (values: string[]): [string, string][] => values.map(value => [value, value]);
  const rows = controls.flatMap(({ control, state }) => control.objectives.map(row => {
    const item = state.objectives[row.objective_id];
    const applicable = new Set(resolve(row).products);
    products.filter(product => item.mechanism.toLowerCase().includes(product.toLowerCase())).forEach(product => applicable.add(product));
    const odp = item.odp_required ? item.odp_value.trim() ? 'recorded' : 'blank' : 'no';
    const columns = [control.familyName, [...applicable].join(', ') || '—', item.pptdf.join(', '),
      item.odp_required ? `${row.odp_parameter}: ${item.odp_value.trim() || 'Unresolved'}` : '—', item.status,
      item.responsibility, item.owner || '—', item.mechanism || '—'];
    return `<tr data-products="${escape(JSON.stringify([...applicable]))}" data-family="${escape(control.familyName)}" data-pptdf="${escape(JSON.stringify(item.pptdf))}" data-odp="${odp}">
      <td class="objective"><strong>${escape(row.objective_id)} · ${escape(state.title)}</strong><br>${htmlText(row.objective_text)}</td>${columns.map(cell => `<td>${htmlText(cell)}</td>`).join('')}</tr>`;
  }));
  const content = `<p>${htmlText(environment.customer.boundary)}</p><h2>Control Planes</h2>${htmlBlock(planeTable(environment))}
  <form class="filters">${filter('product', 'Product', choices(products))}
  ${filter('family', 'Family', choices([...families(controls).keys()]))}
  ${filter('pptdf', 'PPTDF', choices(['People', 'Process', 'Technology', 'Data', 'Facility']))}
  ${filter('odp', 'ODP', [['required', 'Required'], ['recorded', 'Value recorded'], ['blank', 'Blank value'], ['no', 'Not required']])}</form>
  <p id="visible-count" role="status">${rows.length} of ${rows.length} objectives</p>
  <div class="table-wrap matrix" tabindex="0" role="region" aria-label="Assessment objectives">
  <table>${tableHead(['Objective', 'Family', 'Applicable Products', 'PPTDF', 'ODP', 'Status', 'Responsibility', 'Owner', 'Mechanism'])}
  <tbody>${rows.join('\n')}</tbody></table></div>`;
  return page('Control Applicability Matrix', environment.customer.name, content, matrixScript);
}
