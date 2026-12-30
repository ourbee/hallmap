/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { version } from '../package.json';
import { useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import { StoreProvider, backupJson, readBackup, useStore } from './state/store';
import { SetupStep } from './components/steps/SetupStep';
import { RoomsStep } from './components/steps/RoomsStep';
import { ImportStep } from './components/steps/ImportStep';
import { ArrangeStep } from './components/steps/ArrangeStep';
import { ExportStep } from './components/steps/ExportStep';

const STEPS = [
  { key: 'setup', label: 'Setup', sub: 'Centre & exam' },
  { key: 'rooms', label: 'Rooms', sub: 'Capacities & benches' },
  { key: 'import', label: 'Import', sub: 'Top sheets & allotment' },
  { key: 'arrange', label: 'Arrange', sub: 'Allocate to rooms' },
  { key: 'export', label: 'Export', sub: 'Word & PDF sheets' },
] as const;

type StepKey = (typeof STEPS)[number]['key'];

function DataMenu({ onReset }: { onReset: () => void }) {
  const { state, replace } = useStore();
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute('open');

  const restore = async (file: File) => {
    const backup = readBackup(await file.text());
    if (!backup) {
      window.alert(`${file.name} is not a HallMap backup.`);
      return;
    }
    const summary = `${backup.rooms.length} rooms, ${backup.topSheets.length} top sheets and ${backup.arrangements.length} arrangements`;
    if (window.confirm(`Replace everything here with this backup (${summary})?`)) replace(backup);
  };

  return (
    <details className="menu" ref={menu}>
      <summary className="btn small">Data ▾</summary>
      <div className="menu-items">
        <button
          onClick={() => {
            saveAs(
              new Blob([backupJson(state)], { type: 'application/json' }),
              `hallmap-backup-${new Date().toLocaleDateString('en-CA')}.json`,
            );
            close();
          }}
        >
          Save a backup
        </button>
        <label>
          Restore a backup
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              close();
              if (file) void restore(file);
            }}
          />
        </label>
        <button
          className="danger"
          onClick={() => {
            close();
            onReset();
          }}
        >
          Reset all data
        </button>
      </div>
    </details>
  );
}

function Shell() {
  const { state, reset, saveFailed } = useStore();

  const done: Record<StepKey, boolean> = {
    setup: Boolean(state.centre.name && state.exam.name),
    rooms: state.rooms.filter((r) => r.active).length > 0,
    import: state.topSheets.length > 0,
    arrange: state.arrangements.length > 0,
    export: false,
  };
  // Open at the first thing left to do.
  const [step, setStep] = useState<StepKey>(() => STEPS.find((s) => !done[s.key])!.key);
  const at = STEPS.findIndex((s) => s.key === step);
  const go = (key: StepKey) => {
    setStep(key);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <header className="app-header">
        <span className="logo">HallMap</span>
        <span className="tagline">Exam seating arrangements, from top sheets to printable room sheets</span>
        <span className="spacer" />
        <DataMenu
          onReset={() => {
            if (window.confirm('Clear all data (centre, rooms, imported sheets, arrangements)? This cannot be undone.')) {
              reset();
              go('setup');
            }
          }}
        />
      </header>

      {saveFailed && (
        <div className="alert error">
          This browser could not save your work. Use Data → Save a backup before closing the page.
        </div>
      )}

      <nav className="stepper" aria-label="Steps">
        {STEPS.map((s, i) => (
          <button
            key={s.key}
            className={`step-btn ${step === s.key ? 'current' : ''} ${done[s.key] ? 'done' : ''}`}
            aria-current={step === s.key ? 'step' : undefined}
            onClick={() => go(s.key)}
          >
            <span className="num">{done[s.key] && step !== s.key ? '✓' : i + 1}</span>
            <span className="lbl">
              {s.label}
              <span className="sub">{s.sub}</span>
            </span>
          </button>
        ))}
      </nav>

      {step === 'setup' && <SetupStep />}
      {step === 'rooms' && <RoomsStep />}
      {step === 'import' && <ImportStep />}
      {step === 'arrange' && <ArrangeStep />}
      {step === 'export' && <ExportStep />}

      <div className="step-links">
        {at > 0 && (
          <button className="btn" onClick={() => go(STEPS[at - 1].key)}>
            ← {STEPS[at - 1].label}
          </button>
        )}
        {at < STEPS.length - 1 && (
          <button className={`btn next ${done[step] ? 'primary' : ''}`} onClick={() => go(STEPS[at + 1].key)}>
            Next: {STEPS[at + 1].label} →
          </button>
        )}
      </div>

      <p className="footer-note">
        <a className="suite-link" href="https://ourbee.github.io/college-suite/">
          ← Return to College Suite
        </a>
        <br />
        Everything runs locally in your browser — no data is uploaded anywhere. Work is saved automatically on this
        device.
        <br />
        Created by{' '}
        <a href="https://github.com/ourbee" target="_blank" rel="noopener noreferrer">
          Ritwik Balo
        </a>
        <br />
        <span className="footer-copyright">© 2026 Ritwik Balo. All rights reserved. Version {version}</span>
      </p>
    </>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
