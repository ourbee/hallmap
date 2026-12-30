/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { AppState, Arrangement, BenchPlan, CopyType, ExportContent, RollDisplay, Room, RoomPlan, TopSheet } from '../types';
import { buildBenchPlan, sheetLabel, withCurrentLabels } from './allocate';
import { layOutBenches } from './benchLayout';
import type { BenchLayout } from './benchLayout';
import { rollLines } from './rollFormat';
import { sessionId } from './sessions';

export interface RollBlock {
  label: string; // subject code, with the course added when two sheets share it
  count: number;
  lines: string[];
  // Raw rolls kept so a renderer can re-pack lines at a different width
  // (the PDF shrinks the font when a room has many roll numbers).
  rolls: string[];
}

export interface SheetModel {
  centreName: string;
  centreAddress: string;
  examName: string;
  dateDay: string;
  timeSlot: string; // session + entered time, e.g. "MORNING, 10:00 A.M. – 12:00 Noon"
  session: string;
  roomNumber: string;
  // What the "Room No." row prints — notice copies add the building/floor,
  // e.g. "101 (Ground Floor)", for students new to the centre.
  roomNoDisplay: string;
  subjects: string[]; // e.g. ["MPLS (18)", "MSOC (4)"]
  rollDisplay: RollDisplay;
  rollBlocks: RollBlock[];
  total: number;
  benchPlan: BenchPlan | null;
  // The bench plan as a picture of the room, printed instead of the list for
  // rooms whose bench columns are known.
  benchLayout: BenchLayout | null;
  includeSeating: boolean;
  // Invigilator copies carry the blank Present/Absent/Signature rows;
  // notice copies (posted outside rooms for students) omit them.
  showAttendance: boolean;
}

export interface SheetOptions {
  display: RollDisplay;
  copyType: CopyType;
  content: ExportContent;
}

const MAX_LINE_CHARS = 48; // character budget per printed roll line — deliberately airy
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function dayOfDate(ddmmyyyy: string): string {
  const m = ddmmyyyy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS[d.getDay()];
}

// The same code can come on two top sheets in one session (B.A. and B.Sc.
// Economics are both MECO). What sets them apart is printed after the code.
export function printedNames(sheets: TopSheet[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const s of sheets) {
    const code = sheetLabel(s);
    const same = sheets.filter((x) => sheetLabel(x) === code);
    const tellsApart = (of: (x: TopSheet) => string) => same.every(of) && new Set(same.map(of)).size === same.length;
    let extra = '';
    if (same.length > 1 && tellsApart((x) => x.course)) {
      const words = same.map((x) => x.course.split(/\s+/));
      let shared = 0;
      while (words.every((w) => w.length > shared + 1 && w[shared] === words[0][shared])) shared++;
      extra = s.course.split(/\s+/).slice(shared).join(' ');
    } else if (same.length > 1 && tellsApart((x) => x.paper)) extra = s.paper;
    names.set(s.id, extra ? `${code} ${extra}` : code);
  }
  return names;
}

// The name typed in Setup, or else the one the session's top sheets agree on
// (without the course, when B.A. and B.Sc. sit together).
export function printedExamName(state: AppState, sheets: TopSheet[]): string {
  if (state.exam.name.trim()) return state.exam.name + (state.exam.scheme ? ` (${state.exam.scheme})` : '');
  const full = new Set(sheets.map((s) => s.examName.trim()));
  if (full.size === 1) return [...full][0];
  const plain = new Set(
    sheets.map((s) => (s.course && s.examName.startsWith(s.course) ? s.examName.slice(s.course.length) : s.examName).trim()),
  );
  return plain.size === 1 ? [...plain][0] : '';
}

export function buildSheetModel(
  state: AppState,
  arrangement: Arrangement,
  plan: RoomPlan,
  room: Room,
  opts: SheetOptions,
): SheetModel {
  const day = dayOfDate(arrangement.date);
  const sheets = state.topSheets.filter((s) => sessionId(s) === arrangement.id);
  const names = printedNames(sheets);
  const rollBlocks: RollBlock[] = plan.groups.map((g) => ({
    label: names.get(g.topSheetId) ?? g.subjectCode,
    count: g.rolls.length,
    lines: rollLines(g.rolls, opts.display, MAX_LINE_CHARS),
    rolls: g.rolls,
  }));
  const total = plan.groups.reduce((n, g) => n + g.rolls.length, 0);
  const benchPlan = opts.content === 'seating' ? null : buildBenchPlan(plan, room, arrangement.benchMode);
  const timeSlot = [arrangement.session, arrangement.timeSlot].filter(Boolean).join(', ');

  return {
    centreName: state.centre.name,
    centreAddress: state.centre.address,
    examName: printedExamName(state, sheets),
    dateDay: day ? `${arrangement.date} (${day})` : arrangement.date,
    timeSlot,
    session: arrangement.session,
    roomNumber: room.number,
    roomNoDisplay:
      opts.copyType === 'notice' && room.building.trim() ? `${room.number} (${room.building.trim()})` : room.number,
    subjects: rollBlocks.map((b) => `${b.label} (${b.count})`),
    rollDisplay: opts.display,
    rollBlocks,
    total,
    benchPlan,
    benchLayout: layOutBenches(benchPlan, room, plan.lineOrder),
    includeSeating: opts.content !== 'bench',
    showAttendance: opts.copyType === 'invigilator',
  };
}

export function buildAllSheetModels(state: AppState, arrangement: Arrangement, opts: SheetOptions): SheetModel[] {
  const roomById = new Map(state.rooms.map((r) => [r.id, r]));
  return withCurrentLabels(arrangement.roomPlans, state.topSheets)
    .filter((p) => p.groups.length > 0 && roomById.has(p.roomId))
    .map((p) => buildSheetModel(state, arrangement, p, roomById.get(p.roomId)!, opts))
    .filter((m) => m.includeSeating || m.benchPlan !== null);
}
