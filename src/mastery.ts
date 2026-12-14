// How well each repertoire line is known, from "test me" runs on the Learn page.
// A line counts as mastered when the latest run had no mistakes. A mastered line comes back to be refreshed after
// a few days, and then less and less often, as long as each refresh is clean (spaced repetition, like My mistakes).

import type { Repertoire } from './repertoire';
import { dueToday, nextMidnight } from './days.ts';
import { entriesOk, isObject, readJson } from './storage.ts';

/**
 * last = mistakes in the latest run; streak = days with a clean run, in a row (missing in records from before it
 * existed: then 1 if the latest run was clean).
 */
export type LineRecord = { tries: number; clean: number; last: number; at: number; streak?: number };

/** Days until a mastered line is tested again, by its streak: 1 → 3 days, 2 → 7, … */
export const REFRESH_DAYS = [3, 7, 14, 30, 60];
const DAY = 24 * 60 * 60 * 1000;

const KEY = 'chess-trainer:mastery';

type Store = Record<string, Record<string, LineRecord>>; // repertoireId -> line id -> record

const recordOk = (r: unknown): boolean => isObject(r) && ['tries', 'clean', 'last', 'at'].every((k) => typeof r[k] === 'number');

/** What is stored, a line's record only when it is one: a damaged one (null, from a sync or a restore) broke Learn. */
function read(): Store {
  const s = entriesOk<Record<string, unknown>>(readJson<Record<string, unknown>>(KEY, {}), isObject);
  return Object.fromEntries(Object.entries(s).map(([rep, lines]) => [rep, entriesOk<LineRecord>(lines, recordOk)]));
}

export function loadMastery(repertoireId: string): Record<string, LineRecord> {
  return read()[repertoireId] ?? {};
}

export function hasAnyMastery(): boolean {
  return Object.values(read()).some((lines) => Object.keys(lines).length > 0);
}

/**
 * The record after one more run. Clean runs on the same day count once for the streak: passing a line five times in an
 * evening does not show that it will be remembered for 60 days.
 */
export function afterRun(r: LineRecord | undefined, mistakes: number, now = Date.now()): LineRecord {
  const { tries, clean, at } = r ?? { tries: 0, clean: 0, at: 0 };
  const streak = streakOf(r);
  const again = streak > 0 && nextMidnight(at) === nextMidnight(now); // already passed today
  return { tries: tries + 1, clean: clean + (mistakes ? 0 : 1), last: mistakes, at: now, streak: mistakes ? 0 : again ? streak : streak + 1 };
}

export function recordRun(repertoireId: string, lineId: string, mistakes: number) {
  const s = read();
  const lines = (s[repertoireId] ??= {});
  lines[lineId] = afterRun(lines[lineId], mistakes);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable — ignore */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MASTERY_CHANGED));
}

/** Fired on window when a test of a line is recorded, so the count of lines to refresh (the Learn tab) follows. */
export const MASTERY_CHANGED = 'chess-trainer:mastery-changed';

/** Has the user passed a test of any line without a mistake? */
export const hasMastered = () => Object.values(read()).some((lines) => Object.values(lines).some((r) => r.clean > 0));

export const isMastered = (r?: LineRecord) => !!r && r.last === 0;

const streakOf = (r?: LineRecord) => (!r || r.tries === 0 ? 0 : (r.streak ?? (r.last === 0 && r.clean > 0 ? 1 : 0)));

/** Days until a mastered line is tested again: longer with every day of a clean run in a row. */
export const refreshDays = (r?: LineRecord) => REFRESH_DAYS[Math.min(Math.max(streakOf(r), 1), REFRESH_DAYS.length) - 1];

/** A mastered line whose time to be tested again has come. */
export function needsRefresh(r: LineRecord | undefined, now = Date.now()): boolean {
  if (!isMastered(r) || !r!.clean) return false;
  const days = refreshDays(r);
  return dueToday(r!.at + days * DAY, now); // on that day, from the morning
}

/** The lines to refresh in these repertoires: the given one first, then the others; in each, the oldest test first. */
export function linesToRefresh(reps: Repertoire[], first?: string, now = Date.now()): { repId: string; lineIdx: number }[] {
  const s = read();
  const order = [...reps].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  return order.flatMap((rep) =>
    rep.lines
      .map((l, lineIdx) => ({ repId: rep.id, lineIdx, r: s[rep.id]?.[l.id] }))
      .filter((x) => needsRefresh(x.r, now))
      .sort((a, b) => a.r!.at - b.r!.at)
      .map(({ repId, lineIdx }) => ({ repId, lineIdx })),
  );
}
