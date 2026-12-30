/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { TopSheet } from '../types';

export interface ExamSession {
  id: string; // `${date}|${session}`, also the id of its arrangement
  date: string;
  session: string;
  sheets: TopSheet[];
}

export const sessionId = (s: { date: string; session: string }) => `${s.date}|${s.session}`;

export const sessionName = (s: { date: string; session: string }) =>
  `${s.date || 'No date'}, ${(s.session || 'no session').toLowerCase()}`;

const PART_OF_DAY = ['MORNING', 'AFTERNOON', 'EVENING'];

// Calendar order. Dates are kept as dd/mm/yyyy, which sorts wrongly as text.
export function bySession(a: { date: string; session: string }, b: { date: string; session: string }): number {
  const key = (s: { date: string; session: string }) => {
    const m = s.date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const part = PART_OF_DAY.indexOf(s.session);
    return `${m ? `${m[3]}${m[2]}${m[1]}` : '99999999'}${part < 0 ? 9 : part}`;
  };
  return key(a).localeCompare(key(b));
}

export function groupSessions(sheets: TopSheet[]): ExamSession[] {
  const map = new Map<string, ExamSession>();
  for (const s of sheets) {
    const id = sessionId(s);
    const entry = map.get(id) ?? { id, date: s.date, session: s.session, sheets: [] };
    entry.sheets.push(s);
    map.set(id, entry);
  }
  return [...map.values()].sort(bySession);
}

// Drop sheets that are already imported: the same students in the same session,
// whatever the file is called and even if the subject code was corrected since.
export function withoutRepeats(existing: TopSheet[], added: TopSheet[]): TopSheet[] {
  const key = (s: TopSheet) => `${sessionId(s)}|${[...s.rolls].sort().join(',')}`;
  const seen = new Set(existing.filter((s) => s.rolls.length > 0).map(key));
  return added.filter((s) => {
    const k = key(s);
    if (s.rolls.length > 0 && seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
