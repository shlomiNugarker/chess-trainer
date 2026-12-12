import { PREFIX, isSynced, mergeSides, type Side } from './syncMerge';

/**
 * A backup of the progress in a file, for who does not sign in (or wants a copy): the same keys that sync between
 * devices (syncMerge.ts), with their stamps. Restoring merges it into this device as a sync does: what is only here
 * stays, the lines, puzzles and mistakes of both are kept, and of a setting the later one wins.
 */
const STAMPS = PREFIX + 'sync-stamps';
const KIND = 'chess-trainer-backup';

function stampsHere(): Record<string, number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STAMPS) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function sideHere(): Side {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (isSynced(k)) data[k] = localStorage.getItem(k)!;
  }
  return { data, stamps: stampsHere() };
}

/** Downloads the backup file. */
export function saveBackup() {
  const side = sideHere();
  const file = JSON.stringify({ kind: KIND, version: 1, at: Date.now(), data: side.data, stamps: side.stamps });
  const day = new Date().toLocaleDateString('sv'); // YYYY-MM-DD, the device's day
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([file], { type: 'application/json' }));
  a.download = `chess-trainer-backup-${day}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** A backup read from a file: its side, or null when it is not one (another file, cut, from another app). */
export function readBackup(text: string): Side | null {
  try {
    const v = JSON.parse(text) as { kind?: unknown; data?: unknown; stamps?: unknown };
    if (v?.kind !== KIND || !v.data || typeof v.data !== 'object' || Array.isArray(v.data)) return null;
    const data: Record<string, string> = {};
    for (const [k, x] of Object.entries(v.data as Record<string, unknown>)) if (isSynced(k) && typeof x === 'string') data[k] = x;
    const stamps: Record<string, number> = {};
    if (v.stamps && typeof v.stamps === 'object')
      for (const [k, x] of Object.entries(v.stamps as Record<string, unknown>)) if (k in data && typeof x === 'number') stamps[k] = x;
    return Object.keys(data).length ? { data, stamps } : null;
  } catch {
    return null;
  }
}

/** Merges a backup into this device (the page is reloaded after, so every screen shows it). */
export function restoreBackup(backup: Side) {
  const merged = mergeSides(sideHere(), backup);
  const stamps = stampsHere();
  for (const [k, v] of Object.entries(merged.data)) {
    if (localStorage.getItem(k) !== v) localStorage.setItem(k, v);
    stamps[k] = merged.stamps[k];
  }
  localStorage.setItem(STAMPS, JSON.stringify(stamps));
}
