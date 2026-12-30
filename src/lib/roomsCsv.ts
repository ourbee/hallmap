/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchConfig, Room } from '../types';
import { columnsFromText, columnsToText } from './benches';
import { makeId } from './id';

export const ROOMS_CSV_HEADER =
  'Room Number,Capacity,Building/Floor,Benches (optional),Seats per Bench (optional),Available (yes/no),Bench Columns (optional),Uneven Columns as benches x seats (optional)';

export function roomsTemplateCsv(): string {
  return [
    ROOMS_CSV_HEADER,
    '101,30,Ground Floor,15,2,yes,3,',
    '102,24,Ground Floor,,,yes,,',
    '201,40,First Floor,20,2,yes,,',
    '311,66,Third Floor,,,yes,,7x3 7x2 7x3 5x2',
  ].join('\n');
}

export function roomsToCsv(rooms: Room[]): string {
  const lines = rooms.map((r) =>
    [
      csvEscape(r.number),
      r.capacity,
      csvEscape(r.building),
      // Uneven columns say it all; the plain numbers would contradict them
      (!r.bench?.uneven && r.bench?.benchCount) || '',
      (!r.bench?.uneven && r.bench?.seatsPerBench) || '',
      r.active ? 'yes' : 'no',
      (!r.bench?.uneven && r.bench?.columns) || '',
      r.bench?.uneven ? columnsToText(r.bench.uneven) : '',
    ].join(','),
  );
  return [ROOMS_CSV_HEADER, ...lines].join('\n');
}

export function parseRoomsCsv(text: string): { rooms: Room[]; errors: string[] } {
  const rooms: Room[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const seen = new Set<string>();
  const start = /room number/i.test(lines[0] ?? '') ? 1 : 0;

  for (let i = start; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const [number, capacity, building = '', benches = '', seats = '', active = 'yes', benchColumns = '', unevenColumns = ''] = cols;
    if (!number?.trim()) continue;
    const cap = parseInt(capacity, 10);
    if (!Number.isFinite(cap) || cap <= 0) {
      errors.push(`Row ${i + 1}: capacity "${capacity}" is not a valid number.`);
      continue;
    }
    if (seen.has(roomKey(number))) {
      errors.push(`Row ${i + 1}: room "${number.trim()}" is already listed above, so this row was skipped.`);
      continue;
    }
    seen.add(roomKey(number));
    const benchCount = parseInt(benches, 10);
    const seatsPerBench = parseInt(seats, 10);
    const columns = parseInt(benchColumns, 10);
    const uneven = unevenColumns ? columnsFromText(unevenColumns) : null;
    if (unevenColumns && !uneven) {
      errors.push(`Row ${i + 1}: the uneven columns "${unevenColumns}" were not understood. Write them like 7x3 7x2 5x2.`);
    }
    const bench: BenchConfig | null = uneven
      ? {
          benchCount: uneven.reduce((n, c) => n + c.benches, 0),
          seatsPerBench: Math.max(...uneven.map((c) => c.seats)),
          columns: uneven.length,
          uneven,
        }
      : Number.isFinite(benchCount) && benchCount > 0 && Number.isFinite(seatsPerBench) && seatsPerBench > 0
          ? { benchCount, seatsPerBench, ...(columns > 0 ? { columns } : {}) }
          : null;
    rooms.push({
      id: makeId('room-'),
      number: number.trim(),
      capacity: cap,
      building: building.trim(),
      active: !/^(no|n|false|0|inactive)$/i.test(active.trim()),
      bench,
    });
  }
  return { rooms, errors };
}

function csvEscape(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const roomKey = (number: string) => number.trim().toLowerCase();

// Add an uploaded list to the current one. A room number already there is
// updated in place rather than listed twice.
export function addRooms(current: Room[], uploaded: Room[]): Room[] {
  const byNumber = new Map(uploaded.map((r) => [roomKey(r.number), r]));
  const merged = current.map((r) => {
    const update = byNumber.get(roomKey(r.number));
    if (!update) return r;
    byNumber.delete(roomKey(r.number));
    return { ...update, id: r.id };
  });
  return [...merged, ...byNumber.values()];
}

// Replace the room list but keep the identity of rooms that are still in it.
// Seating plans point at a room by id, so a re-uploaded Room 101 has to stay
// the same Room 101 or every plan made for it is orphaned.
export function replaceRooms(current: Room[], uploaded: Room[]): Room[] {
  const idByNumber = new Map<string, string>();
  for (const r of current) {
    const key = roomKey(r.number);
    if (key && !idByNumber.has(key)) idByNumber.set(key, r.id);
  }
  return uploaded.map((r) => {
    const key = roomKey(r.number);
    const id = idByNumber.get(key);
    if (!id) return r;
    idByNumber.delete(key); // a number listed twice keeps the id only once
    return { ...r, id };
  });
}
