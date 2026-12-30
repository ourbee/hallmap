/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import type { CSSProperties } from 'react';
import { columnLetter } from '../lib/benchLayout';
import type { BenchLayout } from '../lib/benchLayout';

// The room facing the board, with the student on every seat. Give the subjects
// in order to tint each one; leave them out for how it looks in print.
export function RoomPicture({ layout, subjects }: { layout: BenchLayout; subjects?: string[] }) {
  const seats = layout[0][0].seats.length;
  const tint = (code: string) => (subjects ? `tint-${subjects.indexOf(code) % 6}` : '');
  return (
    <div className="room-picture">
      <div style={{ minWidth: layout.length * (seats * 62 + 16) }}>
        <div className="board">WHITEBOARD</div>
        <div className="bench-columns" style={{ '--columns': layout.length, '--seats': seats } as CSSProperties}>
          {layout.map((column, c) => (
            <div key={c}>
              <div className="column-name">Column {columnLetter(c)}</div>
              {column.map((bench) => (
                <div key={bench.name} className="bench">
                  <div className="bench-no">{bench.name}</div>
                  <div className="bench-seats">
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
