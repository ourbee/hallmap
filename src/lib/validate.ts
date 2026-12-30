/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { AllotmentRange, Room, RoomPlan, TopSheet } from '../types';
import { roomCapacity } from './allocate';
import { benchSeats, describeBenches } from './benches';
import { splitRoll } from './rollFormat';

export interface Warning {
  level: 'error' | 'warn';
  message: string;
}

export function validateSession(
  sheets: TopSheet[],
  rooms: Room[],
  centreCode: string,
  allotment: AllotmentRange[],
): Warning[] {
  const warnings: Warning[] = [];

  for (const s of sheets) {
    if (s.expectedCount !== null && s.expectedCount !== s.rolls.length) {
      warnings.push({
        level: 'warn',
        message: `${s.subjectCode || s.sourceFile}: top sheet says ${s.expectedCount} candidates but ${s.rolls.length} roll numbers were extracted.`,
      });
    }
    if (centreCode && s.centreCode && s.centreCode !== centreCode) {
      warnings.push({
        level: 'warn',
        message: `${s.subjectCode || s.sourceFile}: centre code ${s.centreCode} does not match this centre (${centreCode}).`,
      });
    }
  }

  // Duplicates across sheets, one message per pair of sheets
  const owner = new Map<string, TopSheet>();
  const shared = new Map<string, { names: string; rolls: string[] }>();
  const name = (s: TopSheet) => s.subjectCode || s.sourceFile;
  for (const s of sheets) {
    for (const r of s.rolls) {
      const first = owner.get(r);
      if (!first) {
        owner.set(r, s);
      } else if (first.id !== s.id) {
        const key = `${first.id}|${s.id}`;
        const entry = shared.get(key) ?? { names: `${name(first)} and ${name(s)}`, rolls: [] };
        entry.rolls.push(r);
        shared.set(key, entry);
      }
    }
  }
  for (const { names, rolls } of shared.values()) {
    warnings.push({
      level: 'error',
      message: `${names} share ${rolls.length} roll number(s) in this session (${some(rolls)}). If the same top sheet was added twice, remove one.`,
    });
  }

  const totalStudents = sheets.reduce((n, s) => n + s.rolls.length, 0);
  const totalCapacity = rooms.filter((r) => r.active).reduce((n, r) => n + roomCapacity(r), 0);
  if (totalStudents > totalCapacity) {
    warnings.push({
      level: 'error',
      message: `Total students (${totalStudents}) exceed the seats in the available rooms (${totalCapacity}).`,
    });
  }

  if (allotment.length > 0) {
    const outside: string[] = [];
    for (const s of sheets) {
      for (const r of s.rolls) {
        const { prefix, serial } = splitRoll(r);
        const inRange = allotment.some(
          (a) =>
            a.rollCode === prefix &&
            serial.padStart(6, '0') >= a.from.padStart(6, '0') &&
            serial.padStart(6, '0') <= a.to.padStart(6, '0'),
        );
        if (!inRange) outside.push(r);
      }
    }
    if (outside.length > 0) {
      warnings.push({
        level: 'warn',
        message: `${outside.length} roll number(s) fall outside the allotment ranges (e.g. ${outside.slice(0, 3).join(', ')}).`,
      });
    }
  }

  return warnings;
}

