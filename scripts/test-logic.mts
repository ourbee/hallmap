// Checks of the seating logic on made-up data. Run: npm test
import assert from 'node:assert/strict';
import type { Room, TopSheet } from '../src/types';
import { emptyState } from '../src/types';
import { allocateRooms, buildBenchPlan, moveRoom, withCurrentLabels } from '../src/lib/allocate';
import { buildAllSheetModels, printedNames } from '../src/lib/exportModel';
import { addRooms, parseRoomsCsv, roomsToCsv } from '../src/lib/roomsCsv';
import { columnLetter, fitLayout, layOutBenches, layoutPages, swapLines } from '../src/lib/benchLayout';
import { benchFromColumns, benchSeats, benchSizes, columnsFromText, columnsToAdjust } from '../src/lib/benches';
import { groupSessions, sessionId, withoutRepeats } from '../src/lib/sessions';
import { checkSeating, validatePlans, validateRooms, validateSession } from '../src/lib/validate';

let failed = 0;
function test(name: string, run: () => void) {
  try {
    run();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message}`);
  }
}

let nextId = 0;
const sheet = (subjectCode: string, n: number, over: Partial<TopSheet> = {}): TopSheet => ({
  id: `s${nextId++}`, subjectCode, paper: '', course: '', examName: '', date: '05/09/2024', session: 'MORNING',
  centreCode: '', packetNo: '', expectedCount: n, sourceFile: 'a.pdf', sourcePage: 1,
  rolls: Array.from({ length: n }, (_, i) => `232033-11-${subjectCode}${i + 1}`), ...over,
});
const room = (number: string, capacity: number, benches?: [number, number, number?]): Room => ({
  id: `r${number}`, number, capacity, building: '', active: true,
  bench: benches ? { benchCount: benches[0], seatsPerBench: benches[1], columns: benches[2] } : null,
});

test('300 random sessions: everyone seated once, no room over its seats', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    const rooms = [34, 40, 46, 50, 60, 60, 67].map((c, i) => room(String(100 + i), c, i % 2 ? [15 + i, 2] : undefined));
    const sheets: TopSheet[] = [];
    let left = 60 + Math.floor(rnd() * 160);
    while (left > 0) {
      const n = Math.min(left, 1 + Math.floor(rnd() * 45));
      sheets.push(sheet(`S${sheets.length}X`, n));
      left -= n;
    }
    const plans = allocateRooms(rooms, sheets);
    const { unseated, extra } = checkSeating(plans, rooms, sheets);
    assert.deepEqual([unseated.length, extra.length, validatePlans(plans, rooms, sheets).length], [0, 0, 0]);
    for (const p of plans) {
      const r = rooms.find((x) => x.id === p.roomId)!;
      const here = p.groups.reduce((n, g) => n + g.rolls.length, 0);
      for (const mode of ['sequential', 'interleave'] as const) {
        const benches = buildBenchPlan(p, r, mode);
        if (benches) assert.equal(new Set(benches.flat().map((s) => s.roll)).size, here);
      }
    }
  }
});

test('benches set the limit when there are fewer than the capacity', () => {
  const rooms = [room('1', 30, [10, 2])];
  const sheets = [sheet('ENG', 28)];
  const plans = allocateRooms(rooms, sheets);
  assert.equal(plans[0].groups[0].rolls.length, 20);
  assert.ok(validatePlans(plans, rooms, sheets).some((w) => w.message.startsWith('8 student(s) are not seated')));
});

test('mixing never pairs a subject with itself while benches are free', () => {
  const rooms = [room('1', 60, [30, 2])];
  const [plan] = allocateRooms(rooms, [sheet('ENG', 25), sheet('HIS', 5)]);
  for (const b of buildBenchPlan(plan, rooms[0], 'interleave')!) {
    assert.equal(new Set(b.map((s) => s.subjectCode)).size, b.length);
  }
});

test('the same sheet is not added twice, even under another code or file name', () => {
  const a = sheet('ENG', 40);
  const again = { ...a, id: 'again', subjectCode: 'ENGM', sourceFile: 'copy.pdf' };
  assert.deepEqual(withoutRepeats([a], [again]), []);
  assert.equal(withoutRepeats([], [a, sheet('HIS', 3)]).length, 2);
});

test('rolls shared by two sheets give one message', () => {
  const a = sheet('ENG', 40);
  assert.equal(validateSession([a, { ...a, id: 'b', subjectCode: 'HIS' }], [room('1', 100)], '', []).length, 1);
});

test('sessions are in calendar order', () => {
  const sheets = [
    sheet('A', 1, { date: '02/10/2024' }), sheet('B', 1, { session: 'AFTERNOON' }), sheet('C', 1),
    sheet('D', 1, { date: '30/08/2024' }), sheet('E', 1, { date: '' }),
  ];
  assert.equal(groupSessions(sheets).map((s) => s.sheets[0].subjectCode).join(''), 'DCBAE');
});

test('a corrected subject code reaches the plan', () => {
  const s = sheet('ENG', 5);
  const plans = allocateRooms([room('1', 10)], [s]);
  assert.equal(withCurrentLabels(plans, [{ ...s, subjectCode: 'ENGM' }])[0].groups[0].subjectCode, 'ENGM');
});

test('emptying a room moves every subject in it', () => {
  const rooms = [room('1', 10), room('2', 40)];
  const sheets = [sheet('A', 4), sheet('B', 4)];
  const plans = [
    { roomId: 'r1', locked: false, groups: sheets.map((s) => ({ topSheetId: s.id, subjectCode: s.subjectCode, rolls: s.rolls })) },
    { roomId: 'r2', locked: false, groups: [] },
  ];
  const moved = moveRoom(plans, 'r1', 'r2');
  assert.deepEqual(moved.map((p) => p.groups.length), [0, 2]);
  assert.equal(checkSeating(moved, rooms, sheets).unseated.length, 0);
});

test('a room cannot be listed twice unnoticed', () => {
  const { rooms, errors } = parseRoomsCsv('Room Number,Capacity\n101,30\n101,40\n');
  assert.deepEqual([rooms.length, errors.length], [1, 1]);
  const merged = addRooms([{ ...rooms[0], id: 'old' }], [{ ...rooms[0], id: 'new', capacity: 50 }]);
  assert.deepEqual(merged.map((r) => [r.id, r.capacity]), [['old', 50]]);
  assert.equal(validateRooms([room('7', 10), room('7', 10)]).length, 1);
});

test('B.A. and B.Sc. sheets with one subject code are told apart in print', () => {
  const exam = 'Semester - II Examination, 2024';
  const sci = sheet('MECO', 1, { course: 'Four Year B.Sc.', examName: `Four Year B.Sc. ${exam}` });
  const sheets = [sheet('MECO', 19, { course: 'Four Year B.A.', examName: `Four Year B.A. ${exam}` }), sci, sheet('MPHI', 4, { course: 'Three Year B.A.', examName: `Three Year B.A. ${exam}` })];
  assert.deepEqual([...printedNames(sheets).values()], ['MECO B.A.', 'MECO B.Sc.', 'MPHI']);
  assert.deepEqual([...printedNames([sheets[0], { ...sci, course: 'Three Year B.A.' }]).values()], ['MECO Four Year B.A.', 'MECO Three Year B.A.']);
  const rooms = [room('1', 60)];
  const arrangement = {
    id: sessionId(sci), date: sci.date, session: sci.session, timeSlot: '', benchMode: 'sequential' as const, roomPlans: allocateRooms(rooms, sheets),
  };
  const state = { ...emptyState(), rooms, topSheets: sheets, arrangements: [arrangement] };
  const [m] = buildAllSheetModels(state, arrangement, { display: 'full', copyType: 'notice', content: 'seating' });
  assert.equal(m.examName, exam);
  assert.deepEqual([...m.subjects].sort(), ['MECO B.A. (19)', 'MECO B.Sc. (1)', 'MPHI (4)']);
});

test('mixed subjects run in roll order from the front', () => {
  const rooms = [room('1', 66, [22, 3])];
  const sheets = [sheet('A', 22), sheet('B', 20), sheet('C', 18)];
  const benches = buildBenchPlan(allocateRooms(rooms, sheets)[0], rooms[0], 'interleave')!;
  for (const s of sheets) {
    assert.deepEqual(benches.flat().filter((x) => x.subjectCode === s.subjectCode).map((x) => x.roll), s.rolls);
  }
});

test('benches fill the room column by column, 22 in 3 as A1–A8, B1–B7, C1–C7', () => {
  const r = room('311', 66, [22, 3, 3]);
  const plan = buildBenchPlan(allocateRooms([r], [sheet('A', 64)])[0], r, 'sequential');
  const layout = layOutBenches(plan, r)!;
  assert.deepEqual(layout.map((c) => [c.benches[0].name, c.benches.at(-1)!.name, c.benches.length]), [['A1', 'A8', 8], ['B1', 'B7', 7], ['C1', 'C7', 7]]);
  assert.deepEqual([0, 25, 26, 52].map(columnLetter), ['A', 'Z', 'AA', 'BA']);
  assert.deepEqual(layout[2].benches[6].seats.map((s) => s !== null), [true, false, false]);
  assert.equal(layOutBenches(plan, room('311', 66, [22, 3])), null);
  assert.equal(layOutBenches(plan, room('311', 66, [22, 3, 90]))!.length, 22);
});

test('two on a bench for three leave the middle seat empty', () => {
  // The session it was first seen in: MECO comes on two sheets
  const r = room('311', 66, [22, 3, 3]);
  const sheets = [sheet('MBOT', 8), sheet('MECO', 19), sheet('MGEO', 1), sheet('MPHI', 4), sheet('MPSY', 4), sheet('MECO', 1, { rolls: ['233042-11-0001'] })];
  const taken = (list: TopSheet[]) =>
    layOutBenches(buildBenchPlan(allocateRooms([r], list)[0], r, 'interleave'), r)!.flatMap((c) => c.benches).map((b) => b.seats);
  const seats = taken(sheets);
  assert.equal(seats.flat().filter(Boolean).length, 37);
  assert.ok(seats.every((b) => b[1] === null));
  assert.ok(seats.every((b) => !b[0] || b[0].subjectCode !== b[2]?.subjectCode));
  // Few of each subject: more benches are used rather than the middle seats
  assert.ok(taken([sheet('A', 10), sheet('B', 10), sheet('C', 10)]).every((b) => b[1] === null));
  // Too many for that: every bench is used and only as many middles as needed
  const full = taken([sheet('A', 20), sheet('B', 20), sheet('C', 10)]);
  assert.equal(full.filter((b) => b[1]).length, 50 - 44);
  assert.equal(full.flat().filter(Boolean).length, 50);
});

test('every student is on the printed room pages, in legible print', () => {
  for (const [benches, seats, columns] of [[22, 3, 3], [40, 2, 2], [60, 2, 1], [48, 3, 4], [30, 5, 3], [1, 1, 1]]) {
    const n = benches * seats;
    const r = room('1', n, [benches, seats, columns]);
    const s = sheet('ENG', n, { rolls: Array.from({ length: n }, (_, i) => `232033-11-${String(i + 1).padStart(4, '0')}`) });
    const layout = layOutBenches(buildBenchPlan(allocateRooms([r], [s])[0], r, 'sequential'), r)!;
    const fit = fitLayout(layout);
    const printed = layoutPages(layout, fit.rowsPerPage).flat().flatMap((c) => c.benches).flatMap((b) => b.seats.map((x) => x?.roll));
    assert.deepEqual([...printed].sort(), [...s.rolls].sort());
    assert.ok(fit.rollFont >= 6.5, `${benches}x${seats} in ${columns}: ${fit.rollFont}pt`);
  }
});

// Room 311 with four columns: B and D have benches for two, D has fewer
const unevenRoom = (text = '7x3 7x2 7x3 5x2'): Room => {
  const r = room('311', 66, [22, 3, 4]);
  return { ...r, bench: { ...r.bench!, uneven: columnsFromText(text)! } };
};

test('uneven columns: every bench keeps its own number of seats', () => {
  const r = unevenRoom();
  assert.equal(benchSeats(r), 66);
  const sheets = [sheet('A', 30), sheet('B', 36)];
  for (const mode of ['sequential', 'interleave'] as const) {
    const layout = layOutBenches(buildBenchPlan(allocateRooms([r], sheets)[0], r, mode), r)!;
    assert.deepEqual(layout.map((c) => [c.benches.length, c.benches[0].seats.length]), [[7, 3], [7, 2], [7, 3], [5, 2]]);
    assert.equal(layout[3].benches[4].name, 'D5');
    assert.equal(layout.flatMap((c) => c.benches).flatMap((b) => b.seats).filter(Boolean).length, 66);
  }
});

test('uneven columns: gaps first, then pairs on benches for two, middle seats last', () => {
  const r = unevenRoom();
  const loads = (n: number) => {
    const half = Math.ceil(n / 3);
    const list = [sheet('A', half), sheet('B', half), sheet('C', n - 2 * half)];
    const layout = layOutBenches(buildBenchPlan(allocateRooms([r], list)[0], r, 'interleave'), r)!;
    const benches = layout.flatMap((c) => c.benches);
    for (const b of benches) {
      const codes = b.seats.flatMap((s) => (s ? [s.subjectCode] : []));
      assert.equal(new Set(codes).size, codes.length, `${n} students, bench ${b.name}`);
    }
    const on = (size: number, count: number) =>
      benches.filter((b) => b.seats.length === size && b.seats.filter(Boolean).length === count).length;
    return { pairs: on(2, 2), middles: on(3, 3) };
  };
  assert.deepEqual(loads(40), { pairs: 0, middles: 0 }); // 14 x 2 + 12 x 1
  assert.deepEqual(loads(46), { pairs: 6, middles: 0 });
  assert.deepEqual(loads(52), { pairs: 12, middles: 0 });
  assert.deepEqual(loads(55), { pairs: 12, middles: 3 });
});

test('200 random uneven rooms: everyone seated once, a subject doubled only when it must be', () => {
  let seed = 11;
  const pick = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
  for (let t = 0; t < 200; t++) {
    const text = Array.from({ length: 1 + pick(5) }, () => `${1 + pick(9)}x${1 + pick(4)}`).join(' ');
    const r = { ...unevenRoom(text), capacity: 999 };
    const sheets: TopSheet[] = [];
    for (let left = 1 + pick(benchSeats(r)!); left > 0; ) {
      const n = Math.min(left, 1 + pick(20));
      sheets.push(sheet(`S${sheets.length}X`, n));
      left -= n;
    }
    const plan = allocateRooms([r], sheets)[0];
    const benches = buildBenchPlan(plan, r, 'interleave')!;
    const sizes = benchSizes(r)!;
    assert.ok(benches.every((b, i) => b.length <= sizes[i]), text);
    assert.deepEqual(benches.flat().map((s) => s.roll).sort(), sheets.flatMap((s) => s.rolls).sort());
    if (new Set(sizes).size === 1 && Math.max(...sheets.map((s) => s.rolls.length)) <= sizes.length) {
      assert.ok(benches.every((b) => new Set(b.map((s) => s.subjectCode)).size === b.length), text);
    }
  }
});

test('uneven columns print in full and survive the CSV', () => {
  const r = unevenRoom('3x2 25x3 7x2');
  const n = benchSeats(r)!;
  const layout = layOutBenches(buildBenchPlan(allocateRooms([{ ...r, capacity: n }], [sheet('A', n)])[0], r, 'sequential'), r)!;
  const pages = layoutPages(layout, 10);
  assert.equal(pages.length, 3);
  assert.equal(pages.flat().flatMap((c) => c.benches).flatMap((b) => b.seats).filter(Boolean).length, n);
  assert.deepEqual(parseRoomsCsv(roomsToCsv([r])).rooms[0].bench?.uneven, r.bench!.uneven);
  assert.deepEqual(columnsFromText('7 X 3; 7×2, 5*2'), [{ benches: 7, seats: 3 }, { benches: 7, seats: 2 }, { benches: 5, seats: 2 }]);
  const bad = parseRoomsCsv('Room Number\n9,30,,15,2,yes,3,7by3');
  assert.deepEqual([bad.errors.length, bad.rooms[0].bench?.columns], [1, 3]);
});

test('two lines of a column swap on every bench, and nothing else moves', () => {
  const r = unevenRoom();
  const sheets = [sheet('A', 20), sheet('B', 18), sheet('C', 8)];
  const [plan] = allocateRooms([r], sheets);
  const benches = buildBenchPlan(plan, r, 'interleave');
  const before = layOutBenches(benches, r)!;
  const lineOrder = swapLines(before, undefined, 2, 2, 0);
  const after = layOutBenches(benches, r, lineOrder)!;
  assert.deepEqual(after[2].benches.map((b) => b.seats), before[2].benches.map((b) => [...b.seats].reverse()));
  assert.deepEqual([after[0], after[1], after[3]], [before[0], before[1], before[3]]);
  assert.deepEqual(layOutBenches(benches, r, swapLines(after, lineOrder, 2, 0, 2)), before);
  // An order saved for other benches is ignored rather than losing a seat
  assert.deepEqual(layOutBenches(benches, r, [[1, 0], [2, 1, 0], [0, 0, 1], []]), before);

  // It is printed, kept in a locked room and when students move, and dropped otherwise
  const moved = { ...plan, lineOrder, locked: true };
  const arrangement = { id: sessionId(sheets[0]), date: '05/09/2024', session: 'MORNING', timeSlot: '', benchMode: 'interleave' as const, roomPlans: [moved], generatedAt: 0 };
  const state = { ...emptyState(), rooms: [r], topSheets: sheets, arrangements: [arrangement] };
  assert.deepEqual(buildAllSheetModels(state, arrangement, { display: 'full', copyType: 'notice', content: 'both' })[0].benchLayout, after);
  assert.deepEqual(allocateRooms([r], sheets, [moved])[0].lineOrder, lineOrder);
  assert.equal(allocateRooms([r], sheets, [{ ...moved, locked: false }])[0].lineOrder, undefined);
});

test('columns can be adjusted in any room', () => {
  assert.deepEqual(columnsToAdjust(room('1', 30)), Array(3).fill({ benches: 0, seats: 0 }));
  assert.deepEqual(columnsToAdjust(room('1', 40, [20, 2])).map((c) => c.benches), [7, 7, 6]);
  assert.deepEqual(columnsToAdjust(room('1', 40, [20, 2, 4])).length, 4);
  const equal = columnsFromText('7x3 7x3 6x3')!;
  assert.deepEqual(benchFromColumns(equal), { benchCount: 20, seatsPerBench: 3, columns: 3 });
  assert.deepEqual(benchFromColumns(columnsFromText('7x3 5x3')!).uneven, [{ benches: 7, seats: 3 }, { benches: 5, seats: 3 }]);
});

test('bench columns survive the CSV, and older lists still load', () => {
  const list = [room('1', 66, [22, 3, 3]), room('2', 40, [20, 2]), room('3', 30)];
  assert.deepEqual(parseRoomsCsv(roomsToCsv(list)).rooms.map((r) => r.bench?.columns), [3, undefined, undefined]);
  const old = parseRoomsCsv('Room Number,Capacity,Building/Floor,Benches,Seats per Bench,Available\n9,30,,15,2,no').rooms[0];
  assert.deepEqual([old.bench, old.active], [{ benchCount: 15, seatsPerBench: 2 }, false]);
});

console.log(failed ? `\n${failed} test(s) failed` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
