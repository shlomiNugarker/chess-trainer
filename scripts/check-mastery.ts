// Checks when a mastered line comes back to be refreshed (src/mastery.ts).
// node --experimental-strip-types scripts/check-mastery.ts
import assert from 'node:assert/strict';
import { afterRun, needsRefresh, refreshDays, REFRESH_DAYS, type LineRecord } from '../src/mastery.ts';
import { dueToday, nextMidnight } from '../src/days.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = 1_000 * DAY;
const rec = (streak: number | undefined, daysAgo: number, last = 0, clean = 1) => ({ tries: 3, clean, last, at: now - daysAgo * DAY, streak });

assert.equal(needsRefresh(undefined, now), false); // never tested
assert.equal(needsRefresh(rec(0, 100, 2), now), false); // the latest run had mistakes: still to learn, not to refresh
assert.equal(needsRefresh(rec(1, 2), now), false);
assert.equal(needsRefresh(rec(1, 3), now), true); // 1 clean run: 3 days
assert.equal(needsRefresh(rec(2, 6), now), false);
assert.equal(needsRefresh(rec(2, 7), now), true); // 2 in a row: 7 days
assert.equal(needsRefresh(rec(9, 59), now), false); // many: at most 60 days
assert.equal(needsRefresh(rec(9, 60), now), true);
assert.equal(needsRefresh(rec(undefined, 3), now), true); // a record from before streaks: counts as 1
assert.equal(REFRESH_DAYS[0], 3);

// calendar days: due on a day means from that morning, not from the hour it was practiced at
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime(); // December 2026, local time
assert.equal(nextMidnight(at(2, 15)), at(3, 0));
assert.equal(dueToday(at(5, 15), at(5, 8)), true); // due at 15:00, the app opened at 8:00 that day
assert.equal(dueToday(at(5, 23, 59), at(5, 0)), true);
assert.equal(dueToday(at(6, 0), at(5, 23, 59)), false); // tomorrow is tomorrow
assert.equal(needsRefresh({ tries: 3, clean: 1, last: 0, at: at(2, 15), streak: 1 }, at(5, 8)), true); // 3 days: Dec 5, from the morning
assert.equal(needsRefresh({ tries: 3, clean: 1, last: 0, at: at(2, 15), streak: 1 }, at(4, 23)), false);

// the streak grows at most once a day; a mistake starts it again
const first = afterRun(undefined, 0, at(2, 9));
assert.deepEqual(first, { tries: 1, clean: 1, last: 0, at: at(2, 9), streak: 1 });
let r: LineRecord = first;
for (let h = 10; h < 14; h++) r = afterRun(r, 0, at(2, h));
assert.deepEqual(r, { tries: 5, clean: 5, last: 0, at: at(2, 13), streak: 1 }); // five clean runs in a day: still 3 days
assert.equal(refreshDays(r), 3);
assert.equal(afterRun(r, 0, at(3, 0)).streak, 2); // the next calendar day counts
assert.equal(refreshDays(afterRun(r, 0, at(5, 9))), 7);
const missed = afterRun(r, 2, at(2, 15));
assert.equal(missed.streak, 0);
assert.equal(afterRun(missed, 0, at(2, 16)).streak, 1); // a mistake, then clean, on the same day: from the start
assert.equal(afterRun({ tries: 2, clean: 1, last: 0, at: at(2, 9) }, 0, at(2, 10)).streak, 1); // from before streaks
assert.equal(afterRun({ tries: 2, clean: 1, last: 0, at: at(2, 9) }, 0, at(5, 10)).streak, 2);
console.log('check-mastery: all good');
