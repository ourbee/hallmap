/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { jsPDF } from 'jspdf';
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
  seatsAcross,
} from './benchLayout';
import type { BenchLayout, LayoutFit } from './benchLayout';
import type { SheetModel } from './exportModel';
import { rollLines } from './rollFormat';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const LABEL_W = 52;
const VALUE_W = PAGE_W - 2 * MARGIN - LABEL_W;
const PAD = 3;

// Base sizing — scaled down automatically when a room's roll list would not
// fit on one A4 page (rooms with many candidates).
const BASE_LINE_H = 7;
const BASE_FONT = 10.5;
const MONO_CHAR_SPACE = 0.25; // mm of extra tracking between roll digits
// Try full size first; shrink in steps. 0.66 still prints clearly on A4.
const FIT_SCALES = [1, 0.9, 0.8, 0.72, 0.66];

const portraitPage = (doc: jsPDF) => doc.addPage('a4', 'portrait');

interface Line {
  text: string;
  bold?: boolean;
  mono?: boolean;
  size?: number;
}

interface Row {
  label: string;
  lines: Line[];
  lineH: number;
  minHeight?: number;
}

function setFont(doc: jsPDF, line: Line) {
  doc.setFont(line.mono ? 'courier' : 'helvetica', line.bold ? 'bold' : 'normal');
  doc.setFontSize(line.size ?? BASE_FONT);
}

function rowHeight(row: Row): number {
  const contentH = row.lines.length * row.lineH + 2 * PAD;
  return Math.max(row.minHeight ?? 0, contentH, row.lineH + 2 * PAD);
}

function drawRow(doc: jsPDF, y: number, row: Row, height: number): void {
  const x = MARGIN;
  doc.setDrawColor(30);
  doc.setLineWidth(0.3);
  doc.rect(x, y, LABEL_W, height);
  doc.rect(x + LABEL_W, y, VALUE_W, height);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const labelLines = doc.splitTextToSize(row.label, LABEL_W - 2 * PAD) as string[];
  labelLines.forEach((l, i) => doc.text(l, x + PAD, y + PAD + 0.65 * row.lineH + i * 5));

  row.lines.forEach((line, i) => {
    setFont(doc, line);
    doc.text(line.text, x + LABEL_W + PAD, y + PAD + 0.65 * row.lineH + i * row.lineH, {
      charSpace: line.mono ? MONO_CHAR_SPACE : 0,
    });
  });
}

// Draw a row, splitting its content across pages when necessary.
function placeRow(doc: jsPDF, y: number, row: Row): number {
  let lines = row.lines;
  let first = true;
  for (;;) {
    const available = PAGE_H - MARGIN - y;
    const fitCount = Math.max(0, Math.floor((available - 2 * PAD) / row.lineH));
    const label = first ? row.label : `${row.label} (contd.)`;
    const need = rowHeight({ ...row, lines });
    if (need <= available) {
      drawRow(doc, y, { ...row, lines, label }, need);
      return y + need;
    }
    if (fitCount < 2) {
      portraitPage(doc);
      y = MARGIN;
      continue;
    }
    drawRow(doc, y, { ...row, lines: lines.slice(0, fitCount), label }, available);
    lines = lines.slice(fitCount);
    first = false;
    portraitPage(doc);
    y = MARGIN;
  }
}

function centred(doc: jsPDF, y: number, text: string, size: number, bold = false, pageW = PAGE_W): number {
  if (!text.trim()) return y;
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(size);
  const wrapped = doc.splitTextToSize(text, pageW - 2 * MARGIN) as string[];
  wrapped.forEach((l, i) => doc.text(l, pageW / 2, y + i * (size * 0.5), { align: 'center' }));
  return y + wrapped.length * (size * 0.5) + 2;
}

// How many characters of monospaced roll text fit in the value column at
// a given scale (courier glyph width ≈ 0.6 × font size, plus tracking).
function monoCharsPerLine(scale: number): number {
  const charW = BASE_FONT * scale * 0.6 * 0.3528 + MONO_CHAR_SPACE;
  return Math.floor((VALUE_W - 2 * PAD - 2) / charW);
}

