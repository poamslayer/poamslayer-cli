import {
  Document, ExternalHyperlink, Footer, HeadingLevel, Packer, PageNumber, Paragraph, Table, TableCell, TableLayoutType,
  TableRow, TextRun, WidthType, type ParagraphChild,
} from 'docx';
import type { Cell, DocumentContent } from './render-content.js';

function runs(text: string, bold = false): TextRun[] {
  return text.split(/\r?\n/).map((line, index) => new TextRun({ text: line, break: index ? 1 : 0, bold }));
}

function cellParagraphs(cell: Cell, header: boolean) {
  const lines = typeof cell === 'string' ? [{ text: cell }] : cell;
  return lines.map(({ text, link }) => {
    const children: ParagraphChild[] = link
      ? [new ExternalHyperlink({ link, children: [new TextRun({ text, style: 'Hyperlink' })] })]
      : runs(text, header);
    return new Paragraph({ children, spacing: { after: 65 } });
  });
}

export function word(content: DocumentContent) {
  const headings = { 2: HeadingLevel.HEADING_1, 3: HeadingLevel.HEADING_2, 4: HeadingLevel.HEADING_3 } as const;
  const children: (Paragraph | Table)[] = [
    new Paragraph({ children: runs(content.title), heading: HeadingLevel.TITLE }),
    new Paragraph({ children: runs(content.customer), style: 'Subtitle' }),
  ];
  for (const block of content.blocks) {
    switch (block.kind) {
      case 'heading':
        children.push(new Paragraph({ children: runs(block.text), heading: headings[block.level], keepNext: true }));
        break;
      case 'paragraph':
        children.push(new Paragraph({ children: runs(block.text) }));
        break;
      case 'table': {
        const weights = block.widths ?? block.headers.map(() => 1);
        const proportions = weights.reduce((a, b) => a + b, 0);
        const widths = weights.map(weight => Math.floor(10080 * weight / proportions));
        const rows = [block.headers, ...block.rows].map((cells, index) => new TableRow({
          tableHeader: index === 0,
          children: cells.map((cell, column) => new TableCell({
            width: { size: widths[column], type: WidthType.DXA },
            shading: { fill: index === 0 ? 'DBE7F2' : index % 2 ? 'FFFFFF' : 'F4F7FA' },
            children: cellParagraphs(cell, index === 0),
          })),
        }));
        children.push(new Table({
          rows, columnWidths: widths, layout: TableLayoutType.FIXED,
          width: { size: 100, type: WidthType.PERCENTAGE },
          margins: { top: 75, bottom: 20, left: 90, right: 90 },
        }));
        break;
      }
    }
  }

  return Packer.toBuffer(new Document({
    title: content.title,
    subject: content.customer,
    creator: 'POAMSlayer',
    styles: { default: { document: { run: { font: 'Calibri', size: 21 }, paragraph: { spacing: { after: 95 } } } } },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { left: 1080, right: 1080, top: 1000, bottom: 1000 } } },
      children,
      footers: { default: new Footer({ children: [new Paragraph({
        children: [new TextRun({ children: ['Page ', PageNumber.CURRENT] })],
        alignment: 'right',
      })] }) },
    }],
  }));
}
