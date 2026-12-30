/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { seatsAcross } from '../lib/benchLayout';
import type { BenchLayout } from '../lib/benchLayout';

// The room facing the board, with the student on every seat. Give the subjects
// in order to tint each one; leave them out for how it looks in print.
export function RoomPicture({ layout, subjects }: { layout: BenchLayout; subjects?: string[] }) {
  const tint = (code: string) => (subjects ? `tint-${subjects.indexOf(code) % 6}` : '');
  return (
    <div className="room-picture">
      <div style={{ minWidth: seatsAcross(layout) * 62 + layout.length * 16 }}>
        <div className="board">WHITEBOARD</div>
        <div className="bench-columns" style={{ gridTemplateColumns: layout.map((c) => `minmax(0, ${c.seats}fr)`).join(' ') }}>
          {layout.map((column) => (
            <div key={column.letter}>
              <div className="column-name">Column {column.letter}</div>
              {column.benches.map((bench) => (
                <div key={bench.name} className="bench">
                  <div className="bench-no">{bench.name}</div>
                  <div className="bench-seats" style={{ gridTemplateColumns: `repeat(${column.seats}, minmax(0, 1fr))` }}>
                    {bench.seats.map((s, i) =>
                      s ? (
                        <div key={i} className={`seat ${tint(s.subjectCode)}`}>
                          <strong>{s.roll}</strong>
                          <span>{s.subjectCode}</span>
                        </div>
                      ) : (
                        <div key={i} className="seat empty">
                          {subjects && 'empty'}
                        </div>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
