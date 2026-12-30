/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchColumn, BenchConfig, Room } from '../types';

const filledIn = (columns: BenchColumn[]) =>
  columns.length > 0 && columns.every((c) => c.benches > 0 && c.seats > 0);

// The benches divided evenly over the columns; the ones on the left get one
// more where they do not divide.
export function evenColumns({ benchCount, seatsPerBench, columns = 0 }: BenchConfig): BenchColumn[] {
  const count = Math.min(columns, benchCount);
  return Array.from({ length: count }, (_, c) => ({
    benches: Math.floor(benchCount / count) + (c < benchCount % count ? 1 : 0),
    seats: seatsPerBench,
  }));
}

// How the benches stand in the room, or null when that is not known. Columns
// adjusted one by one take the place of the three numbers in the room's row.
export function benchColumns(room: Room): BenchColumn[] | null {
  if (!room.bench) return null;
  const columns = room.bench.uneven ?? evenColumns(room.bench);
  return filledIn(columns) ? columns : null;
}

// What "Adjust columns" opens with: the columns as they are, or else a guess of
// three to correct, left blank where the benches are not known either.
export function columnsToAdjust(room: Room): BenchColumn[] {
  const { bench } = room;
  if (bench?.uneven) return bench.uneven;
  if (bench && bench.benchCount > 0) return evenColumns({ ...bench, columns: bench.columns || 3 });
  return Array<BenchColumn>(bench?.columns || 3).fill({ benches: 0, seats: bench?.seatsPerBench ?? 0 });
}

// Equal columns need no list of their own; the three plain numbers say it all.
export function benchFromColumns(columns: BenchColumn[]): BenchConfig {
  const plain = {
    benchCount: columns.reduce((n, c) => n + c.benches, 0),
    seatsPerBench: Math.max(...columns.map((c) => c.seats)),
    columns: columns.length,
  };
  return columnsToText(evenColumns(plain)) === columnsToText(columns) ? plain : { ...plain, uneven: columns };
}

// Seats on each bench, from the front of the first column to the back of the
// last. Null while the bench details are not all filled in.
export function benchSizes(room: Room): number[] | null {
  if (!room.bench) return null;
  const { benchCount, seatsPerBench, uneven } = room.bench;
  const groups = uneven ?? [{ benches: benchCount, seats: seatsPerBench }];
  return filledIn(groups) ? groups.flatMap((c) => Array<number>(c.benches).fill(c.seats)) : null;
}

export function benchSeats(room: Room): number | null {
  return benchSizes(room)?.reduce((a, b) => a + b, 0) ?? null;
}

// e.g. "22 benches × 3", or "26 benches" when they differ
export function describeBenches(room: Room): string {
  const sizes = benchSizes(room) ?? [];
  return `${sizes.length} benches${new Set(sizes).size === 1 ? ` × ${sizes[0]}` : ''}`;
}

// Short form for the room list: "7x3 7x2 7x3 5x2" is benches x seats, column
// by column.
export const columnsToText = (columns: BenchColumn[]) => columns.map((c) => `${c.benches}x${c.seats}`).join(' ');

export function columnsFromText(text: string): BenchColumn[] | null {
  const parts = text.trim().replace(/\s*[x×*]\s*/gi, 'x').split(/[\s,;+]+/);
  const columns = parts.map((p) => {
    const m = p.match(/^(\d+)x(\d+)$/);
    return { benches: Number(m?.[1] ?? 0), seats: Number(m?.[2] ?? 0) };
  });
  return filledIn(columns) ? columns : null;
}
