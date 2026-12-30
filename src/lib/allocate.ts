/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchMode, BenchPlan, Room, RoomPlan, SubjectGroup, TopSheet } from '../types';

// Seats on the benches, or null while the bench details are not both filled in.
export function benchSeats(room: Room): number | null {
  if (!room.bench || room.bench.benchCount <= 0 || room.bench.seatsPerBench <= 0) return null;
  return room.bench.benchCount * room.bench.seatsPerBench;
}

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

// sequential: keep subject blocks together, fill bench by bench.
// interleave: bench-mates get different subjects wherever possible (anti-copying),
// leaving seats empty when there is room to spare.
export function buildBenchPlan(plan: RoomPlan, room: Room, mode: BenchMode): BenchPlan | null {
  if (!room.bench || benchSeats(room) === null) return null;
  const { benchCount, seatsPerBench } = room.bench;

  if (mode === 'sequential') {
    const flat = plan.groups.flatMap((g) => g.rolls.map((roll) => ({ roll, subjectCode: g.subjectCode })));
    const benches: BenchPlan = [];
    for (let b = 0; b < benchCount; b++) {
      benches.push(flat.slice(b * seatsPerBench, (b + 1) * seatsPerBench));
    }
    return benches;
  }

  // Interleave: take the subjects one after another, biggest first, and give
  // every bench its first student before any bench gets its second. A subject
  // then shares a bench with itself only if it has more students than there are
  // benches. Two sheets with one code (B.A. and B.Sc.) count as one subject and
  // have to follow each other for that to hold.
  const perSubject = new Map<string, number>();
  for (const g of plan.groups) perSubject.set(g.subjectCode, (perSubject.get(g.subjectCode) ?? 0) + g.rolls.length);
  const queue = [...perSubject]
    .sort(([, a], [, b]) => b - a)
    .flatMap(([code]) => plan.groups.filter((g) => g.subjectCode === code))
    .flatMap((g) => g.rolls.map((roll) => ({ roll, subjectCode: g.subjectCode })));
  // Use enough benches, while there are any, for an empty seat between
  // neighbours: two students on a bench for three, three on a bench for five.
  const spaced = Math.ceil(seatsPerBench / 2);
  const used = Math.min(benchCount, Math.max(Math.ceil(queue.length / spaced), ...perSubject.values(), 1));
  const benches: BenchPlan = Array.from({ length: benchCount }, () => []);
  const seated = queue.slice(0, used * seatsPerBench);
  seated.forEach((s, i) => benches[i % used].push(s));

  // That settles which subject sits where, but a subject dealt out from the
  // middle of the room has its first rolls near the back. Hand each subject's
  // seats out again from Bench 1, second seats on a bench coming last.
  const seats = new Map<string, { bench: number; seat: number; nth: number }[]>();
  benches.forEach((students, bench) =>
    students.forEach(({ subjectCode }, seat) => {
      const nth = students.slice(0, seat).filter((s) => s.subjectCode === subjectCode).length;
      seats.set(subjectCode, [...(seats.get(subjectCode) ?? []), { bench, seat, nth }]);
    }),
  );
  for (const [code, places] of seats) {
    const inOrder = seated.filter((s) => s.subjectCode === code);
    places.sort((a, b) => a.nth - b.nth || a.bench - b.bench);
    places.forEach((p, i) => (benches[p.bench][p.seat] = inOrder[i]));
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
