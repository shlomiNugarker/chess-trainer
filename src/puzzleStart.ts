// The first puzzles' level, before any puzzle was played (pure: scripts/check-sync.ts checks it).

export const START_RATING = 1200;

/**
 * Someone learning from zero in Basics starts lower than one who came for the openings (START_RATING), by the
 * exercises solved there (their ids).
 */
export function basicsStart(done: string[]): number {
  if (!done.length) return START_RATING;
  if (done.some((id) => id.startsWith('b12.'))) return 1000; // track B to its end
  if (done.some((id) => id.startsWith('b') || id === 'a16.1')) return 800; // the first game played, or track B begun
  return 600; // track A on the way
}
