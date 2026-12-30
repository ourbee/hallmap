/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  HeightRule,
  Packer,
  PageOrientation,
  Paragraph,
  Table,
  TableLayoutType,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  BENCH_GAP,
  BENCH_LABEL_H,
  COLUMN_GAP,
  COLUMN_LABEL_H,
  LAYOUT_MARGIN,
  fitLayout,
  layoutPages,
  rowCount,
  seatRollLines,
} from './benchLayout';
import type { BenchLayout, LayoutFit, PlacedBench, PlacedColumn } from './benchLayout';
import type { SheetModel } from './exportModel';

const LABEL_WIDTH = 28; // percent
const FONT = 'Times New Roman';

function labelCell(text: string): TableCell {
  return new TableCell({
    width: { size: LABEL_WIDTH, type: WidthType.PERCENTAGE },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 120, bottom: 120, left: 120, right: 120 },
    children: [new Paragraph({ children: [new TextRun({ text, bold: true, font: FONT, size: 22 })] })],
  });
}

function valueCell(paragraphs: Paragraph[]): TableCell {
  return new TableCell({
    width: { size: 100 - LABEL_WIDTH, type: WidthType.PERCENTAGE },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 120, bottom: 120, left: 160, right: 120 },
    children: paragraphs.length > 0 ? paragraphs : [new Paragraph('')],
  });
}

function textPara(text: string, opts: { bold?: boolean; size?: number; spacing?: number } = {}): Paragraph {
  return new Paragraph({
    spacing: { after: opts.spacing ?? 60, line: 300 },
    children: [new TextRun({ text, bold: opts.bold ?? false, font: FONT, size: opts.size ?? 22 })],
  });
}

function rollPara(text: string): Paragraph {
  // Generous line spacing and letter spacing so roll numbers never look crowded
  return new Paragraph({
    spacing: { after: 100, line: 380 },
    children: [new TextRun({ text, font: 'Courier New', size: 22, bold: true })],
  });
}

function simpleRow(label: string, value: string): TableRow {
  return new TableRow({ children: [labelCell(label), valueCell(value ? [textPara(value)] : [])] });
}

function blankRow(label: string, height = 500): TableRow {
  return new TableRow({
    height: { value: height, rule: 'atLeast' },
    children: [labelCell(label), valueCell([])],
  });
}

function sheetChildren(m: SheetModel): (Paragraph | Table)[] {
  const heading = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [new TextRun({ text: m.centreName || 'Examination Centre', bold: true, font: FONT, size: 30 })],
    }),
    ...(m.centreAddress
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 40 },
            children: [new TextRun({ text: m.centreAddress, font: FONT, size: 22 })],
          }),
        ]
      : []),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [new TextRun({ text: m.examName, bold: true, font: FONT, size: 24 })],
    }),
  ];

  const rollParagraphs: Paragraph[] = [];
  for (const block of m.rollBlocks) {
    rollParagraphs.push(textPara(`${block.label} (${block.count})`, { bold: true, spacing: 40 }));
    for (const line of block.lines) rollParagraphs.push(rollPara(line));
  }

  const tableRows = [
    simpleRow('Date & Day', m.dateDay),
    simpleRow('Time', m.timeSlot || m.session),
    simpleRow('Room No.', m.roomNoDisplay),
    simpleRow('Subject(s) & Code(s)', m.subjects.join(';  ')),
    new TableRow({ children: [labelCell('Roll Numbers (subject-wise)'), valueCell(rollParagraphs)] }),
    simpleRow('Total Number of Students', String(m.total)),
  ];
  if (m.showAttendance) {
    tableRows.push(
      blankRow('Total Present'),
      blankRow('Total Absent (with roll numbers of absent candidates)', 900),
      blankRow('Signature of Invigilators', 900),
    );
  }

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6 },
      bottom: { style: BorderStyle.SINGLE, size: 6 },
      left: { style: BorderStyle.SINGLE, size: 6 },
      right: { style: BorderStyle.SINGLE, size: 6 },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 6 },
      insideVertical: { style: BorderStyle.SINGLE, size: 6 },
    },
    rows: tableRows,
  });

  const children: (Paragraph | Table)[] = m.includeSeating ? [...heading, table] : [];

  if (m.benchPlan && !m.benchLayout) {
    children.push(
      new Paragraph({
        spacing: { before: 300, after: 120 },
        children: [new TextRun({ text: `Bench Plan — Room ${m.roomNumber}`, bold: true, font: FONT, size: 26 })],
        heading: HeadingLevel.HEADING_2,
        pageBreakBefore: m.includeSeating,
      }),
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: [m.dateDay, m.timeSlot || m.session, m.examName].filter(Boolean).join('   •   '),
            font: FONT,
            size: 20,
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4 },
          bottom: { style: BorderStyle.SINGLE, size: 4 },
          left: { style: BorderStyle.SINGLE, size: 4 },
          right: { style: BorderStyle.SINGLE, size: 4 },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4 },
          insideVertical: { style: BorderStyle.SINGLE, size: 4 },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 16, type: WidthType.PERCENTAGE },
                children: [textPara('Bench', { bold: true })],
              }),
              new TableCell({
                width: { size: 84, type: WidthType.PERCENTAGE },
                children: [textPara('Seats (roll — subject)', { bold: true })],
              }),
            ],
          }),
          ...m.benchPlan.map(
            (bench, i) =>
              new TableRow({
                children: [
                  new TableCell({ children: [textPara(String(i + 1))] }),
                  new TableCell({
                    children: [
                      bench.length > 0
                        ? rollPara(bench.map((s) => `${s.roll} (${s.subjectCode})`).join('    '))
                        : textPara('— empty —'),
                    ],
                  }),
                ],
              }),
          ),
        ],
      }),
    );
  }

  return children;
}

