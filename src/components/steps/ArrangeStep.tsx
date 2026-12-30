/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import type { Arrangement, BenchMode, Room, RoomPlan, SessionDraft, SubjectGroup } from '../../types';
import { allocateRooms, buildBenchPlan, moveGroup, moveRoom, roomCapacity, withCurrentLabels } from '../../lib/allocate';
import { describeBenches } from '../../lib/benches';
import { layOutBenches, swapLines } from '../../lib/benchLayout';
import { bySession, groupSessions, sessionName } from '../../lib/sessions';
import { checkSeating, validatePlans, validateRooms, validateSession } from '../../lib/validate';
import { RoomPicture } from '../RoomPicture';

const seatsTaken = (plan: RoomPlan) => plan.groups.reduce((n, g) => n + g.rolls.length, 0);

export function ArrangeStep() {
  const { state, update } = useStore();
  const [undo, setUndo] = useState<Arrangement[]>([]);

  const sessions = useMemo(() => groupSessions(state.topSheets), [state.topSheets]);
  const selected = sessions.find((s) => s.id === state.activeSessionId) ?? sessions[0];

  if (!selected) {
    return (
      <div className="card">
        <h2>Arrange</h2>
        <div className="alert warn">No top sheets imported yet. Go to the Import step first.</div>
      </div>
    );
  }

  const arrangement = state.arrangements.find((a) => a.id === selected.id);
  const plans = arrangement ? withCurrentLabels(arrangement.roomPlans, selected.sheets) : [];

  // Exam times rarely change from day to day: offer the last one used for the
  // same part of the day.
  const usual = [...state.arrangements].sort(bySession).filter((a) => a.session === selected.session && a.timeSlot).pop();
  const settings: SessionDraft = arrangement ??
    state.sessionDrafts[selected.id] ?? { timeSlot: usual?.timeSlot ?? '', benchMode: usual?.benchMode ?? 'sequential' };

  const saveArrangement = (a: Arrangement) =>
    update({ arrangements: [...state.arrangements.filter((x) => x.id !== a.id), a], activeSessionId: a.id });

  const setSettings = (patch: Partial<SessionDraft>) => {
    if (arrangement) {
      saveArrangement({ ...arrangement, ...patch });
      return;
    }
    const { timeSlot, benchMode } = settings;
    update({ sessionDrafts: { ...state.sessionDrafts, [selected.id]: { timeSlot, benchMode, ...patch } } });
  };

  const setPlans = (roomPlans: RoomPlan[]) => {
    if (!arrangement) return;
    setUndo((u) => [...u.slice(-29), arrangement]);
    saveArrangement({ ...arrangement, roomPlans });
  };

  const generate = () => {
    if (arrangement) setUndo((u) => [...u.slice(-29), arrangement]);
    saveArrangement({
      id: selected.id,
      date: selected.date,
      session: selected.session,
      timeSlot: settings.timeSlot,
      benchMode: settings.benchMode,
      roomPlans: allocateRooms(state.rooms, selected.sheets, plans.filter((p) => p.locked)),
      generatedAt: Date.now(),
    });
  };

  const lastChange = undo.filter((a) => a.id === selected.id).pop();
  const undoLast = () => {
    if (!lastChange || !arrangement) return;
    setUndo((u) => u.filter((a) => a !== lastChange));
    saveArrangement({ ...arrangement, roomPlans: lastChange.roomPlans });
  };

  const warnings = [
    ...validateRooms(state.rooms).filter((w) => w.level === 'error'),
    ...validateSession(selected.sheets, state.rooms, state.centre.code, state.allotment),
    ...(arrangement ? validatePlans(plans, state.rooms, selected.sheets) : []),
  ];

  const available = state.rooms.filter((r) => r.active);
  const totalStudents = selected.sheets.reduce((n, s) => n + s.rolls.length, 0);
  const totalSeats = available.reduce((n, r) => n + roomCapacity(r), 0);
  const seated = arrangement ? checkSeating(plans, state.rooms, selected.sheets).seated : 0;
  const used = plans.filter((p) => p.groups.length > 0);
  const empty = plans.filter((p) => p.groups.length === 0 && state.rooms.some((r) => r.id === p.roomId));

  const card = (plan: RoomPlan) => (
    <RoomCard
      key={plan.roomId}
      plan={plan}
      plans={plans}
      benchMode={settings.benchMode}
      rooms={state.rooms}
      onMove={(gi, to) => setPlans(moveGroup(plans, plan.roomId, gi, to))}
      onMoveAll={(to) => setPlans(moveRoom(plans, plan.roomId, to))}
      onLock={(locked) => setPlans(plans.map((p) => (p.roomId === plan.roomId ? { ...p, locked } : p)))}
      onLineOrder={(lineOrder) => setPlans(plans.map((p) => (p.roomId === plan.roomId ? { ...p, lineOrder } : p)))}
    />
  );

  return (
    <>
      <div className="card">
        <h2>Arrange</h2>
        <div className="session-fields">
          <div className="field">
            <label htmlFor="arrange-session">Session</label>
            <select id="arrange-session" value={selected.id} onChange={(e) => update({ activeSessionId: e.target.value })}>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionName(s)} ({s.sheets.length} subject{s.sheets.length === 1 ? '' : 's'})
                  {state.arrangements.some((a) => a.id === s.id) ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="arrange-time">Exam time (printed on the sheets)</label>
            <input
              id="arrange-time"
              type="text"
              placeholder="e.g. 10:00 A.M. – 12:00 Noon"
              value={settings.timeSlot}
              onChange={(e) => setSettings({ timeSlot: e.target.value })}
            />
          </div>
        </div>

        <div className="btn-row" style={{ marginBottom: 14 }}>
          <span className="opt-label">On each bench</span>
          <div className="radio-group">
            {(['sequential', 'interleave'] as BenchMode[]).map((m) => (
              <button
                key={m}
                className={settings.benchMode === m ? 'on' : ''}
                aria-pressed={settings.benchMode === m}
                onClick={() => setSettings({ benchMode: m })}
                title={
                  m === 'sequential'
                    ? 'Fill benches in roll order, keeping subjects together'
                    : 'Neighbours sit for different papers, with an empty seat between them where there is room'
                }
              >
                {m === 'sequential' ? 'Keep subjects together' : 'Mix subjects'}
              </button>
            ))}
          </div>
        </div>

        <div className="btn-row">
          <button className={`btn ${arrangement ? '' : 'primary'}`} onClick={generate} disabled={available.length === 0}>
            {arrangement ? '↻ Generate again (locked rooms stay)' : 'Generate arrangement'}
          </button>
          {lastChange && (
            <button className="btn" onClick={undoLast}>
              ↶ Undo
            </button>
          )}
          <span className="muted">
            {totalStudents} students, {totalSeats} seats in {available.length} room{available.length === 1 ? '' : 's'}
          </span>
        </div>
        {available.length === 0 && (
          <div className="alert warn" style={{ marginTop: 12 }}>
            No rooms are available yet. Add them in the Rooms step.
          </div>
        )}

        <div style={{ marginTop: 14 }}>
          {arrangement && seated === totalStudents && !warnings.some((w) => w.level === 'error') && (
            <div className="alert ok">
              All {seated} students are seated, in {used.length} room{used.length === 1 ? '' : 's'}.
            </div>
          )}
          {arrangement && seated < totalStudents && (
            <div className="alert error">
              {seated} of {totalStudents} students are seated.
            </div>
          )}
          {warnings.map((w, i) => (
            <div key={i} className={`alert ${w.level}`}>
              {w.message}
            </div>
          ))}
        </div>
      </div>

      {arrangement && (
        <div className="card">
          <h2>Rooms in use</h2>
          <p className="hint">
            Move a subject with the list beside it. Lock a room to keep it as it is when you generate again.
          </p>
          {used.map(card)}
          {empty.length > 0 && (
            <details className="fold">
              <summary>
                {empty.length} empty room{empty.length === 1 ? '' : 's'}
              </summary>
              {empty.map(card)}
            </details>
          )}
        </div>
      )}
    </>
  );
}

