/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchMode, BenchPlan, Room, RoomPlan, SubjectGroup, TopSheet } from '../types';
import { benchSeats, benchSizes } from './benches';

// How many students can really be seated. Where the benches are known they set
// the limit: anyone beyond them would be missing from the printed bench plan.
export function roomCapacity(room: Room): number {
  return Math.min(room.capacity, benchSeats(room) ?? Infinity);
}

// What a top sheet's block is called on the plans.
export const sheetLabel = (s: Pick<TopSheet, 'subjectCode' | 'paper'>) => s.subjectCode || s.paper || 'SUBJECT';

const byRoomNumber = (a: Room, b: Room) => a.number.localeCompare(b.number, undefined, { numeric: true });

// Allocation goals, in order:
//  1. use as few rooms as possible (largest available rooms are chosen first);
//  2. keep all students of a subject in one room — a subject is split across
//     rooms only when no chosen room can hold it whole (eases script collection);
//  3. locked plans are preserved; their rolls are removed from the pool first.
//     A lock on a room that is gone or unavailable is dropped, and so are rolls
//     no longer in the top sheets; otherwise those students vanish from the plan.
export function allocateRooms(rooms: Room[], sheets: TopSheet[], lockedPlans: RoomPlan[] = []): RoomPlan[] {
  const activeRooms = rooms.filter((r) => r.active).sort(byRoomNumber);

  const activeIds = new Set(activeRooms.map((r) => r.id));
  const currentRolls = new Set(sheets.flatMap((s) => s.rolls));
  const lockedByRoom = new Map(
    lockedPlans
      .filter((p) => p.locked && activeIds.has(p.roomId))
      .map((p) => [
        p.roomId,
        {
          ...p,
          groups: p.groups
            .map((g) => ({ ...g, rolls: g.rolls.filter((r) => currentRolls.has(r)) }))
            .filter((g) => g.rolls.length > 0),
        },
      ]),
  );
  const lockedRolls = new Set<string>();
  for (const plan of lockedByRoom.values()) {
    for (const g of plan.groups) for (const r of g.rolls) lockedRolls.add(r);
  }

  // Remaining pool, in sheet order, minus rolls already seated in locked rooms
  const pool: SubjectGroup[] = sheets
    .map((s) => ({
      topSheetId: s.id,
      subjectCode: sheetLabel(s),
      rolls: s.rolls.filter((r) => !lockedRolls.has(r)),
    }))
    .filter((g) => g.rolls.length > 0);
  const totalStudents = pool.reduce((n, g) => n + g.rolls.length, 0);

  // Fewest rooms: take the largest unlocked rooms until capacity covers everyone.
  const candidates = activeRooms.filter((r) => !lockedByRoom.has(r.id));
  const byCapacityDesc = [...candidates].sort((a, b) => roomCapacity(b) - roomCapacity(a) || byRoomNumber(a, b));
  const chosen: Room[] = [];
  let chosenCapacity = 0;
  for (const room of byCapacityDesc) {
    if (chosenCapacity >= totalStudents) break;
    chosen.push(room);
    chosenCapacity += roomCapacity(room);
  }
  chosen.sort(byRoomNumber);

  const free = new Map(chosen.map((r) => [r.id, roomCapacity(r)]));
  const groupsByRoom = new Map<string, SubjectGroup[]>(chosen.map((r) => [r.id, []]));

  // Whole-subject placement: biggest subjects first, each into the room whose
  // remaining space fits it most tightly (leaves big gaps for big subjects).
  const bySizeDesc = [...pool].sort((a, b) => b.rolls.length - a.rolls.length);
  const unplaced: SubjectGroup[] = [];
  for (const g of bySizeDesc) {
    let best: Room | null = null;
    for (const room of chosen) {
      const f = free.get(room.id)!;
      if (f >= g.rolls.length && (best === null || f < free.get(best.id)!)) best = room;
    }
    if (best) {
      groupsByRoom.get(best.id)!.push(g);
      free.set(best.id, free.get(best.id)! - g.rolls.length);
    } else {
      unplaced.push(g);
    }
  }

  // Whatever could not fit whole is split across the largest remaining gaps.
  for (const g of unplaced) {
    let offset = 0;
    const gaps = [...chosen].sort((a, b) => free.get(b.id)! - free.get(a.id)! || byRoomNumber(a, b));
    for (const room of gaps) {
      if (offset >= g.rolls.length) break;
      const take = Math.min(free.get(room.id)!, g.rolls.length - offset);
      if (take <= 0) continue;
      groupsByRoom.get(room.id)!.push({ ...g, rolls: g.rolls.slice(offset, offset + take) });
      free.set(room.id, free.get(room.id)! - take);
      offset += take;
    }
    // Anything still left over is unseated (session larger than total capacity);
    // the validation warnings surface that.
  }

  // Emit plans for every active room in number order, listing each room's
  // subjects in top-sheet order.
  const sheetOrder = new Map(sheets.map((s, i) => [s.id, i]));
  return activeRooms.map((room) => {
    const locked = lockedByRoom.get(room.id);
    if (locked) return locked;
    const groups = (groupsByRoom.get(room.id) ?? []).sort(
      (a, b) => (sheetOrder.get(a.topSheetId) ?? 0) - (sheetOrder.get(b.topSheetId) ?? 0),
    );
    return { roomId: room.id, groups, locked: false };
  });
}