export function validateRooms(rooms: Room[]): Warning[] {
  const warnings: Warning[] = [];
  const count = new Map<string, number>();
  for (const r of rooms) {
    const key = r.number.trim().toLowerCase();
    if (key) count.set(key, (count.get(key) ?? 0) + 1);
  }
  const twice = [...count].filter(([, n]) => n > 1).map(([k]) => k.toUpperCase());
  if (twice.length > 0) {
    warnings.push({
      level: 'error',
      message: `Room ${twice.join(', ')} is listed more than once. Students could be sent to the same room twice; keep one row for each.`,
    });
  }
  const unnamed = rooms.filter((r) => r.active && !r.number.trim() && r.capacity > 0).length;
  if (unnamed > 0) warnings.push({ level: 'error', message: `${unnamed} available room(s) have no room number.` });
  const noCapacity = rooms.filter((r) => r.active && r.number.trim() && r.capacity <= 0);
  if (noCapacity.length > 0) {
    warnings.push({
      level: 'warn',
      message: `Room ${noCapacity.map((r) => r.number).join(', ')}: fill in the capacity. Nobody is seated there without it.`,
    });
  }
  const half = rooms.filter((r) => r.active && r.bench && benchSeats(r) === null);
  if (half.length > 0) {
    warnings.push({
      level: 'warn',
      message: `Room ${half.map((r) => r.number).join(', ')}: fill in both the benches and the seats per bench, in every column, to get a bench plan.`,
    });
  }
  const tight = rooms.filter((r) => r.active && (benchSeats(r) ?? Infinity) < r.capacity);
  if (tight.length > 0) {
    warnings.push({
      level: 'warn',
      message: `Fewer bench seats than capacity in ${tight
        .map((r) => `Room ${r.number} (${benchSeats(r)} of ${r.capacity})`)
        .join(', ')}. The benches set the limit there.`,
    });
  }
  return warnings;
}

const some = (rolls: string[]) => rolls.slice(0, 3).join(', ') + (rolls.length > 3 ? '…' : '');

// Compares the plan with the CURRENT rooms and top sheets, roll by roll. A
// student counts as seated only in a room that still exists: comparing totals
// alone called a session fully seated after its rooms had been replaced, or
// after its roll numbers had changed.
export function checkSeating(plans: RoomPlan[], rooms: Room[], sheets: TopSheet[]) {
  const roomIds = new Set(rooms.map((r) => r.id));
  const waiting = new Map<string, number>();
  for (const s of sheets) for (const r of s.rolls) waiting.set(r, (waiting.get(r) ?? 0) + 1);

  let seated = 0;
  let inMissingRooms = 0;
  const extra: string[] = [];
  for (const p of plans) {
    const exists = roomIds.has(p.roomId);
    for (const g of p.groups) {
      for (const r of g.rolls) {
        if (!exists) {
          inMissingRooms++;
          continue;
        }
        const left = waiting.get(r) ?? 0;
        if (left > 0) {
          waiting.set(r, left - 1);
          seated++;
        } else {
          extra.push(r);
        }
      }
    }
  }
  const unseated = [...waiting].flatMap(([roll, n]) => Array<string>(n).fill(roll));
  return { seated, unseated, extra, inMissingRooms };
}

export function validatePlans(plans: RoomPlan[], rooms: Room[], sheets: TopSheet[]): Warning[] {
  const warnings: Warning[] = [];
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  for (const p of plans) {
    const room = roomById.get(p.roomId);
    if (!room) continue; // reported below, for all missing rooms together
    const seated = p.groups.reduce((n, g) => n + g.rolls.length, 0);
    if (seated > 0 && !room.active) {
      warnings.push({ level: 'error', message: `Room ${room.number} is marked not available but holds ${seated} students.` });
    }
    if (seated > room.capacity) {
      warnings.push({ level: 'error', message: `Room ${room.number} holds ${seated} students but capacity is ${room.capacity}.` });
    }
    const seats = benchSeats(room);
    if (seats !== null && seated > seats && seats < room.capacity) {
      warnings.push({
        level: 'error',
        message: `Room ${room.number}: ${seated} students, but its benches seat only ${seats} (${describeBenches(room)}). ${seated - seats} would be missing from the bench plan.`,
      });
    }
  }

  const { unseated, extra, inMissingRooms } = checkSeating(plans, rooms, sheets);
  if (inMissingRooms > 0) {
    warnings.push({
      level: 'error',
      message: `${inMissingRooms} student(s) were placed in rooms that are no longer in the room list. Regenerate the arrangement, or move them to another room below.`,
    });
  }
  if (unseated.length > 0) {
    warnings.push({ level: 'error', message: `${unseated.length} student(s) are not seated in any room (${some(unseated)}).` });
  }
  if (extra.length > 0) {
    warnings.push({
      level: 'error',
      message: `${extra.length} seat(s) hold roll numbers that are not in this session's top sheets, or are seated twice (${some(extra)}). Regenerate the arrangement.`,
    });
  }

  return warnings;
}
