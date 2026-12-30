/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { seatsAcross } from '../lib/benchLayout';
import type { BenchLayout, PlacedColumn } from '../lib/benchLayout';

// The room facing the board, with the student on every seat. Give the subjects
// in order to tint each one; leave them out for how it looks in print. With
// onSwap, a line of seats can be dragged onto another line of its column.
export function RoomPicture({
  layout,
  subjects,
  onSwap,
}: {
  layout: BenchLayout;
  subjects?: string[];
  onSwap?: (column: number, a: number, b: number) => void;
}) {
  return (
    <div className="room-picture">
      <div style={{ minWidth: seatsAcross(layout) * 62 + layout.length * 16 }}>
        <div className="board">WHITEBOARD</div>
        <div className="bench-columns" style={{ gridTemplateColumns: layout.map((c) => `minmax(0, ${c.seats}fr)`).join(' ') }}>
          {layout.map((column, c) => (
            <Column
              key={column.letter}
              column={column}
              subjects={subjects}
              onSwap={onSwap && column.seats > 1 ? (a, b) => onSwap(c, a, b) : undefined}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

interface Drag {
  line: number;
  startX: number;
  dx: number;
  lineWidth: number;
}

function Column({
  column,
  subjects,
  onSwap,
}: {
  column: PlacedColumn;
  subjects?: string[];
  onSwap?: (a: number, b: number) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const last = column.seats - 1;
  const lineAt = (d: Drag) => Math.min(last, Math.max(0, d.line + Math.round(d.dx / d.lineWidth)));
  const over = drag ? lineAt(drag) : 0;

  // The mouse can take hold of any seat. A finger has to use the grip, so that
  // touching the seats still scrolls the page.
  const start = (e: PointerEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-line]');
    if (!onSwap || !target || e.button !== 0) return;
    if (e.pointerType !== 'mouse' && !target.classList.contains('line-grip')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ line: Number(target.dataset.line), startX: e.clientX, dx: 0, lineWidth: target.offsetWidth });
  };
  const move = (e: PointerEvent) => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.startX });
  };
  const drop = (e: PointerEvent) => {
    if (drag) {
      const to = lineAt({ ...drag, dx: e.clientX - drag.startX });
      if (to !== drag.line) onSwap?.(drag.line, to);
    }
    setDrag(null);
  };

  // The held line follows the pointer; the one it would swap with makes way.
  const moving = (line: number): { className: string; style?: CSSProperties } => {
    if (!drag) return { className: '' };
    if (line === drag.line) {
      const dx = Math.min((last - line) * drag.lineWidth, Math.max(-line * drag.lineWidth, drag.dx));
      return { className: 'lifted', style: { transform: `translateX(${dx}px)` } };
    }
    const dx = line === over ? (drag.line - over) * drag.lineWidth : 0;
    return { className: 'giving-way', style: { transform: `translateX(${dx}px)` } };
  };

  const lines = { gridTemplateColumns: `repeat(${column.seats}, minmax(0, 1fr))` };
  const tint = (code: string) => (subjects ? `tint-${subjects.indexOf(code) % 6}` : '');
  return (
    <div
      className={`${onSwap ? 'movable' : ''} ${drag ? 'dragging' : ''}`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={() => setDrag(null)}
    >
      <div className="column-name">Column {column.letter}</div>
      {onSwap && (
        <div className="line-grips" style={lines}>
          {Array.from({ length: column.seats }, (_, i) => (
            <button
              key={i}
              data-line={i}
              className={`line-grip ${moving(i).className}`}
              style={moving(i).style}
              title="Drag sideways to swap this line with another"
              aria-label={`Line ${i + 1} of column ${column.letter}. Press the left or right arrow key to move it.`}
              onKeyDown={(e) => {
                const to = i + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
                if (to === i || to < 0 || to > last) return;
                e.preventDefault();
                onSwap(i, to);
                (e.currentTarget.parentElement!.children[to] as HTMLElement).focus();
              }}
            >
              ⠿
            </button>
          ))}
        </div>
      )}
      {column.benches.map((bench) => (
        <div key={bench.name} className="bench">
          <div className="bench-no">{bench.name}</div>
          <div className="bench-seats" style={lines}>
            {bench.seats.map((s, i) => {
              const { className, style } = moving(i);
              return s ? (
                <div key={i} data-line={i} className={`seat ${tint(s.subjectCode)} ${className}`} style={style}>
                  <strong>{s.roll}</strong>
                  <span>{s.subjectCode}</span>
                </div>
              ) : (
                <div key={i} data-line={i} className={`seat empty ${className}`} style={style}>
                  {subjects && 'empty'}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