// Plans remember the subject code they were made with. Show the one the top
// sheet carries now, so a corrected code reaches the printed sheets.
export function withCurrentLabels(plans: RoomPlan[], sheets: TopSheet[]): RoomPlan[] {
  const label = new Map(sheets.map((s) => [s.id, sheetLabel(s)]));
  return plans.map((p) => ({
    ...p,
    groups: p.groups.map((g) => ({ ...g, subjectCode: label.get(g.topSheetId) ?? g.subjectCode })),
  }));
}

export function unassignedCount(sheets: TopSheet[], plans: RoomPlan[]): number {
  const total = sheets.reduce((n, s) => n + s.rolls.length, 0);
  const seated = plans.reduce((n, p) => n + p.groups.reduce((m, g) => m + g.rolls.length, 0), 0);
  return total - seated;
}

// --- Bench plans ---------------------------------------------------------

// How many students to put on each bench. Seats are taken in the order that
// leaves neighbours furthest apart:
//  1. seats with an empty one between them: two on a bench for three, one on a
//     bench for two;
//  2. the last seat of a bench for two (or four), which puts two side by side;
//  3. the middle seats of a bench for three, which put three in a row.
// Benches at the end stay free when neither the gaps nor a large subject (one
// student per bench) need them.
function studentsPerBench(sizes: number[], students: number, largestSubject: number): number[] {
  const spaced = sizes.map((size) => Math.ceil(size / 2));
  let used = 0;
  for (let room = 0; used < sizes.length && (room < students || used < largestSubject); used++) room += spaced[used];

  const load = sizes.map(() => 0);
  let left = students;
  const fillTo = (limit: (bench: number) => number) => {
    for (let nth = 1; nth <= Math.max(...sizes) && left > 0; nth++) {
      for (let b = 0; b < used && left > 0; b++) {
        if (load[b] < nth && nth <= limit(b)) {
          load[b]++;
          left--;
        }
      }
    }
  };
  fillTo((b) => spaced[b]);
  fillTo((b) => (sizes[b] % 2 === 0 ? spaced[b] + 1 : spaced[b]));
  fillTo((b) => sizes[b]);
  return load;
}

// sequential: keep subject blocks together, fill bench by bench.
// interleave: bench-mates get different subjects wherever possible (anti-copying),
// leaving seats empty when there is room to spare.
export function buildBenchPlan(plan: RoomPlan, room: Room, mode: BenchMode): BenchPlan | null {
  const sizes = benchSizes(room);
  if (!sizes) return null;

  if (mode === 'sequential') {
    const flat = plan.groups.flatMap((g) => g.rolls.map((roll) => ({ roll, subjectCode: g.subjectCode })));
    let from = 0;
    return sizes.map((size) => flat.slice(from, (from += size)));
  }

  // Interleave: two sheets with one code (B.A. and B.Sc.) are one subject.
  const rolls = new Map<string, string[]>();
  for (const g of plan.groups) rolls.set(g.subjectCode, [...(rolls.get(g.subjectCode) ?? []), ...g.rolls]);
  const subjects = [...rolls].sort(([, a], [, b]) => b.length - a.length);
  const total = subjects.reduce((n, [, r]) => n + r.length, 0);
  const free = studentsPerBench(sizes, total, subjects[0]?.[1].length ?? 0);
  const benches: BenchPlan = sizes.map(() => []);

  // Biggest subject first, one student per bench, on the benches with the most
  // places left. That way a subject shares a bench with itself only when there
  // is no other way to seat it.
  for (const [subjectCode, list] of subjects) {
    const places: number[] = [];
    while (places.length < list.length) {
      const open = free.flatMap((n, bench) => (n > 0 ? [bench] : []));
      if (open.length === 0) break; // more students than seats; the checks report it
      const round = open.sort((a, b) => free[b] - free[a] || a - b).slice(0, list.length - places.length);
      for (const bench of round.sort((a, b) => a - b)) {
        free[bench]--;
        places.push(bench);
      }
    }
    // Rolls run from the front of the room; second places on a bench come last
    places.forEach((bench, i) => benches[bench].push({ roll: list[i], subjectCode }));
  }
  return benches;
}

// Empty one room into another, block by block.
export function moveRoom(plans: RoomPlan[], fromRoomId: string, toRoomId: string): RoomPlan[] {
  const blocks = plans.find((p) => p.roomId === fromRoomId)?.groups.length ?? 0;
  let next = plans;
  for (let i = 0; i < blocks; i++) next = moveGroup(next, fromRoomId, 0, toRoomId);
  return next;
}

// Move a whole subject group from one room plan to another (manual adjustment).
export function moveGroup(plans: RoomPlan[], fromRoomId: string, groupIndex: number, toRoomId: string): RoomPlan[] {
  // A room added after generating has no plan yet; without one the block
  // would leave its old room and arrive nowhere.
  const all = plans.some((p) => p.roomId === toRoomId)
    ? plans
    : [...plans, { roomId: toRoomId, groups: [], locked: false }];
  return all.map((p) => {
    if (p.roomId === fromRoomId) {
      return { ...p, groups: p.groups.filter((_, i) => i !== groupIndex) };
    }
    if (p.roomId === toRoomId) {
      const source = plans.find((x) => x.roomId === fromRoomId);
      const group = source?.groups[groupIndex];
      if (!group) return p;
      // Merge with an existing block of the same sheet if present
      const existing = p.groups.findIndex((g) => g.topSheetId === group.topSheetId);
      if (existing >= 0) {
        const merged = [...p.groups];
        merged[existing] = { ...merged[existing], rolls: [...merged[existing].rolls, ...group.rolls] };
        return { ...p, groups: merged };
      }
      return { ...p, groups: [...p.groups, group] };
    }
    return p;
  });
}
