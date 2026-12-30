/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { BenchColumn, Room } from '../types';
import { columnLetter } from '../lib/benchLayout';

// Opens under a room's row to set benches and seats column by column.
export function ColumnStrip({
  room,
  columns,
  onChange,
  onEven,
  onDone,
}: {
  room: Room;
  columns: BenchColumn[];
  onChange: (columns: BenchColumn[]) => void;
  onEven?: () => void; // only for columns that are not equal now
  onDone: () => void;
}) {
  const box = (key: keyof BenchColumn, name: string) =>
    columns.map((c, i) => (
      <td key={i}>
        <input
          type="number"
          min={1}
          aria-label={`${name} in column ${columnLetter(i)} of room ${room.number}`}
          value={c[key] || ''}
          onChange={(e) => {
            const value = parseInt(e.target.value, 10) || 0;
            onChange(columns.map((x, j) => (j === i ? { ...x, [key]: value } : x)));
          }}
        />
      </td>
    ));

  const complete = columns.every((c) => c.benches > 0 && c.seats > 0);
  const seats = complete ? columns.reduce((n, c) => n + c.benches * c.seats, 0) : null;
  let badge = 'amber';
  let total = 'Fill in every box';
  if (seats !== null && seats === room.capacity) {
    badge = 'green';
    total = `${seats} seats, same as the capacity`;
  } else if (seats !== null && room.capacity <= 0) {
    total = `${seats} seats. Fill in the capacity of the room too.`;
  } else if (seats !== null) {
    total = `${seats} seats, but the capacity is ${room.capacity}. ${Math.min(seats, room.capacity)} can be seated.`;
  }

  return (
    <div className="column-strip">
      <div className="btn-row">
        <strong>{room.number ? `Room ${room.number}` : 'This room'}, column by column</strong>
        <span className={`badge ${badge}`}>{total}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th />
              {columns.map((_, i) => (
                <th key={i}>Column {columnLetter(i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Benches</th>
              {box('benches', 'Benches')}
            </tr>
            <tr>
              <th>Seats per bench</th>
              {box('seats', 'Seats per bench')}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="btn-row">
        <button className="btn small primary" onClick={onDone}>
          Done
        </button>
        <button className="btn small" onClick={() => onChange([...columns, columns[columns.length - 1]])}>
          + Add column
        </button>
        <button className="btn small" disabled={columns.length < 2} onClick={() => onChange(columns.slice(0, -1))}>
          Remove column {columnLetter(columns.length - 1)}
        </button>
        {onEven && (
          <button className="btn small" onClick={onEven}>
            Make columns equal again
          </button>
        )}
      </div>
    </div>
  );
}
