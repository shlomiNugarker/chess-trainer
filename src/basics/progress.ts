// The progress in Basics: the best stars of every exercise, by its id (stable: scripts/basics-ids.json). Kept in
// localStorage and synced like the rest of the progress (syncMerge.ts: the best of each exercise wins).

import { createStore } from '../createStore.ts';
import { entriesOk, isObject, readStored, writeStored } from '../storage.ts';
import { LESSONS, type Lesson } from './lessons.ts';

export type ExerciseRecord = { best: number; at: number; tries: number };
export type Progress = Record<string, ExerciseRecord>;

const KEY = 'basics';
const recordOk = (r: unknown) => isObject(r) && typeof r.best === 'number' && Number.isFinite(r.best);
/** The progress stored, an exercise's record only when it is one (stars a number: a sync or a restore can bring others). */
export const readProgress = (): Progress => entriesOk<ExerciseRecord>(readStored<Record<string, unknown>>(KEY, {}), recordOk);
const store = createStore<Progress>(readProgress());

/** The progress, re-rendering on every change. */
export const useProgress = store.use;

/**
 * An exercise solved with `stars`: the best stays (another try never takes stars away). `known`: not played, known from
 * the placement test (one star, no try: the map says "known" until it is played).
 */
export function recordExercise(id: string, stars: number, known = false) {
  const all = { ...readProgress() }; // read again: another tab may have written meanwhile
  const prev = all[id];
  all[id] = { best: Math.max(prev?.best ?? 0, stars), at: Date.now(), tries: (prev?.tries ?? 0) + (known ? 0 : 1) };
  writeStored(KEY, all);
  store.set(all);
}

/** How far a lesson is: its exercises solved, and its stars once all of them are (the average, rounded). */
export function lessonState(lesson: Lesson, p: Progress): { done: number; total: number; stars: number | null; known: boolean } {
  const total = lesson.exercises.length;
  const bests = lesson.exercises.map((e) => p[e.id]?.best ?? 0);
  const done = bests.filter((b) => b > 0).length;
  // known from the placement test, and not played since: every exercise there without a try
  const known = total > 0 && lesson.exercises.every((e) => p[e.id] && p[e.id].tries === 0);
  return { done, total, stars: total && done === total ? Math.round(bests.reduce((a, b) => a + b, 0) / total) : null, known };
}

/** The lessons that are built, track A first. */
export const OPEN_LESSONS = LESSONS.filter((l) => !l.soon).sort((a, b) => a.track.localeCompare(b.track) || a.order - b.order);

/** The lesson after this one that is built (none: the next ones are still to come). */
export const nextLesson = (lesson: Lesson): Lesson | undefined => OPEN_LESSONS[OPEN_LESSONS.indexOf(lesson) + 1];

/**
 * Where to go on: a lesson started and not finished, else the one the placement test said to start with (`start`, until it
 * is begun), else the first one not started (null: all done).
 */
export function continueWith(p: Progress, start: string | null = null): { lesson: Lesson; started: boolean } | null {
  const states = OPEN_LESSONS.map((lesson) => ({ lesson, ...lessonState(lesson, p) }));
  const half = states.find((s) => s.done > 0 && s.done < s.total);
  if (half) return { lesson: half.lesson, started: true };
  const placed = states.find((s) => s.lesson.id === start && s.done === 0);
  if (placed) return { lesson: placed.lesson, started: false };
  // a bonus lesson not started does not hold back the next ones (it is the next lesson after the one before it)
  const fresh = states.find((s) => s.done === 0 && !s.lesson.bonus) ?? states.find((s) => s.done === 0);
  return fresh ? { lesson: fresh.lesson, started: false } : null;
}
