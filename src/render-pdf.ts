import PDFDocument from 'pdfkit';
import type { Cell, DocumentContent } from './render-content.js';

type Pdf = InstanceType<typeof PDFDocument>;
type Line = { text: string; link?: string };

function wrap(doc: Pdf, text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const combined = line ? `${line} ${word}` : word;
      if (doc.widthOfString(combined) <= width) {
        line = combined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      if (doc.widthOfString(word) <= width) {
        line = word;
        continue;
      }
      for (const character of word) {
        if (line && doc.widthOfString(line + character) > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawTable(doc: Pdf, headers: string[], rows: Cell[][], weights: number[]) {
  const left = doc.page.margins.left;
  const pageWidth = doc.page.width - left - doc.page.margins.right;
  const sum = weights.reduce((total, width) => total + width, 0);
  const columns = weights.map(weight => pageWidth * weight / sum);
  const lineHeight = 12;
  const padding = 5;
  const end = doc.page.height - doc.page.margins.bottom;
  const linesFor = (cell: Cell, width: number): Line[] =>
    (typeof cell === 'string' ? [{ text: cell }] : cell).flatMap(({ text, link }) =>
      wrap(doc, text, width - 2 * padding).map(text => ({ text, link })));

  function draw(cells: Line[][], lineCount: number, background: string, foreground: string) {
    const start = doc.y;
    const height = lineCount * lineHeight + 2 * padding;
    doc.rect(left, start, pageWidth, height).fill(background);
    let x = left;
    cells.forEach((lines, column) => {
      lines.forEach(({ text, link }, index) => {
        doc.fillColor(link ? '#115890' : foreground).text(text, x + padding, start + padding + index * lineHeight,
          { lineBreak: false, link, underline: !!link });
      });
      x += columns[column];
    });
    doc.x = left;
    doc.y = start + height;
  }

  doc.font('Helvetica-Bold').fontSize(8.5);
  const header = headers.map((cell, index) => linesFor(cell, columns[index]));
  const headerLines = Math.max(...header.map(cell => cell.length));
  function drawHeader() {
    doc.font('Helvetica-Bold').fontSize(8.5);
    draw(header, headerLines, '#16334f', '#ffffff');
    doc.font('Helvetica').fontSize(8.5);
  }
  if (doc.y + (headerLines + 2) * lineHeight + 4 * padding > end) doc.addPage();
  drawHeader();

  rows.forEach((row, index) => {
    const cells = row.map((cell, column) => linesFor(cell, columns[column]));
    const total = Math.max(...cells.map(cell => cell.length));
    const usableLines = () => Math.floor((end - doc.y - 2 * padding) / lineHeight);
    const freshLines = Math.floor((end - doc.page.margins.top - headerLines * lineHeight - 4 * padding) / lineHeight);
    if (usableLines() < Math.min(total, freshLines)) {
      doc.addPage();
      drawHeader();
    }
    for (let offset = 0; offset < total;) {
      if (usableLines() < 1) {
        doc.addPage();
        drawHeader();
      }
      const count = Math.min(usableLines(), total - offset);
      draw(cells.map(cell => cell.slice(offset, offset + count)), count, index % 2 ? '#f4f7fa' : '#ffffff', '#192735');
      offset += count;
    }
  });
  doc.y += 6;
}

export function pdf(content: DocumentContent): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER', margins: { top: 44, bottom: 44, left: 42, right: 42 },
      info: { Title: content.title, Subject: content.customer, Author: 'POAMSlayer' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);

    doc.font('Helvetica-Bold').fontSize(23).fillColor('#162f4a').text(content.title);
    doc.font('Helvetica').fontSize(13).fillColor('#46617b').text(content.customer).moveDown();
    for (const block of content.blocks) {
      switch (block.kind) {
        case 'heading': {
          const size = { 2: 17, 3: 13, 4: 11 }[block.level];
          doc.font('Helvetica-Bold').fontSize(size).fillColor('#162f4a');
          if (doc.y + doc.heightOfString(block.text) + 32 > doc.page.height - doc.page.margins.bottom) doc.addPage();
          doc.moveDown(0.4).text(block.text).moveDown(0.25);
          break;
        }
        case 'paragraph':
          doc.font('Helvetica').fontSize(10).fillColor('#192735').text(block.text, { lineGap: 2 }).moveDown(0.25);
          break;
        case 'table':
          drawTable(doc, block.headers, block.rows, block.widths ?? block.headers.map(() => 1));
          break;
      }
    }
    doc.end();
  });
}
