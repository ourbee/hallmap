/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { AllotmentRange, Room, RoomPlan, TopSheet } from '../types';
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

  // Duplicates across sheets in the same session
  const seen = new Map<string, string>();
  for (const s of sheets) {
    for (const r of s.rolls) {
      const prev = seen.get(r);
      if (prev && prev !== s.id) {
        warnings.push({ level: 'error', message: `Roll ${r} appears in more than one top sheet for this session.` });
      }
      seen.set(r, s.id);
    }
  }

  const totalStudents = sheets.reduce((n, s) => n + s.rolls.length, 0);
  const totalCapacity = rooms.filter((r) => r.active).reduce((n, r) => n + r.capacity, 0);
  if (totalStudents > totalCapacity) {
    warnings.push({
      level: 'error',
      message: `Total students (${totalStudents}) exceed total active room capacity (${totalCapacity}).`,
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
    if (room.bench && seated > room.bench.benchCount * room.bench.seatsPerBench) {
      warnings.push({
        level: 'warn',
        message: `Room ${room.number}: ${seated} students exceed bench seats (${room.bench.benchCount} benches × ${room.bench.seatsPerBench}).`,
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