// --- Bench plan drawn as a room, on a page of its own ---

const LAYOUT_FONT = 'Arial';
const twips = (mm: number) => Math.round(mm * 56.7);
const halfPoints = (pt: number) => Math.floor(pt * 2);
const noLine = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const line = { style: BorderStyle.SINGLE, size: 8, color: '000000' };
const thinLine = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const noBorders = { top: noLine, bottom: noLine, left: noLine, right: noLine };
const noMargins = { top: 0, bottom: 0, left: 0, right: 0 };

function layoutPara(text: string, size: number, opts: { bold?: boolean; align?: 'left' | 'center' | 'right'; after?: number } = {}) {
  return new Paragraph({
    alignment: opts.align ?? 'center',
    spacing: { before: 0, after: opts.after ?? 0 },
    children: [new TextRun({ text, bold: opts.bold, font: LAYOUT_FONT, size: halfPoints(size) })],
  });
}

function roomPageChildren(m: SheetModel, layout: BenchLayout, fit: LayoutFit, continued: boolean): (Paragraph | Table)[] {
  const width = twips(fit.pageW - 2 * LAYOUT_MARGIN);
  const seatW = twips(fit.seatW);
  const gapW = twips(COLUMN_GAP);
  const when = [m.dateDay, m.timeSlot].filter(Boolean).join(', ');

  const roomCell = (text: string, share: number, align: 'left' | 'center' | 'right', bold: boolean) =>
    new TableCell({
      width: { size: Math.round(width * share), type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 80, bottom: 80, left: 140, right: 140 },
      children: [layoutPara(text, 11, { bold, align })],
    });
  const shares = [0.28, 0.54, 0.18];
  const roomLine = new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: shares.map((s) => Math.round(width * s)),
    layout: TableLayoutType.FIXED,
    borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: noLine, insideVertical: noLine },
    rows: [
      new TableRow({
        children: [
          roomCell(`Room ${m.roomNoDisplay}${continued ? ' (contd.)' : ''}`, shares[0], 'left', true),
          roomCell(when, shares[1], 'center', false),
          roomCell(`Total: ${m.total}`, shares[2], 'right', true),
        ],
      }),
    ],
  });
  const board = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 200, after: 120 },
    indent: { left: Math.round(width * 0.3), right: Math.round(width * 0.3) },
    border: { top: line, bottom: line, left: line, right: line },
    children: [new TextRun({ text: 'WHITEBOARD', bold: true, font: LAYOUT_FONT, size: 18 })],
  });

  const gapCell = () => new TableCell({ width: { size: gapW, type: WidthType.DXA }, borders: noBorders, children: [layoutPara('', 2)] });
  const wideCell = (text: string, size: number, align: 'left' | 'center', seats: number) =>
    new TableCell({
      columnSpan: seats,
      width: { size: seatW * seats, type: WidthType.DXA },
      borders: noBorders,
      margins: noMargins,
      verticalAlign: VerticalAlign.BOTTOM,
      children: [layoutPara(text, size, { bold: true, align })],
    });
  const labelCells = (bench: PlacedBench | undefined, { seats }: PlacedColumn) => [wideCell(bench?.name ?? '', 8, 'left', seats)];
  const seatCells = (bench: PlacedBench | undefined, { seats }: PlacedColumn) =>
    Array.from({ length: seats }, (_, i) => {
      const s = bench?.seats[i];
      return new TableCell({
        width: { size: seatW, type: WidthType.DXA },
        borders: bench
          ? { top: line, bottom: line, left: i === 0 ? line : thinLine, right: i === seats - 1 ? line : thinLine }
          : noBorders,
        margins: noMargins,
        verticalAlign: VerticalAlign.CENTER,
        children: s
          ? [
              ...seatRollLines(s.roll, fit.splitRolls).map((l) => layoutPara(l, fit.rollFont, { bold: true })),
              layoutPara(s.subjectCode, fit.codeFont),
            ]
          : [layoutPara('', fit.codeFont)],
      });
    });
  const row = (height: number, r: number, cells: (bench: PlacedBench | undefined, column: PlacedColumn) => TableCell[]) =>
    new TableRow({
      cantSplit: true,
      height: { value: twips(height), rule: HeightRule.EXACT },
      children: layout.flatMap((column, c) => [...(c > 0 ? [gapCell()] : []), ...cells(column.benches[r], column)]),
    });

  const columnWidths = layout.flatMap((column, c) => [...(c > 0 ? [gapW] : []), ...Array<number>(column.seats).fill(seatW)]);
  const benches = new Table({
    alignment: AlignmentType.CENTER,
    width: { size: columnWidths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: { ...noBorders, insideHorizontal: noLine, insideVertical: noLine },
    rows: [
      row(COLUMN_LABEL_H, 0, (bench, c) => [wideCell(bench ? `Column ${c.letter}` : '', 10, 'center', c.seats)]),
      ...Array.from({ length: rowCount(layout) }, (_, r) => r).flatMap((r) => [
        row(BENCH_LABEL_H + BENCH_GAP, r, labelCells),
        row(fit.rowH - BENCH_LABEL_H - BENCH_GAP, r, seatCells),
      ]),
    ],
  });

  return [
    layoutPara(m.centreName || 'Examination Centre', 14, { bold: true, after: 20 }),
    layoutPara(m.examName, 10, { after: 80 }),
    roomLine,
    continued ? layoutPara('', 6) : board,
    benches,
    layoutPara('', 1), // Word wants a paragraph after a table
  ];
}

function roomPageSections(m: SheetModel) {
  if (!m.benchLayout) return [];
  const fit = fitLayout(m.benchLayout);
  const margin = twips(LAYOUT_MARGIN);
  return layoutPages(m.benchLayout, fit.rowsPerPage).map((page, i) => ({
    properties: {
      page: {
        margin: { top: margin, bottom: margin, left: margin, right: margin, header: 0, footer: 0 },
        size: {
          width: twips(210),
          height: twips(297),
          orientation: fit.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
        },
      },
    },
    children: roomPageChildren(m, page, fit, i > 0),
  }));
}

export async function buildDocx(models: SheetModel[]): Promise<Blob> {
  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: models.flatMap((m) => {
      const children = sheetChildren(m);
      const sheet = {
        properties: {
          page: { margin: { top: 720, bottom: 720, left: 900, right: 900 } },
        },
        children,
      };
      return [...(children.length > 0 ? [sheet] : []), ...roomPageSections(m)];
    }),
  });
  return Packer.toBlob(doc);
}
