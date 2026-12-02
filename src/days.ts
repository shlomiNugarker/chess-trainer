// Spaced repetition counts calendar days, not hours: what is due on a day is ready from that morning, not only from
// the hour of the day it was last practiced at (practiced yesterday at 15:00, it is due today when the user opens the
// app at 8:00).

/** The next midnight after `now`, local time (a day may be 23 or 25 hours long). */
export const nextMidnight = (now: number) => new Date(now).setHours(24, 0, 0, 0);

/** Is something due at `due` ready to practice today? */
export const dueToday = (due: number, now = Date.now()) => due < nextMidnight(now);