// Subjects side by side, on as many lines as they need.
function subjectLines(doc: jsPDF, subjects: string[], size: number): Line[] {
  const width = VALUE_W - 2 * PAD;
  setFont(doc, { text: '', bold: true, size });
  const lines: string[] = [];
  for (const s of subjects) {
    const joined = lines.length ? `${lines[lines.length - 1]};  ${s}` : s;
    if (lines.length && doc.getTextWidth(`${joined};`) <= width) lines[lines.length - 1] = joined;
    else lines.push(s);
  }
  return lines.map((text, i) => ({ text: i < lines.length - 1 ? `${text};` : text, bold: true, size }));
}

// Table rows for the seating sheet at a given scale.
function seatingRows(doc: jsPDF, m: SheetModel, scale: number): Row[] {
  const lineH = BASE_LINE_H * scale;
  const size = BASE_FONT * scale;
  const maxChars = monoCharsPerLine(scale);

  const rolls: Line[] = [];
  for (const block of m.rollBlocks) {
    rolls.push({ text: `${block.label} (${block.count})`, bold: true, size });
    for (const l of rollLines(block.rolls, m.rollDisplay, maxChars)) {
      rolls.push({ text: l, mono: true, bold: true, size });
    }
  }

  const rows: Row[] = [
    { label: 'Date & Day', lineH, lines: [{ text: m.dateDay, size }] },
    { label: 'Time', lineH, lines: [{ text: m.timeSlot || m.session, size }] },
    { label: 'Room No.', lineH, lines: [{ text: m.roomNoDisplay, bold: true, size: Math.max(size, 11) }] },
    { label: 'Subject(s) & Code(s)', lineH, lines: subjectLines(doc, m.subjects, size) },
    { label: 'Roll Numbers (subject-wise)', lineH, lines: rolls },
    { label: 'Total Number of Students', lineH, lines: [{ text: String(m.total), bold: true, size: Math.max(size, 11) }] },
  ];
  if (m.showAttendance) {
    rows.push(
      { label: 'Total Present', lineH, lines: [], minHeight: 14 },
      { label: 'Total Absent (with roll numbers of absent candidates)', lineH, lines: [], minHeight: 24 },
      { label: 'Signature of Invigilators', lineH, lines: [], minHeight: 24 },
    );
  }
  return rows;
}

