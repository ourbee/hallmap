/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useState } from 'react';
import { useStore } from '../../state/store';
import type { TopSheet } from '../../types';
import { makeId } from '../../lib/id';
import { extractPdfPages } from '../../lib/pdfText';
import type { PageLines } from '../../lib/pdfText';
import { parseTopSheetPages, parsePastedRolls } from '../../lib/parseTopSheet';
import { parseAllotment } from '../../lib/parseAllotment';
import { dayOfDate } from '../../lib/exportModel';
import { splitRoll } from '../../lib/rollFormat';
import { groupSessions, sessionName, withoutRepeats } from '../../lib/sessions';
import { FileDrop } from '../FileDrop';
import { FoldRow } from '../FoldRow';

function textToPages(texts: string[]): PageLines[] {
  return texts.map((t) => {
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return { lines, raw: lines.join('\n') };
  });
}

interface Notice {
  kind: 'ok' | 'warn' | 'error';
  text: string;
}

export function ImportStep() {
  const { state, update } = useStore();
  const [busy, setBusy] = useState('');
  const [notices, setNotices] = useState<Notice[]>([]);
  const [ocrCandidates, setOcrCandidates] = useState<File[]>([]);
  const [openId, setOpenId] = useState(''); // a sheet just added by hand

  const rollExample = state.importPrefs.rollExample;

  // Running tally of everything imported so far, shown beside the example box.
  const totalRolls = state.topSheets.reduce((n, s) => n + s.rolls.length, 0);
  const pageCount = new Set(state.topSheets.map((s) => `${s.sourceFile}|${s.sourcePage}`)).size;
  const rollCodeCount = new Set(state.topSheets.flatMap((s) => s.rolls.map((r) => splitRoll(r).prefix || r))).size;

  const setSheet = (id: string, patch: Partial<TopSheet>) =>
    update({ topSheets: state.topSheets.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const removeSheet = (sheet: TopSheet) => {
    if (sheet.rolls.length > 0 && !window.confirm(`Remove ${sheet.subjectCode || 'this sheet'} (${sheet.rolls.length} roll numbers)?`)) return;
    update((s) => ({ topSheets: s.topSheets.filter((x) => x.id !== sheet.id) }));
  };

  // Add what was read, leaving out sheets that are already here.
  const addSheets = (added: TopSheet[], from: string): Notice[] => {
    if (added.length === 0) return [];
    const fresh = withoutRepeats(state.topSheets, added);
    update((s) => ({ topSheets: [...s.topSheets, ...withoutRepeats(s.topSheets, added)] }));
    const skipped = added.length - fresh.length;
    const out: Notice[] = [];
    if (fresh.length > 0) {
      const rolls = fresh.reduce((n, s) => n + s.rolls.length, 0);
      out.push({ kind: 'ok', text: `Read ${fresh.length} top sheet(s) with ${rolls} roll numbers${from}.` });
    }
    if (skipped > 0) out.push({ kind: 'warn', text: `${skipped} sheet(s) were already here and were not added again.` });
    return out;
  };

  const importTopSheets = async (files: File[]) => {
    setNotices([]);
    setOcrCandidates([]);
    const added: TopSheet[] = [];
    const needsOcr: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const isImage = /^image\//.test(file.type) || /\.(png|jpe?g|webp|heic|bmp|tiff?)$/i.test(file.name);
      try {
        if (isImage) {
          // Images can't carry a text layer — go straight to OCR.
          const { ocrImage } = await import('../../lib/ocr');
          setBusy(`Running OCR on ${file.name}…`);
          const text = await ocrImage(file, setBusy);
          const sheets = parseTopSheetPages(textToPages([text]), `${file.name} (OCR)`, rollExample);
          if (sheets.length === 0) errors.push(`${file.name}: OCR found no roll numbers. Add the sheet manually and paste them in.`);
          added.push(...sheets);
        } else {
          setBusy(`Reading ${file.name}…`);
          const pages = await extractPdfPages(await file.arrayBuffer());
          const sheets = parseTopSheetPages(pages, file.name, rollExample);
          if (sheets.length === 0) needsOcr.push(file);
          added.push(...sheets);
        }
      } catch (err) {
        errors.push(`Could not read ${file.name}: ${err instanceof Error ? err.message : String(err)}. If it is a scanned or unusual file, try the manual entry option.`);
      }
    }
    setBusy('');
    setOcrCandidates(needsOcr);
    setNotices([
      ...errors.map((text): Notice => ({ kind: 'error', text })),
      ...needsOcr.map(
        (f): Notice => ({ kind: 'warn', text: `${f.name}: no roll numbers found. It may be a scan; try reading it with OCR below.` }),
      ),
      ...addSheets(added, ''),
    ]);
  };

  const runOcr = async (file: File) => {
    try {
      const { ocrPdfPages } = await import('../../lib/ocr');
      const texts = await ocrPdfPages(await file.arrayBuffer(), setBusy);
      const sheets = parseTopSheetPages(textToPages(texts), `${file.name} (OCR)`, rollExample);
      setBusy('');
      setNotices(
        sheets.length > 0
          ? addSheets(sheets, ` from ${file.name} by OCR. Check every field and roll number`)
          : [{ kind: 'error', text: `OCR could not find roll numbers in ${file.name}. Add the sheet manually.` }],
      );
      if (sheets.length > 0) setOcrCandidates((c) => c.filter((f) => f !== file));
    } catch (err) {
      setBusy('');
      setNotices([{ kind: 'error', text: `OCR failed: ${err instanceof Error ? err.message : String(err)}` }]);
    }
  };

  const addManualSheet = () => {
    const id = makeId('ts-');
    setOpenId(id);
    update({
      topSheets: [
        ...state.topSheets,
        {
          id,
          subjectCode: '',
          paper: '',
          course: '',
          examName: state.exam.name,
          date: '',
          session: 'MORNING',
          centreCode: state.centre.code,
          packetNo: '',
          expectedCount: null,
          rolls: [],
          sourceFile: 'manual entry',
          sourcePage: 1,
        },
      ],
    });
  };

  const importAllotment = async (file: File) => {
    setBusy(`Reading ${file.name}…`);
    try {
      const pages = await extractPdfPages(await file.arrayBuffer());
      const result = parseAllotment(pages, file.name);
      setBusy('');
      if (result.ranges.length === 0) {
        setNotices([{ kind: 'warn', text: `No allotment ranges found in ${file.name}.` }]);
        return;
      }
      const found = result.centre;
      const centreFilled = (['name', 'code', 'phone', 'zone'] as const).some((k) => found[k] && !state.centre[k]);
      update((s) => ({
        allotment: result.ranges,
        centre: {
          ...s.centre,
          name: s.centre.name || found.name || '',
          code: s.centre.code || found.code || '',
          phone: s.centre.phone || found.phone || '',
          zone: s.centre.zone || found.zone || '',
        },
        exam: { ...s.exam, name: s.exam.name || result.examName || '' },
      }));
      setNotices([{
        kind: 'ok',
        text: `Loaded ${result.ranges.length} allotment range(s)${centreFilled ? ' and filled in centre details from the letter' : ''}. Roll numbers will now be validated against these ranges.`,
      }]);
    } catch (err) {
      setBusy('');
      setNotices([{ kind: 'error', text: `Could not read ${file.name}: ${err instanceof Error ? err.message : String(err)}` }]);
    }
  };

  return (
    <>
      <div className="card">
        <h2>Top Sheets</h2>
        <p className="hint">
          Upload the top sheets of any number of exam days, as PDFs, photos or scans. One file can hold several
          sheets, and repeats are skipped.
        </p>

        <FileDrop
          accept=".pdf,application/pdf,image/*"
          multiple
          onFiles={(files) => void importTopSheets(files)}
        >
          <strong>Drop top sheets here</strong> or click to browse
          <div style={{ fontSize: '0.8rem', marginTop: 4 }}>PDF, JPG, PNG…</div>
        </FileDrop>

        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={addManualSheet}>
            + Add a sheet manually
          </button>
          {ocrCandidates.map((file) => (
            <button key={file.name} className="btn" disabled={!!busy} onClick={() => void runOcr(file)}>
              Read {file.name} with OCR
            </button>
          ))}
        </div>
        <details className="fold" style={{ marginTop: 10 }}>
          <summary>Roll numbers not being picked up?</summary>
          <div className="field" style={{ maxWidth: 420 }}>
            <label htmlFor="roll-example">Type one example; the next upload or paste will look for that pattern</label>
            <input
              id="roll-example"
              type="text"
              value={rollExample}
              placeholder="e.g. 232035-11-0026"
              onChange={(e) => update({ importPrefs: { rollExample: e.target.value } })}
            />
          </div>
        </details>

        {busy && <p className="progress-note" style={{ marginTop: 10 }}>{busy}</p>}
        {notices.map((n, i) => (
          <div key={i} className={`alert ${n.kind}`} style={{ marginTop: 10 }}>
            {n.text}
          </div>
        ))}
      </div>

      {state.topSheets.length > 0 && (
        <div className="card">
          <h2>Imported sheets</h2>
          <p className="hint">
            {totalRolls} roll number{totalRolls === 1 ? '' : 's'} from {pageCount} page{pageCount === 1 ? '' : 's'} and{' '}
            {rollCodeCount} roll code{rollCodeCount === 1 ? '' : 's'}. Open a sheet to correct it.
          </p>
          {groupSessions(state.topSheets).map((g) => (
            <section key={g.id} className="session-group">
              <h3>
                {sessionName(g)}
                <span className="muted">
                  {' '}
                  {dayOfDate(g.date)} · {g.sheets.length} sheet{g.sheets.length === 1 ? '' : 's'},{' '}
                  {g.sheets.reduce((n, s) => n + s.rolls.length, 0)} students
                </span>
              </h3>
              {g.sheets.map((s) => (
                <SheetEditor
                  key={s.id}
                  sheet={s}
                  startOpen={s.id === openId}
                  rollExample={rollExample}
                  onChange={(p) => {
                    setOpenId(s.id); // a new date moves the sheet to another group; keep it open
                    setSheet(s.id, p);
                  }}
                  onRemove={() => removeSheet(s)}
                />
              ))}
            </section>
          ))}
        </div>
      )}

      <div className="card">
        <h2>
          Allotment Letter <span className="badge blue">optional</span>
        </h2>
        <p className="hint">
          Fills in the centre details, and warns you about roll numbers outside your centre's allotted ranges.
        </p>
        <FileDrop accept=".pdf,application/pdf" onFiles={(files) => void importAllotment(files[0])}>
          <strong>Drop the allotment PDF here</strong> or click to browse
        </FileDrop>
        {state.allotment.length > 0 && (
          <div className="btn-row" style={{ marginTop: 10 }}>
            <span className="badge green">{state.allotment.length} ranges loaded</span>
            <button className="btn small danger" onClick={() => update({ allotment: [] })}>
              Clear
            </button>
          </div>
        )}
        {state.allotment.length > 0 && (
          <details className="fold" style={{ marginTop: 10 }}>
          <summary>See the ranges</summary>
          <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>College</th>
                <th>Category</th>
                <th>Roll code</th>
                <th>From</th>
                <th>To</th>
                <th>Count</th>
              </tr>
            </thead>
            <tbody>
              {state.allotment.map((a) => (
                <tr key={a.id}>
                  <td>
                    [{a.collegeCode}] {a.collegeName}
                  </td>
                  <td>{a.category}</td>
                  <td>{a.rollCode}</td>
                  <td>{a.from}</td>
                  <td>{a.to}</td>
                  <td>{a.count ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </details>
        )}
      </div>
    </>
  );
}

// dd/mm/yyyy ↔ yyyy-mm-dd (native date input value)
function toInputDate(ddmmyyyy: string): string {
  const m = ddmmyyyy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function fromInputDate(value: string): string {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function SheetEditor({
  sheet,
  startOpen,
  rollExample,
  onChange,
  onRemove,
}: {
  sheet: TopSheet;
  startOpen: boolean;
  rollExample: string;
  onChange: (patch: Partial<TopSheet>) => void;
  onRemove: () => void;
}) {
  const [rollText, setRollText] = useState<string | null>(null);
  const countMismatch = sheet.expectedCount !== null && sheet.expectedCount !== sheet.rolls.length;
  const day = dayOfDate(sheet.date);
  const toCheck = [
    !sheet.subjectCode && !sheet.paper && 'no subject code',
    !sheet.date && 'no date',
    !sheet.session && 'no session',
    sheet.rolls.length === 0 && 'no roll numbers',
    countMismatch && `sheet says ${sheet.expectedCount}`,
  ].filter(Boolean);

  const commitRolls = (text: string) => {
    const rolls = parsePastedRolls(text, rollExample);
    // If the pasted text has no recognisable pattern, fall back to whitespace tokens
    const tokens = rolls.length > 0 ? rolls : text.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
    onChange({ rolls: [...new Set(tokens)] });
    setRollText(null);
  };

  return (
    <FoldRow className="sheet-row" startOpen={startOpen} summary={<>
        <strong>{sheet.subjectCode || 'Untitled sheet'}</strong>
        <span>{sheet.paper}</span>
        <span className="badge green">{sheet.rolls.length} students</span>
        {toCheck.length > 0 && <span className="badge amber">Check: {toCheck.join(', ')}</span>}
        <span className="source">
          {sheet.sourceFile}
          {sheet.sourcePage ? `, p. ${sheet.sourcePage}` : ''}
        </span>
      </>}>
      <div className="grid-2">
        <div>
          <div className="grid-2">
            <div className="field">
              <label>Subject / group code</label>
              <input type="text" value={sheet.subjectCode} onChange={(e) => onChange({ subjectCode: e.target.value.toUpperCase() })} />
            </div>
            <div className="field">
              <label>Paper</label>
              <input type="text" value={sheet.paper} onChange={(e) => onChange({ paper: e.target.value })} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Date {day ? `(${day})` : ''}</label>
              <input
                type="date"
                value={toInputDate(sheet.date)}
                onChange={(e) => onChange({ date: fromInputDate(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Session</label>
              <select value={sheet.session} onChange={(e) => onChange({ session: e.target.value })}>
                {!sheet.session && <option value="">Choose…</option>}
                <option value="MORNING">MORNING</option>
                <option value="AFTERNOON">AFTERNOON</option>
                <option value="EVENING">EVENING</option>
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Course</label>
              <input type="text" value={sheet.course} onChange={(e) => onChange({ course: e.target.value })} />
            </div>
            <div className="field">
              <label>Expected count</label>
              <input
                type="number"
                value={sheet.expectedCount ?? ''}
                placeholder="—"
                onChange={(e) => onChange({ expectedCount: e.target.value === '' ? null : parseInt(e.target.value, 10) || 0 })}
              />
            </div>
          </div>
        </div>
        <div className="field">
          <label>Roll numbers ({sheet.rolls.length}) — edit freely, separated by spaces or new lines</label>
          <textarea
            rows={8}
            value={rollText ?? sheet.rolls.join('\n')}
            onChange={(e) => setRollText(e.target.value)}
            onBlur={(e) => commitRolls(e.target.value)}
          />
        </div>
      </div>
      <button className="btn small danger" onClick={onRemove}>
        Remove this sheet
      </button>
    </FoldRow>
  );
}
