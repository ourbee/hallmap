/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useMemo, useState } from 'react';
import { saveAs } from 'file-saver';
import { useStore } from '../../state/store';
import type { CopyType, ExportContent, RollDisplay } from '../../types';
import { benchSeats } from '../../lib/allocate';
import { bySession, sessionId, sessionName } from '../../lib/sessions';
import { buildAllSheetModels } from '../../lib/exportModel';
import type { SheetModel, SheetOptions } from '../../lib/exportModel';
import { validatePlans } from '../../lib/validate';
import { RoomPicture } from '../RoomPicture';

export function ExportStep() {
  const { state, update } = useStore();
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState('');
  const arrangements = useMemo(() => [...state.arrangements].sort(bySession), [state.arrangements]);

  // Follows the session last worked on in Arrange automatically.
  const arrangement =
    state.arrangements.find((a) => a.id === state.activeSessionId) ?? arrangements[0];

  const hasBenchData = Boolean(
    arrangement?.roomPlans.some((p) => {
      const room = state.rooms.find((r) => r.id === p.roomId);
      return room && benchSeats(room) !== null && p.groups.length > 0;
    }),
  );

  const opts: SheetOptions = {
    display: state.exportPrefs.rollDisplay,
    copyType: state.exportPrefs.copyType,
    content: hasBenchData ? state.exportPrefs.content : 'seating',
  };

  const models = useMemo(
    () => (arrangement ? buildAllSheetModels(state, arrangement, opts) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, arrangement, opts.display, opts.copyType, opts.content],
  );

  const [previewIndex, setPreviewIndex] = useState(0);
  const shown = Math.min(previewIndex, Math.max(models.length - 1, 0));
  const preview = models[shown];

  if (state.arrangements.length === 0) {
    return (
      <div className="card">
        <h2>Export</h2>
        <div className="alert warn">No arrangement generated yet. Go to the Arrange step first.</div>
      </div>
    );
  }

  const setPrefs = (patch: Partial<typeof state.exportPrefs>) =>
    update({ exportPrefs: { ...state.exportPrefs, ...patch } });

  const contentSuffix = opts.content === 'both' ? '' : opts.content === 'seating' ? '-seating' : '-bench-plans';
  const fileBase = arrangement
    ? `seating-${arrangement.date.replace(/\//g, '-')}-${arrangement.session.toLowerCase()}-${opts.copyType}${contentSuffix}`
    : 'seating';

  const run = async (label: string, build: () => Promise<void> | void) => {
    setBusy(label);
    setFailed('');
    try {
      await build();
    } catch (err) {
      setFailed(`That file could not be made: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  };

  const exportPdf = async () => {
    const { buildPdf } = await import('../../lib/exportPdf');
    saveAs(buildPdf(models), `${fileBase}.pdf`);
  };

  const exportDocx = async () => {
    const { buildDocx } = await import('../../lib/exportDocx');
    saveAs(await buildDocx(models), `${fileBase}.docx`);
  };

  const exportZip = async () => {
    const [{ buildPdf }, { buildDocx }, { default: JSZip }] = await Promise.all([
      import('../../lib/exportPdf'),
      import('../../lib/exportDocx'),
      import('jszip'),
    ]);
    const zip = new JSZip();
    for (const m of models) {
      const safe = m.roomNumber.replace(/[^\w-]+/g, '_');
      zip.file(`Room-${safe}.pdf`, buildPdf([m]));
      zip.file(`Room-${safe}.docx`, await buildDocx([m]));
    }
    saveAs(await zip.generateAsync({ type: 'blob' }), `${fileBase}-per-room.zip`);
  };

  const exportJson = () => {
    // Fixed options so the JSON always carries every room's full seating data,
    // independent of the copy/content/roll-display toggles above.
    const jsonModels = buildAllSheetModels(state, arrangement, {
      display: 'full',
      copyType: 'invigilator',
      content: 'seating',
    });
    const payload = {
      date: arrangement.date,
      session: arrangement.session,
      rooms: jsonModels.map((m) => ({
        roomNo: m.roomNumber,
        strength: m.total,
        subjects: m.subjects,
      })),
    };
    const jsonName = `seating-${arrangement.date.replace(/\//g, '-')}-${arrangement.session.toLowerCase()}-rooms.json`;
    saveAs(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), jsonName);
  };

  // The sheets are what gets printed, so a broken plan has to be said here too.
  const sheets = state.topSheets.filter((s) => sessionId(s) === arrangement.id);
  const planErrors = validatePlans(
    arrangement.roomPlans,
    state.rooms,
    sheets,
  ).filter((w) => w.level === 'error');

  return (
    <>
      <div className="card">
        <h2>Export</h2>
        <div className="btn-row" style={{ marginBottom: 12 }}>
          {arrangements.length > 1 ? (
            <select
              aria-label="Session"
              value={arrangement.id}
              onChange={(e) => {
                update({ activeSessionId: e.target.value });
                setPreviewIndex(0);
              }}
              style={{ maxWidth: 300 }}
            >
              {arrangements.map((a) => (
                <option key={a.id} value={a.id}>
                  {sessionName(a)}
                </option>
              ))}
            </select>
          ) : (
            <strong>{sessionName(arrangement)}</strong>
          )}
          <span className="muted">
            {models.length} room sheet{models.length === 1 ? '' : 's'}
          </span>
        </div>

        {sheets.length === 0 ? (
          <div className="alert error">
            The top sheets for this session have been removed or moved to another date, so this arrangement is out of date.{' '}
            <button
              className="btn small danger"
              onClick={() => update({ arrangements: state.arrangements.filter((a) => a.id !== arrangement.id) })}
            >
              Delete this arrangement
            </button>
          </div>
        ) : (
          planErrors.map((w, i) => (
            <div key={i} className="alert error">
              {w.message} Fix this in Arrange before printing.
            </div>
          ))
        )}
        {!arrangement.timeSlot && (
          <div className="alert warn">No exam time is set, so the sheets show only the session. You can add it in Arrange.</div>
        )}
        {models.length > 0 && !models[0].examName && (
          <div className="alert warn">The name of the examination is missing, so the sheets do not show it. You can add it in Setup.</div>
        )}
        {failed && <div className="alert error">{failed}</div>}

        <div className="btn-row">
          <button className="btn primary" onClick={() => void run('Building Word document…', exportDocx)} disabled={models.length === 0 || !!busy}>
            ⬇ Word (editable)
          </button>
          <button className="btn primary" onClick={() => void run('Building PDF…', exportPdf)} disabled={models.length === 0 || !!busy}>
            ⬇ PDF (to print)
          </button>
          <button className="btn" onClick={() => void run('Building per-room files…', exportZip)} disabled={models.length === 0 || !!busy}>
            ⬇ One file per room (.zip)
          </button>
          <button
            className="btn"
            onClick={() => void run('Building JSON…', exportJson)}
            disabled={models.length === 0 || !!busy}
            title="Room-wise summary (room, strength, subjects) — upload straight into InvigiRoster"
          >
            ⬇ For InvigiRoster (.json)
          </button>
          {busy && <span className="progress-note">{busy}</span>}
        </div>
        <h3 style={{ marginTop: 20 }}>What to print</h3>
        <div className="btn-row" style={{ marginBottom: 10 }}>
          <span className="opt-label">Copy for</span>
          <div className="radio-group">
            {(['invigilator', 'notice'] as CopyType[]).map((c) => (
              <button
                key={c}
                className={opts.copyType === c ? 'on' : ''}
                onClick={() => setPrefs({ copyType: c })}
                title={
                  c === 'invigilator'
                    ? 'With blank Present / Absent / Signature rows — goes into each exam room'
                    : 'Without those rows — posted outside the centre and each room for students'
                }
              >
                {c === 'invigilator' ? 'Invigilators (with attendance)' : 'Notice board (students)'}
              </button>
            ))}
          </div>
        </div>

        <div className="btn-row" style={{ marginBottom: 10 }}>
          <span className="opt-label">Include</span>
          <div className="radio-group">
            {(['both', 'seating', 'bench'] as ExportContent[]).map((c) => (
              <button
                key={c}
                className={opts.content === c ? 'on' : ''}
                onClick={() => setPrefs({ content: c })}
                disabled={c !== 'seating' && !hasBenchData}
                title={c !== 'seating' && !hasBenchData ? 'No room in this arrangement has bench data' : undefined}
              >
                {c === 'both' ? 'Seating + bench plans' : c === 'seating' ? 'Seating only' : 'Bench plans only'}
              </button>
            ))}
          </div>
        </div>

        <div className="btn-row">
          <span className="opt-label">Roll numbers</span>
          <div className="radio-group">
            {(['full', 'grouped'] as RollDisplay[]).map((d) => (
              <button
                key={d}
                className={opts.display === d ? 'on' : ''}
                onClick={() => setPrefs({ rollDisplay: d })}
                title={d === 'full' ? 'Print every roll number in full' : 'Roll-code prefix on one line, short serials below'}
              >
                {d === 'full' ? 'Full numbers' : 'Grouped by prefix'}
              </button>
            ))}
          </div>
        </div>

      </div>

      {preview && (
        <div className="card">
          <div className="room-head" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Preview</h2>
            <div className="spacer" style={{ flex: 1 }} />
            <button className="btn small" disabled={shown <= 0} onClick={() => setPreviewIndex(shown - 1)}>
              ← Prev
            </button>
            <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
              Room {preview.roomNumber} ({shown + 1} of {models.length})
            </span>
            <button className="btn small" disabled={shown >= models.length - 1} onClick={() => setPreviewIndex(shown + 1)}>
              Next →
            </button>
          </div>
          <SheetPreview model={preview} />
        </div>
      )}
    </>
  );
}

function SheetPreview({ model: m }: { model: SheetModel }) {
  return (
    <>
      {(m.includeSeating || !m.benchLayout) && <PagePreview model={m} />}
      {m.benchLayout && (
        <div className="sheet-preview landscape">
          <div className="c" style={{ fontWeight: 700, fontSize: '1.1rem' }}>{m.centreName || 'Examination Centre'}</div>
          <div className="c">{m.examName}</div>
          <div className="room-line">
            <strong>Room {m.roomNoDisplay}</strong>
            <span>{[m.dateDay, m.timeSlot].filter(Boolean).join(', ')}</span>
            <strong>Total: {m.total}</strong>
          </div>
          <RoomPicture layout={m.benchLayout} />
        </div>
      )}
    </>
  );
}

function PagePreview({ model: m }: { model: SheetModel }) {
  return (
    <div className="sheet-preview">
      {m.includeSeating && (
        <>
          <div className="c" style={{ fontWeight: 700, fontSize: '1.2rem' }}>{m.centreName || 'Examination Centre'}</div>
          <div className="c">{m.centreAddress}</div>
          <div className="c" style={{ fontWeight: 700 }}>{m.examName}</div>
          <table>
            <tbody>
              <tr>
                <td className="lbl">Date &amp; Day</td>
                <td>{m.dateDay}</td>
              </tr>
              <tr>
                <td className="lbl">Time</td>
                <td>{m.timeSlot || m.session}</td>
              </tr>
              <tr>
                <td className="lbl">Room No.</td>
                <td style={{ fontWeight: 700 }}>{m.roomNoDisplay}</td>
              </tr>
              <tr>
                <td className="lbl">Subject(s) &amp; Code(s)</td>
                <td style={{ fontWeight: 700 }}>{m.subjects.join(';  ')}</td>
              </tr>
              <tr>
                <td className="lbl">Roll Numbers (subject-wise)</td>
                <td>
                  {m.rollBlocks.map((b, i) => (
                    <div key={i} style={{ marginBottom: 8 }}>
                      <div style={{ fontWeight: 700 }}>
                        {b.label} ({b.count})
                      </div>
                      {b.lines.map((l, j) => (
                        <div key={j} className="roll-line">
                          {l}
                        </div>
                      ))}
                    </div>
                  ))}
                </td>
              </tr>
              <tr>
                <td className="lbl">Total Number of Students</td>
                <td style={{ fontWeight: 700 }}>{m.total}</td>
              </tr>
              {m.showAttendance && (
                <>
                  <tr>
                    <td className="lbl">Total Present</td>
                    <td style={{ height: 34 }} />
                  </tr>
                  <tr>
                    <td className="lbl">Total Absent (with roll numbers of absent candidates)</td>
                    <td style={{ height: 56 }} />
                  </tr>
                  <tr>
                    <td className="lbl">Signature of Invigilators</td>
                    <td style={{ height: 56 }} />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </>
      )}
      {m.benchPlan && !m.benchLayout && (
        <>
          <div style={{ fontWeight: 700, marginTop: m.includeSeating ? 18 : 0 }} className={m.includeSeating ? '' : 'c'}>
            Bench Plan — Room {m.roomNumber}
          </div>
          {!m.includeSeating && (
            <div className="c" style={{ marginBottom: 6 }}>
              {m.dateDay} &nbsp;•&nbsp; {m.timeSlot || m.session}
            </div>
          )}
          <table>
            <tbody>
              {m.benchPlan.map((bench, i) =>
                bench.length > 0 ? (
                  <tr key={i}>
                    <td className="lbl" style={{ width: '18%' }}>
                      Bench {i + 1}
                    </td>
                    <td className="roll-line">{bench.map((s) => `${s.roll} (${s.subjectCode})`).join('    ')}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