// One page of the room: names, the room line, the whiteboard and the benches.
function drawRoomPage(doc: jsPDF, m: SheetModel, layout: BenchLayout, fit: LayoutFit, continued: boolean): void {
  const { pageW, pageH, seatW } = fit;
  const width = pageW - 2 * LAYOUT_MARGIN;
  doc.addPage('a4', fit.landscape ? 'landscape' : 'portrait');
  doc.setDrawColor(0);
  let y = centred(doc, LAYOUT_MARGIN + 4, m.centreName || 'Examination Centre', 14, true, pageW);
  y = centred(doc, y, m.examName, 10, false, pageW) - 2;

  // Room, date and total on one line, or the date below when it does not fit
  const room = `Room ${m.roomNoDisplay}${continued ? ' (contd.)' : ''}`;
  const when = [m.dateDay, m.timeSlot].filter(Boolean).join(', ');
  const total = `Total: ${m.total}`;
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  const left = doc.getTextWidth(room);
  const right = doc.getTextWidth(total);
  doc.setFont('helvetica', 'normal');
  const oneLine = doc.getTextWidth(when) + 2 * Math.max(left, right) + 16 <= width;
  doc.setLineWidth(0.3);
  doc.rect(LAYOUT_MARGIN, y, width, oneLine ? 8 : 13.5);
  doc.text(when, pageW / 2, y + (oneLine ? 5.4 : 11), { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(room, LAYOUT_MARGIN + 3, y + 5.4);
  doc.text(total, pageW - LAYOUT_MARGIN - 3, y + 5.4, { align: 'right' });
  y += (oneLine ? 8 : 13.5) + 3;

  if (!continued) {
    doc.setLineWidth(0.5);
    doc.rect(pageW / 2 - width / 5, y, (width * 2) / 5, 6);
    doc.setFontSize(9);
    doc.text('WHITEBOARD', pageW / 2, y + 4.1, { align: 'center' });
    y += 9;
  }

  // Left edge of every column; a column is as wide as its benches
  let x0 = (pageW - seatW * seatsAcross(layout) - (layout.length - 1) * COLUMN_GAP) / 2;
  const columns = layout.map((column) => {
    const placed = { ...column, x: x0, width: seatW * column.seats };
    x0 += placed.width + COLUMN_GAP;
    return placed;
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  for (const c of columns) {
    if (c.benches.length > 0) doc.text(`Column ${c.letter}`, c.x + c.width / 2, y + 2.6, { align: 'center' });
  }
  y += COLUMN_LABEL_H;
  // A long name above may have taken more than the usual space
  const rowH = Math.min(fit.rowH, (pageH - LAYOUT_MARGIN - y) / rowCount(layout));
  const boxH = rowH - BENCH_LABEL_H - BENCH_GAP;
  const lineH = fit.rollFont * 0.3528 * 1.15;
  const codeH = fit.codeFont * 0.3528 * 1.15;

  columns.forEach(({ x, width: benchW, benches }) =>
    benches.forEach((bench, row) => {
      const top = y + row * rowH + BENCH_LABEL_H;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(bench.name, x, top - 0.9);
      bench.seats.forEach((s, i) => {
        const sx = x + i * seatW;
        doc.setLineWidth(0.2);
        if (i > 0) doc.line(sx, top, sx, top + boxH);
        if (!s) return;
        const lines = seatRollLines(s.roll, fit.splitRolls);
        let ty = top + (boxH - lines.length * lineH - codeH) / 2 + lineH * 0.8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fit.rollFont);
        for (const l of lines) {
          doc.text(l, sx + seatW / 2, ty, { align: 'center' });
          ty += lineH;
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fit.codeFont);
        doc.text(s.subjectCode, sx + seatW / 2, ty, { align: 'center' });
      });
      doc.setLineWidth(0.4);
      doc.rect(x, top, benchW, boxH);
    }),
  );
}

function renderSheet(doc: jsPDF, m: SheetModel): void {
  if (m.includeSeating) {
    portraitPage(doc);
    let y = MARGIN + 4;
    y = centred(doc, y, m.centreName || 'Examination Centre', 15, true);
    if (m.centreAddress) y = centred(doc, y, m.centreAddress, 10);
    y = centred(doc, y, m.examName, 11, true);
    y += 2;

    // Pick the largest scale whose whole table fits on this page; if even the
    // smallest overflows, keep the smallest and continue onto the next page.
    const available = PAGE_H - MARGIN - y;
    let rows = seatingRows(doc, m, FIT_SCALES[0]);
    for (const scale of FIT_SCALES) {
      rows = seatingRows(doc, m, scale);
      const total = rows.reduce((h, r) => h + rowHeight(r), 0);
      if (total <= available) break;
    }

    for (const row of rows) {
      y = placeRow(doc, y, row);
    }
  }

  if (m.benchLayout) {
    const fit = fitLayout(m.benchLayout);
    layoutPages(m.benchLayout, fit.rowsPerPage).forEach((page, i) => drawRoomPage(doc, m, page, fit, i > 0));
  } else if (m.benchPlan) {
    portraitPage(doc);
    let by = MARGIN + 4;
    by = centred(doc, by, `Bench Plan — Room ${m.roomNumber}`, 14, true);
    by = centred(doc, by, `${m.dateDay}   •   ${m.timeSlot || m.session}`, 10);
    by += 2;
    for (let i = 0; i < m.benchPlan.length; i++) {
      const bench = m.benchPlan[i];
      const lines: Line[] =
        bench.length > 0
          ? bench.map((s) => ({ text: `${s.roll}   (${s.subjectCode})`, mono: true, bold: true }))
          : [{ text: '— empty —' }];
      by = placeRow(doc, by, { label: `Bench ${i + 1}`, lineH: BASE_LINE_H, lines });
    }
  }
}

export function buildPdf(models: SheetModel[]): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  // Every sheet adds its own pages, upright or sideways; the blank page a new
  // document starts with is then dropped.
  for (const m of models) renderSheet(doc, m);
  if (doc.getNumberOfPages() > 1) doc.deletePage(1);
  return doc.output('blob');
}
