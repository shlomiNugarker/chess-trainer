import { useEffect, useRef, useState } from 'react';
import { PREFIX } from './syncMerge.ts';

// Small settings that should survive a reload (level, threshold, username...).

/**
 * Is a saved value of the kind its default is (a list, an object, a number…)? A value of another kind (null, or a
 * number where a list belongs: an old version, a merge between devices, a bug) is read as the default, so a screen
 * never breaks on it, and nothing is lost that was not lost already. A default of null takes anything.
 */
export function sameKind(v: unknown, fallback: unknown): boolean {
  if (fallback === null || fallback === undefined) return true;
  if (Array.isArray(fallback)) return Array.isArray(v);
  if (typeof fallback === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v);
  return typeof v === typeof fallback;
}

/** A JSON value from localStorage under its full key, or the default when it is missing, broken or of another kind. */
export function readJson<T>(fullKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(fullKey);
    if (raw === null) return fallback;
    const v: unknown = JSON.parse(raw);
    return sameKind(v, fallback) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

/** The entries of an object whose values pass `ok` (a saved store with one bad entry keeps the others). */
export function entriesOk<T>(o: Record<string, unknown>, ok: (v: unknown) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => ok(v))) as Record<string, T>;
}
export const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

export function readStored<T>(key: string, fallback: T): T {
  return readJson(PREFIX + key, fallback);
}

export function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable — ignore */
  }
}

// Where the user is inside a screen (the move in a line, the puzzle, the game under review): kept for a reload of
// this browser tab only, in sessionStorage, so a new visit starts at the beginning. Never synced.

export function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const v: unknown = JSON.parse(raw);
    return sameKind(v, fallback) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeSession(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable — ignore */
  }
}

/**
 * State that is saved when it changes. The first render saves nothing: a default nobody chose must not look like
 * a new change, or a new device would overwrite the settings in the cloud when it signs in (see cloud.ts).
 * For simple values (string, number, boolean).
 */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => readStored(key, initial));
  const saved = useRef(value);
  useEffect(() => {
    if (Object.is(saved.current, value)) return;
    saved.current = value;
    writeStored(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}
