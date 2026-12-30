/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchPlan, BenchSeat, Room } from '../types';
import { splitRoll } from './rollFormat';

export interface PlacedBench {
  no: number;
  seats: (BenchSeat | null)[]; // one entry per seat, null where nobody sits
}

// The room seen facing the board: columns from left to right, each listing its
// benches from the front to the back.
export type BenchLayout = PlacedBench[][];

// Bench 1 is at the front left. Numbers run to the back of a column and start
// again at the front of the next. Where the benches do not divide evenly, the
// columns on the left get one more. Null for a room without bench columns.
export function layOutBenches(plan: BenchPlan | null, room: Room): BenchLayout | null {
  const columns = Math.min(room.bench?.columns ?? 0, plan?.length ?? 0);
  if (!plan || columns < 1) return null;
  const benches = plan.map((students, i) => ({
    no: i + 1,
    seats: Array.from({ length: room.bench!.seatsPerBench }, (_, s) => students[s] ?? null),
  }));
  const each = Math.floor(benches.length / columns);
  const longer = benches.length % columns;
  let from = 0;
  return Array.from({ length: columns }, (_, c) => benches.slice(from, (from += each + (c < longer ? 1 : 0))));
}

// --- Fitting the picture on A4 (all lengths in mm, fonts in pt) -----------

export const LAYOUT_MARGIN = 12;
export const HEADER_H = 40; // names, room line and blackboard above the benches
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
  const rows = layout[0].length;
  const across = layout.length * layout[0][0].seats.length;
  const seatW = Math.min(MAX_SEAT_W, (pageW - 2 * LAYOUT_MARGIN - COLUMN_GAP * (layout.length - 1)) / across);

  const minRowH = splitRolls ? 15 : 12;
  const height = pageH - 2 * LAYOUT_MARGIN - HEADER_H;
  const rowsPerPage = Math.min(rows, Math.floor(height / minRowH));
  const rowH = Math.min(MAX_ROW_H, height / rowsPerPage);

  const students = layout.flat().flatMap((b) => b.seats.filter((s) => s !== null));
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
    f.rollFont - 3 * Math.max(0, 7 - f.rollFont) - (f.splitRolls ? 2 : 0) - (f.rowsPerPage < layout[0].length ? 3 : 0) + (f.landscape ? 0.1 : 0);
  return [true, false]
    .flatMap((landscape) => [fitOn(layout, landscape, false), fitOn(layout, landscape, true)])
    .reduce((best, f) => (score(f) > score(best) ? f : best));
}

// The same picture cut into pages, front of the room first.
export function layoutPages(layout: BenchLayout, rowsPerPage: number): BenchLayout[] {
  const pages: BenchLayout[] = [];
  for (let from = 0; from < layout[0].length; from += rowsPerPage) {
    pages.push(layout.map((column) => column.slice(from, from + rowsPerPage)));
  }
  return pages;
}
