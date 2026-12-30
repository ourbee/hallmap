/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchPlan, BenchSeat, Room } from '../types';
import { benchColumns } from './benches';
import { splitRoll } from './rollFormat';

export interface PlacedBench {
  name: string; // column letter and place from the front, e.g. "B3"
  seats: (BenchSeat | null)[]; // one entry per seat, null where nobody sits
}

// The room seen facing the board: columns from left to right, each listing its
// benches from the front to the back. Columns may differ in length and seats.
export interface PlacedColumn {
  letter: string;
  seats: number; // on each bench
  benches: PlacedBench[];
}
export type BenchLayout = PlacedColumn[];

// Benches in the longest column
export const rowCount = (layout: BenchLayout) => Math.max(...layout.map((c) => c.benches.length));
export const seatsAcross = (layout: BenchLayout) => layout.reduce((n, c) => n + c.seats, 0);

// A, B, C … from the left, then AA, AB … in a very wide hall.
export function columnLetter(column: number): string {
  const letter = String.fromCharCode(65 + (column % 26));
  return column < 26 ? letter : columnLetter(Math.floor(column / 26) - 1) + letter;
}

// Seat students as far apart as the bench allows: two on a bench for three sit
// at its ends, with the middle seat empty.
function spreadOut(students: BenchSeat[], seatCount: number): (BenchSeat | null)[] {
  const seats = Array<BenchSeat | null>(seatCount).fill(null);
  const step = students.length > 1 ? (seatCount - 1) / (students.length - 1) : 0;
  students.forEach((s, i) => (seats[Math.round(i * step)] = s));
  return seats;
}

// A1 is at the front left. Numbers run to the back of a column and start again
// from 1 at the front of the next. Null for a room without bench columns.
// Lines moved by hand are put in their new places.
export function layOutBenches(plan: BenchPlan | null, room: Room, lineOrder?: number[][]): BenchLayout | null {
  const columns = benchColumns(room);
  if (!plan || !columns) return null;
  let from = 0;
  return columns.map(({ benches, seats }, c) => {
    const order = orderOf(lineOrder, c, seats);
    return {
      letter: columnLetter(c),
      seats,
      benches: plan.slice(from, (from += benches)).map((students, i) => {
        const spread = spreadOut(students, seats);
        return { name: `${columnLetter(c)}${i + 1}`, seats: order.map((line) => spread[line]) };
      }),
    };
  });
}

// The saved order of a column's lines, or the usual one when there is none or
// the benches have since been given another number of seats.
function orderOf(lineOrder: number[][] | undefined, column: number, seats: number): number[] {
  const usual = Array.from({ length: seats }, (_, i) => i);
  const saved = lineOrder?.[column];
  return saved?.length === seats && usual.every((i) => saved.includes(i)) ? saved : usual;
}

// Two lines of one column change places, on every bench of it.
export function swapLines(layout: BenchLayout, lineOrder: number[][] | undefined, column: number, a: number, b: number) {
  return layout.map(({ seats }, c) => {
    if (c !== column) return lineOrder?.[c] ?? [];
    const order = [...orderOf(lineOrder, c, seats)];
    [order[a], order[b]] = [order[b], order[a]];
    return order;
  });
}

// --- Fitting the picture on A4 (all lengths in mm, fonts in pt) -----------

export const LAYOUT_MARGIN = 12;
export const HEADER_H = 40; // names, room line and whiteboard above the benches
export const COLUMN_LABEL_H = 5;
export const COLUMN_GAP = 8;
export const BENCH_LABEL_H = 3.6;
export const BENCH_GAP = 1.6;

const MM_PER_PT = 0.3528;
const MAX_ROLL_FONT = 10;
const MAX_ROW_H = 18;
const MAX_SEAT_W = 45;

export interface LayoutFit {
  landscape: boolean;
  pageW: number;
  pageH: number;
  seatW: number;
  rowH: number; // bench label, bench and the gap below it
  rowsPerPage: number;
  rollFont: number;
  codeFont: number;
  splitRolls: boolean; // the serial goes on a line of its own
}

// A roll number as printed on one seat.
export function seatRollLines(roll: string, split: boolean): string[] {
  const { prefix, serial } = splitRoll(roll);
  return split && prefix ? [`${prefix}-`, serial] : [roll];
}

function fitOn(layout: BenchLayout, landscape: boolean, splitRolls: boolean): LayoutFit {
  const [pageW, pageH] = landscape ? [297, 210] : [210, 297];
  const rows = rowCount(layout);
  const seatW = Math.min(MAX_SEAT_W, (pageW - 2 * LAYOUT_MARGIN - COLUMN_GAP * (layout.length - 1)) / seatsAcross(layout));

  const minRowH = splitRolls ? 15 : 11.3;
  const height = pageH - 2 * LAYOUT_MARGIN - HEADER_H - COLUMN_LABEL_H;
  const rowsPerPage = Math.min(rows, Math.floor(height / minRowH));
  const rowH = Math.min(MAX_ROW_H, height / rowsPerPage);

  const students = layout.flatMap((c) => c.benches).flatMap((b) => b.seats.filter((s) => s !== null));
  const longest = (texts: string[]) => Math.max(1, ...texts.map((t) => t.length));
  // Widest font that keeps this many characters inside a seat
  const fontFor = (chars: number, emPerChar: number) => (seatW - 2) / (chars * emPerChar * MM_PER_PT);
  const boxH = rowH - BENCH_LABEL_H - BENCH_GAP;
  const tallest = (boxH - 1) / ((splitRolls ? 2.8 : 1.8) * 1.15 * MM_PER_PT);
  const rollFont = Math.min(MAX_ROLL_FONT, tallest, fontFor(longest(students.flatMap((s) => seatRollLines(s.roll, splitRolls))), 0.55));
  const codeFont = Math.min(rollFont * 0.85, fontFor(longest(students.map((s) => s.subjectCode)), 0.68));
  return { landscape, pageW, pageH, seatW, rowH, rowsPerPage, rollFont, codeFont, splitRolls };
}

// Largest print wins. One page and unbroken roll numbers are worth a little
// smaller print, though not print too small to read, and landscape is taken when it makes no difference.
export function fitLayout(layout: BenchLayout): LayoutFit {
  const score = (f: LayoutFit) =>
    f.rollFont - 3 * Math.max(0, 7 - f.rollFont) - (f.splitRolls ? 2 : 0) - (f.rowsPerPage < rowCount(layout) ? 3 : 0) + (f.landscape ? 0.1 : 0);
  return [true, false]
    .flatMap((landscape) => [fitOn(layout, landscape, false), fitOn(layout, landscape, true)])
    .reduce((best, f) => (score(f) > score(best) ? f : best));
}

// The same picture cut into pages, front of the room first.
export function layoutPages(layout: BenchLayout, rowsPerPage: number): BenchLayout[] {
  const pages: BenchLayout[] = [];
  for (let from = 0; from < rowCount(layout); from += rowsPerPage) {
    pages.push(layout.map((c) => ({ ...c, benches: c.benches.slice(from, from + rowsPerPage) })));
  }
  return pages;
}
