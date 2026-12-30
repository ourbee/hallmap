/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AppState } from '../types';
import { emptyState } from '../types';

const STORAGE_KEY = 'hallmap-v1';
// Data saved under the app's previous name (Seating Studio) is still loaded.
const LEGACY_STORAGE_KEY = 'seating-studio-v1';

interface Store {
  state: AppState;
  // Pass a function when the change follows something slow (reading a PDF),
  // so it builds on what is there by then and not on what was there before.
  update: (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;
  replace: (state: AppState) => void;
  saveFailed: boolean;
  reset: () => void;
}

const StoreContext = createContext<Store | null>(null);

function withDefaults(parsed: Partial<AppState>): AppState {
  const empty = emptyState();
  return {
    ...empty,
    ...parsed,
    exportPrefs: { ...empty.exportPrefs, ...parsed.exportPrefs },
    importPrefs: { ...empty.importPrefs, ...parsed.importPrefs },
  };
}

export const backupJson = (state: AppState) =>
  JSON.stringify({ app: 'hallmap', exportedAt: new Date().toISOString(), state }, null, 2);

// Null when the file is not a HallMap backup.
export function readBackup(text: string): AppState | null {
  try {
    const file = JSON.parse(text) as { app?: string; state?: Partial<AppState> };
    const s = file.state;
    if (file.app !== 'hallmap' || !s) return null;
    const lists = [s.rooms, s.topSheets, s.allotment, s.arrangements];
    return lists.every(Array.isArray) && s.centre && s.exam ? withDefaults(s) : null;
  } catch {
    return null;
  }
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return emptyState();
    return withDefaults(JSON.parse(raw) as Partial<AppState>);
  } catch {
    return emptyState();
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(load);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        setSaveFailed(false);
      } catch {
        setSaveFailed(true); // storage full or unavailable; keep working in memory
      }
    }, 300);
    return () => clearTimeout(t);
  }, [state]);

  const store = useMemo<Store>(
    () => ({
      state,
      update: (patch) => setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
      replace: setState,
      reset: () => setState(emptyState()),
      saveFailed,
    }),
    [state, saveFailed],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
