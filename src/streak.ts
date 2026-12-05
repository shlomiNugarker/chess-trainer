// A streak of days in a row, with a freeze: one missed day a week does not break it. Pure (no storage), for
// scripts/check-sync.ts.

/** One day without the goal, once a week, does not break the streak (a freeze, given by itself). */
export const FREEZE_EVERY = 7;

/**
 * Days in a row `met` says yes to, up to `now` (today counts once met; until then the streak is still alive from
 * yesterday). A missed day is passed over when the day before it was met and no other day was passed over in the
 * FREEZE_EVERY days after it: it does not count, and the streak goes on.
 */
export function streakOf(met: (d: Date) => boolean, now: Date): number {
  const d = new Date(now);
  let back = 0; // days back from today
  if (!met(d)) {
    d.setDate(d.getDate() - 1);
    back++;
  }
  let n = 0;
  let frozen = -Infinity; // the last day passed over (days back)
  for (;;) {
    if (met(d)) n++;
    else {
      const before = new Date(d);
      before.setDate(before.getDate() - 1);
      if (!(back - frozen >= FREEZE_EVERY && met(before))) break;
      frozen = back;
    }
    d.setDate(d.getDate() - 1);
    back++;
  }
  return n;
}
