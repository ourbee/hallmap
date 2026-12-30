/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { Fragment, useState } from 'react';
import { saveAs } from 'file-saver';
import { useStore } from '../../state/store';
import type { BenchConfig, Room } from '../../types';
import { makeId } from '../../lib/id';
import { addRooms, parseRoomsCsv, replaceRooms, roomsTemplateCsv, roomsToCsv } from '../../lib/roomsCsv';
import { roomCapacity } from '../../lib/allocate';
import { benchFromColumns, columnsToAdjust } from '../../lib/benches';
import { validateRooms } from '../../lib/validate';
import { ColumnStrip } from '../ColumnStrip';
import { FileDrop } from '../FileDrop';

export function RoomsStep() {
  const { state, update } = useStore();
  const [replaceOnUpload, setReplaceOnUpload] = useState(true);
  const [uploadMsg, setUploadMsg] = useState<string[]>([]);
  const [adjusting, setAdjusting] = useState<string | null>(null); // room whose columns are open

  const setRoom = (id: string, patch: Partial<Room>) =>
    update({ rooms: state.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  const addRoom = () =>
    update({
      rooms: [
        ...state.rooms,
        { id: makeId('room-'), number: '', capacity: 0, building: '', active: true, bench: null },
      ],
    });

  const removeRoom = (room: Room) => {
    const holds = state.arrangements.some((a) => a.roomPlans.some((p) => p.roomId === room.id && p.groups.length > 0));
    if (holds && !window.confirm(`Room ${room.number} has students seated in it. Remove it? They will need another room.`)) return;
    update({ rooms: state.rooms.filter((r) => r.id !== room.id) });
  };

  const setBench = (room: Room, patch: Partial<BenchConfig>) => {
    const bench = { benchCount: 0, seatsPerBench: 0, ...room.bench, ...patch };
    setRoom(room.id, { bench: bench.benchCount || bench.seatsPerBench || bench.columns || bench.uneven ? bench : null });
  };

  // Save the columns as shown. Boxes all left blank mean no bench plan; if only
  // some are blank, the row keeps them and says what is missing.
  const doneAdjusting = (room: Room) => {
    const columns = columnsToAdjust(room);
    if (columns.every((c) => c.benches > 0 && c.seats > 0)) setRoom(room.id, { bench: benchFromColumns(columns) });
    else if (columns.every((c) => !c.benches && !c.seats)) setBench(room, { uneven: undefined });
    setAdjusting(null);
  };

  const onUpload = async (file: File) => {
    const text = await file.text();
    const { rooms, errors } = parseRoomsCsv(text);
    const msgs = [...errors];
    if (rooms.length > 0) {
      update({ rooms: replaceOnUpload ? replaceRooms(state.rooms, rooms) : addRooms(state.rooms, rooms) });
      msgs.unshift(`Imported ${rooms.length} room(s) from ${file.name}.`);
    } else {
      msgs.unshift(`No valid rooms found in ${file.name}.`);
    }
    setUploadMsg(msgs);
  };

  const totalCapacity = state.rooms.filter((r) => r.active).reduce((n, r) => n + roomCapacity(r), 0);

  return (
    <div className="card">
      <h2>Rooms</h2>
      <p className="hint">
        One row per room. Columns marked <span className="required">*</span> must be filled in. Fill in the benches only if you also want a plan of who sits on which bench.
        Add the bench columns to have that plan drawn as a picture of the room.
        Use “Adjust columns” to set the benches and seats of each column.
      </p>

      <div className="stat-row">
        <div className="stat">
          <div className="v">{state.rooms.filter((r) => r.active).length}</div>
          <div className="k">Available rooms</div>
        </div>
        <div className="stat">
          <div className="v">{totalCapacity}</div>
          <div className="k">Seats</div>
        </div>
      </div>

      <details className="fold" open={state.rooms.length === 0}>
      <summary>Upload or download the room list (CSV)</summary>
      <div className="btn-row" style={{ marginBottom: 14 }}>
        <button className="btn" onClick={() => saveAs(new Blob([roomsTemplateCsv()], { type: 'text/csv' }), 'room-master-template.csv')}>
          ⬇ Blank CSV template
        </button>
        <button
          className="btn"
          disabled={state.rooms.length === 0}
          onClick={() => saveAs(new Blob([roomsToCsv(state.rooms)], { type: 'text/csv' }), 'room-master.csv')}
        >
          ⬇ Export current rooms
        </button>
        <label className="checkbox-line">
          <input type="checkbox" checked={replaceOnUpload} onChange={(e) => setReplaceOnUpload(e.target.checked)} />
          Replace existing rooms on upload
        </label>
      </div>

      <div style={{ marginBottom: 14 }}>
        <FileDrop accept=".csv,text/csv" onFiles={(files) => void onUpload(files[0])}>
          <strong>Drop the filled CSV here</strong> or click to browse
        </FileDrop>
      </div>
      </details>

      {uploadMsg.map((m, i) => (
        <div key={i} className={`alert ${/^Imported/.test(m) ? 'ok' : 'warn'}`}>
          {m}
        </div>
      ))}

      {validateRooms(state.rooms).map((w, i) => (
        <div key={i} className={`alert ${w.level}`}>
          {w.message}
        </div>
      ))}

      <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>
              Room No. <span className="required">*</span>
            </th>
            <th>
              Capacity <span className="required">*</span>
            </th>
            <th>Building / Floor</th>
            <th>
              Benches <span className="opt">(optional)</span>
            </th>
            <th>
              Seats per bench <span className="opt">(optional)</span>
            </th>
            <th title="How many columns the benches stand in, facing the board">
              Bench columns <span className="opt">(optional)</span>
            </th>
            <th>Available</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {state.rooms.map((r) => {
            const uneven = r.bench?.uneven;
            const seatKinds = new Set(uneven?.map((c) => c.seats));
            return (
              <Fragment key={r.id}>
                <tr>
                  <td style={{ width: 110 }}>
                    <input type="text" required value={r.number} onChange={(e) => setRoom(r.id, { number: e.target.value })} />
                  </td>
                  <td style={{ width: 100 }}>
                    <input
                      type="number"
                      required
                      min={0}
                      value={r.capacity || ''}
                      onChange={(e) => setRoom(r.id, { capacity: parseInt(e.target.value, 10) || 0 })}
                    />
                  </td>
                  <td>
                    <input type="text" value={r.building} onChange={(e) => setRoom(r.id, { building: e.target.value })} />
                  </td>
                  <td style={{ width: 110 }}>
                    <input
                      type="number"
                      min={0}
                      disabled={Boolean(uneven)}
                      value={(uneven ? uneven.reduce((n, c) => n + c.benches, 0) : r.bench?.benchCount) || ''}
                      placeholder="—"
                      onChange={(e) => setBench(r, { benchCount: parseInt(e.target.value, 10) || 0 })}
                    />
                  </td>
                  <td style={{ width: 120 }}>
                    <input
                      type="number"
                      min={0}
                      disabled={Boolean(uneven)}
                      value={(uneven ? seatKinds.size === 1 && uneven[0].seats : r.bench?.seatsPerBench) || ''}
                      placeholder={uneven ? 'mixed' : '—'}
                      onChange={(e) => setBench(r, { seatsPerBench: parseInt(e.target.value, 10) || 0 })}
                    />
                  </td>
                  <td style={{ width: 120 }}>
                    <input
                      type="number"
                      min={0}
                      aria-label={`Bench columns in room ${r.number}`}
                      disabled={Boolean(uneven)}
                      value={uneven?.length ?? (r.bench?.columns || '')}
                      placeholder={r.bench ? '— (list)' : '—'}
                      onChange={(e) => setBench(r, { columns: parseInt(e.target.value, 10) || undefined })}
                    />
                    {adjusting !== r.id && (
                      <button className="link-btn" onClick={() => setAdjusting(r.id)} aria-label={`Adjust columns in room ${r.number}`}>
                        Adjust columns
                      </button>
                    )}
                  </td>
                  <td style={{ width: 70, textAlign: 'center' }}>
                    <input type="checkbox" checked={r.active} onChange={(e) => setRoom(r.id, { active: e.target.checked })} />
                  </td>
                  <td style={{ width: 60 }}>
                    <button className="btn small danger" aria-label={`Remove room ${r.number}`} onClick={() => removeRoom(r)}>
                      ✕
                    </button>
                  </td>
                </tr>
                {adjusting === r.id && (
                  <tr>
                    <td colSpan={8}>
                      <ColumnStrip
                        room={r}
                        columns={columnsToAdjust(r)}
                        onChange={(next) => setBench(r, { uneven: next })}
                        onEven={
                          uneven &&
                          (() => {
                            const { benchCount, seatsPerBench, columns } = benchFromColumns(uneven);
                            setRoom(r.id, { bench: { benchCount, seatsPerBench, columns } });
                            setAdjusting(null);
                          })
                        }
                        onDone={() => doneAdjusting(r)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>

      <div style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={addRoom}>
          + Add room
        </button>
      </div>
    </div>
  );
}
