// The mixed practice of Basics (the "today" card): six puzzles of the motifs learned in track B, mixed. The ones
// solved with a mistake come back first, then new ones from each motif in turn (the puzzles the lessons do not use),
// then the ones solved longest ago. Seeing many, and mixed, is how a motif becomes something you spot.

import { trKey } from '../i18n.ts';
import { LESSONS, LESSON_PUZZLES, puzzleExercise, type Exercise, type Lesson } from './lessons.ts';
import { lessonState, type Progress } from './progress.ts';
import { PUZZLES } from './puzzles.ts';

export const MIX_SIZE = 6;
const WEEK = 7 * 24 * 3600 * 1000;

/** The practice for now, or null when no lesson of track B with puzzles is done yet. */
export function mixedReview(p: Progress, now = Date.now()): Lesson | null {
  const done = LESSONS.filter((l) => l.track === 'b' && lessonState(l, p).stars !== null);
  const lessonPuzzles = done.flatMap((l) => l.exercises.filter((e) => e.kind === 'line' && e.motif));
  const motifs = [...new Set(lessonPuzzles.map((e) => e.motif!))];
  if (!motifs.length) return null;
  const pool = motifs.map((m) => PUZZLES[m].slice(LESSON_PUZZLES[m] ?? 0).map((row) => puzzleExercise('mix', m, row)));
  const all = [...lessonPuzzles, ...pool.flat()];
  const seen = (e: Exercise) => p[e.id];
  const out: Exercise[] = [];
  const add = (e: Exercise) => out.length < MIX_SIZE && !out.includes(e) && out.push(e);
  // 1. solved with a mistake (up to half), the oldest first
  all.filter((e) => seen(e) && seen(e).best < 3).sort((a, b) => seen(a).at - seen(b).at).slice(0, MIX_SIZE / 2).forEach(add);
  // 2. new ones, a motif at a time
  for (let i = 0; out.length < MIX_SIZE && i < 60; i++) for (const list of pool) { const e = list.filter((x) => !seen(x))[i]; if (e) add(e); }
  // 3. solved, longest ago (not in the last week, unless nothing else is left)
  const old = all.filter((e) => seen(e)).sort((a, b) => seen(a).at - seen(b).at);
  old.filter((e) => now - seen(e).at > WEEK).forEach(add);
  old.forEach(add);
  // mixed: not one motif after the other
  const day = new Date(now).toDateString();
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);
  out.sort((a, b) => hash(a.id + day) - hash(b.id + day));
  return {
    id: 'mix',
    track: 'b',
    order: 0,
    title: trKey('Mixed practice'),
    intro: trKey('Six puzzles from what you learned, mixed.'),
    learned: trKey('Mixed practice done. Come back tomorrow for more.'),
    exercises: out,
  };
}