function RoomCard({
  plan,
  plans,
  benchMode,
  rooms,
  onMove,
  onMoveAll,
  onLock,
  onLineOrder,
}: {
  plan: RoomPlan;
  plans: RoomPlan[];
  benchMode: BenchMode;
  rooms: Room[];
  onMove: (groupIndex: number, toRoomId: string) => void;
  onMoveAll: (toRoomId: string) => void;
  onLock: (locked: boolean) => void;
  onLineOrder: (lineOrder: number[][]) => void;
}) {
  const room = rooms.find((r) => r.id === plan.roomId);
  const here = seatsTaken(plan);
  const taken = new Map(plans.map((p) => [p.roomId, seatsTaken(p)]));
  const free = (r: Room) => roomCapacity(r) - (taken.get(r.id) ?? 0);
  const others = rooms.filter((r) => r.active && r.id !== plan.roomId);

  const lines = plan.groups.map((g, gi) => (
    <GroupLine key={gi} group={g} others={others} free={free} onMove={(to) => onMove(gi, to)} />
  ));

  if (!room) {
    // The room was deleted after this plan was made. Keep its students in view
    // until they are moved, rather than hiding them.
    return (
      <div className="room-card over">
        <div className="room-head">
          <h3>Room no longer in the list</h3>
          <span className="badge red">{here} to move</span>
        </div>
        {lines}
      </div>
    );
  }

  const seats = roomCapacity(room);
  const over = here > seats;
  const benchPlan = buildBenchPlan(plan, room, benchMode);
  const layout = layOutBenches(benchPlan, room, plan.lineOrder);
  // An occupied room that could take everyone here, which would free this one.
  const mergeTarget =
    here > 0 && !plan.locked
      ? others.filter((r) => (taken.get(r.id) ?? 0) > 0 && free(r) >= here).sort((a, b) => free(a) - free(b))[0]
      : undefined;

  return (
    <div className={`room-card ${over ? 'over' : ''}`}>
      <div className="room-head">
        <h3>Room {room.number}</h3>
        <span className={`badge ${over ? 'red' : here > 0 ? 'green' : 'blue'}`}>
          {here} of {seats} seats
        </span>
        {benchPlan && (
          <span className="muted">
            {describeBenches(room)}
          </span>
        )}
        <div className="spacer" />
        {mergeTarget && (
          <button className="btn small" onClick={() => onMoveAll(mergeTarget.id)} title="Frees this room">
            Move all to Room {mergeTarget.number}
          </button>
        )}
        <label className="checkbox-line">
          <input type="checkbox" checked={plan.locked} onChange={(e) => onLock(e.target.checked)} />
          Lock
        </label>
      </div>
      {lines}
      {benchPlan && here > 0 && (
        <details className="bench-details" style={{ marginTop: 8 }}>
          <summary>Bench plan</summary>
          {layout ? (
            <>
              <p className="muted drag-hint">Drag a line of seats sideways to swap it with another line in its column.</p>
              <RoomPicture
                layout={layout}
                subjects={[...new Set(plan.groups.map((g) => g.subjectCode))]}
                onSwap={(column, a, b) => onLineOrder(swapLines(layout, plan.lineOrder, column, a, b))}
              />
            </>
          ) : (
            benchPlan.map((bench, i) =>
              bench.length > 0 ? (
                <div key={i} className="bench-row">
                  <span className="bn">Bench {i + 1}</span>
                  <span className="seats">{bench.map((s) => `${s.roll} (${s.subjectCode})`).join('   ')}</span>
                </div>
              ) : null,
            )
          )}
        </details>
      )}
    </div>
  );
}

function GroupLine({
  group: g,
  others,
  free,
  onMove,
}: {
  group: SubjectGroup;
  others: Room[];
  free: (r: Room) => number;
  onMove: (toRoomId: string) => void;
}) {
  return (
    <div className="group-line">
      <strong>
        {g.subjectCode} ({g.rolls.length})
      </strong>
      <span className="rolls">
        {g.rolls.length > 2 ? `${g.rolls[0]} … ${g.rolls[g.rolls.length - 1]}` : g.rolls.join(' ')}
      </span>
      {others.length > 0 && (
        <select
          className="move-to"
          aria-label={`Move ${g.subjectCode} to another room`}
          value=""
          onChange={(e) => e.target.value && onMove(e.target.value)}
        >
          <option value="">Move to…</option>
          {others.map((r) => (
            <option key={r.id} value={r.id}>
              Room {r.number}: {free(r) > 0 ? `${free(r)} free${free(r) < g.rolls.length ? ' (too few)' : ''}` : 'full'}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
