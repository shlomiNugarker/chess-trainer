// Checks the merge rules used to sync progress between devices (src/syncMerge.ts).
// node --experimental-strip-types scripts/check-sync.ts
import assert from 'node:assert/strict';
import { applyMerged, asNewDevice, isSynced, mergeSides } from '../src/syncMerge.ts';
import { streakOf } from '../src/streak.ts';
import { basicsStart } from '../src/puzzleStart.ts';

const P = 'chess-trainer:';
const j = JSON.stringify;

// settings: the newer change wins; device-only keys are not synced
let m = mergeSides(
  { data: { [P + 'skill']: '3', [P + 'screen']: '"play"' }, stamps: { [P + 'skill']: 100 } },
  { data: { [P + 'skill']: '7' }, stamps: { [P + 'skill']: 200 } },
);
assert.equal(m.data[P + 'skill'], '7');
assert.equal(m.data[P + 'screen'], undefined);
assert.ok(!isSynced(P + 'sync-stamps') && isSynced(P + 'mistakes') && !isSynced('other-app:x'));

// one side only: kept
m = mergeSides({ data: { [P + 'lang']: '"en"' }, stamps: {} }, { data: {}, stamps: {} });
assert.equal(m.data[P + 'lang'], '"en"');

// mistakes: union, the most recently touched state of the same position wins
const a = [{ fen: 'A', repertoire: 'london', at: 10, due: 10, box: 0 }, { fen: 'B', repertoire: 'caro', at: 10, due: 50, box: 2, reviewed: 40 }];
const b = [{ fen: 'B', repertoire: 'caro', at: 10, due: 99, box: 3, reviewed: 90 }, { fen: 'C', repertoire: 'puzzle', at: 20, due: 20, box: 0 }];
m = mergeSides({ data: { [P + 'mistakes']: j(a) }, stamps: {} }, { data: { [P + 'mistakes']: j(b) }, stamps: {} });
const mm = JSON.parse(m.data[P + 'mistakes']);
assert.equal(mm.length, 3);
assert.equal(mm.find((x: { fen: string }) => x.fen === 'B').box, 3);

// a position removed on one device is removed on the other one too (the mark is newer), and comes back when it is restored
{
  const kept = [{ fen: 'D', repertoire: 'italian', at: 10, due: 10, box: 0 }];
  const gone = [{ fen: 'D', repertoire: 'italian', at: 10, due: 9e12, box: 0, reviewed: 50, deleted: true }];
  const side = (x: unknown) => ({ data: { [P + 'mistakes']: j(x) }, stamps: {} });
  for (const [x, y] of [[kept, gone], [gone, kept]]) assert.equal(JSON.parse(mergeSides(side(x), side(y)).data[P + 'mistakes'])[0].deleted, true);
  const back = [{ ...kept[0], reviewed: 60 }];
  assert.equal(JSON.parse(mergeSides(side(gone), side(back)).data[P + 'mistakes'])[0].deleted, undefined);
}

// one position found twice (the bot's moment, then the game's review): an updated app keeps one entry, under its first
// name; one not updated yet, on the same account, keeps two. Neither may lose or rename what the other has
{
  const kept = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
  const { saveMistake } = await import('../src/mistakes.ts');
  type M = { fen: string; repertoire: string; at: number; due: number; misses: number; box: number; reviewed?: number };
  const KEY = P + 'mistakes';
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const other = fen.replace('2 3', '0 3'); // the same position by another order of moves
  const moment = { fen, repertoire: 'basics', source: 'engine' as const, played: 'a3', correct: 'Bb5' };
  const review = { ...moment, fen: other, repertoire: 'chesscom' };
  const side = (x: unknown) => ({ data: { [KEY]: j(x) }, stamps: {} });
  const merge = (x: M[], y: M[]) => {
    const [one, two] = [mergeSides(side(x), side(y)), mergeSides(side(y), side(x))].map((s) => JSON.parse(s.data[KEY]) as M[]);
    const order = (l: M[]) => j([...l].sort((p, q) => p.repertoire.localeCompare(q.repertoire)));
    assert.equal(order(one), order(two), 'the same on both devices');
    return one;
  };
  const names = (l: M[]) => l.map((m) => `${m.repertoire}|${m.fen}`).sort();
  const now = Date.now();
  const before = [{ ...moment, at: now - 1000, due: 1, box: 2, misses: 1, reviewed: now - 500 }] as M[]; // on both devices
  // updated: the mistake found again is the same entry, and wins over the copy of before on the other device
  kept.set(KEY, j(before));
  saveMistake(review);
  const updated = JSON.parse(kept.get(KEY)!) as M[];
  const one = merge(updated, before);
  assert.deepEqual(names(one), [`basics|${fen}`]);
  assert.equal(one[0].misses, 2);
  // not updated: it added an entry of its own; both stay, on both devices
  const older = [...before, { ...review, at: now + 5, due: now, box: 0, misses: 1 }] as M[];
  const both = merge(updated, older);
  assert.deepEqual(names(both), [`basics|${fen}`, `chesscom|${other}`]);
  // then found again in the updated app: the review's own entry, no third one, and it wins there
  kept.set(KEY, j(both));
  saveMistake(review);
  const again = merge(JSON.parse(kept.get(KEY)!) as M[], both);
  assert.deepEqual(names(again), names(both));
  assert.equal(again.find((m) => m.repertoire === 'chesscom')!.misses, 2);
}

// a value that did not fit on this device keeps the time it had before the sync, or -1 at a device's first one: the
// cloud's value goes on winning over the old one here, with a time of its own or without
{
  const K = P + 'skill';
  const remote = { data: { [K]: '7' }, stamps: {} as Record<string, number> };
  for (const first of [true, false]) {
    const here = { data: { [K]: '3' }, stamps: first ? {} : { [K]: 50 } };
    const before = first ? asNewDevice(here) : here;
    const cloud = first ? remote : { ...remote, stamps: { [K]: 60 } };
    const kept = { [K]: '3' };
    const stamps: Record<string, number> = { ...here.stamps };
    const full = applyMerged(mergeSides(before, cloud), before, stamps, { get: (k) => kept[k as typeof K] ?? null, set: () => {} });
    assert.deepEqual(full, { changed: false, full: true });
    assert.equal(stamps[K], first ? -1 : 50);
    assert.equal(mergeSides({ data: kept, stamps }, cloud).data[K], '7', 'the next sync: still the cloud');
  }
  assert.ok(!isSynced(P + 'cloud-joined'));
}

// mastery: per line, the later run
m = mergeSides(
  { data: { [P + 'mastery']: j({ london: { L1: { tries: 2, clean: 1, last: 0, at: 5 }, L2: { tries: 1, clean: 0, last: 3, at: 9 } } }) }, stamps: {} },
  { data: { [P + 'mastery']: j({ london: { L2: { tries: 2, clean: 1, last: 0, at: 12 } }, caro: { C1: { tries: 1, clean: 1, last: 0, at: 1 } } }) }, stamps: {} },
);
const ms = JSON.parse(m.data[P + 'mastery']);
assert.equal(ms.london.L1.at, 5);
assert.equal(ms.london.L2.last, 0);
assert.ok(ms.caro.C1);

// basics: per exercise, the best stars of both (never fewer), the later time, the larger count of tries
m = mergeSides(
  { data: { [P + 'basics']: j({ 'a2.1': { best: 3, at: 5, tries: 1 }, 'a2.2': { best: 1, at: 9, tries: 4 } }) }, stamps: {} },
  { data: { [P + 'basics']: j({ 'a2.2': { best: 2, at: 7, tries: 2 }, 'a8.1': { best: 2, at: 1, tries: 1 } }) }, stamps: {} },
);
const bs = JSON.parse(m.data[P + 'basics']);
assert.deepEqual(bs['a2.1'], { best: 3, at: 5, tries: 1 }); // only on one side
assert.deepEqual(bs['a2.2'], { best: 2, at: 9, tries: 4 });
assert.ok(bs['a8.1']);
m = mergeSides({ data: { [P + 'basics']: j({ 'a2.1': { best: 3, at: 5, tries: 1 } }) }, stamps: {} }, { data: { [P + 'basics']: j({ 'a2.1': { best: 1, at: 50, tries: 2 } }) }, stamps: {} });
assert.equal(JSON.parse(m.data[P + 'basics'])['a2.1'].best, 3); // a later, worse try keeps the best
m = mergeSides({ data: { [P + 'basics']: '{bad' }, stamps: {} }, { data: { [P + 'basics']: j({ 'a2.1': { best: 2, at: 5, tries: 1 } }) }, stamps: {} });
assert.equal(JSON.parse(m.data[P + 'basics'])['a2.1'].best, 2); // a broken copy does not lose the other

// daily: the larger count per day
m = mergeSides({ data: { [P + 'daily']: j({ d1: 5, d2: 2 }) }, stamps: {} }, { data: { [P + 'daily']: j({ d2: 4, d3: 1 }) }, stamps: {} });
assert.deepEqual(JSON.parse(m.data[P + 'daily']), { d1: 5, d2: 4, d3: 1 });
// active-days (a day of Basics): the days of both devices
m = mergeSides({ data: { [P + 'active-days']: j(['2026-12-01', '2026-12-03']) }, stamps: {} }, { data: { [P + 'active-days']: j(['2026-12-02', '2026-12-03']) }, stamps: {} });
assert.deepEqual(JSON.parse(m.data[P + 'active-days']), ['2026-12-01', '2026-12-02', '2026-12-03']);

// puzzles: stats of the device that played more, seen = union
m = mergeSides(
  { data: { [P + 'puzzles']: j({ rating: 1300, played: 20, seen: ['a', 'b'] }) }, stamps: {} },
  { data: { [P + 'puzzles']: j({ rating: 1250, played: 8, seen: ['b', 'c'] }) }, stamps: {} },
);
const pz = JSON.parse(m.data[P + 'puzzles']);
assert.equal(pz.rating, 1300);
assert.deepEqual([...pz.seen].sort(), ['a', 'b', 'c']);
// the rush plays no rated puzzle: its best is kept from the device that played fewer, today's from the later day
m = mergeSides(
  { data: { [P + 'puzzles']: j({ played: 300, seen: [], rush: { best: 12, day: '2026-12-02', today: 12 } }) }, stamps: {} },
  { data: { [P + 'puzzles']: j({ played: 0, seen: [], rush: { best: 25, day: '2026-12-03', today: 9 } }) }, stamps: {} },
);
assert.deepEqual(JSON.parse(m.data[P + 'puzzles']).rush, { best: 25, day: '2026-12-03', today: 9 });
m = mergeSides(
  { data: { [P + 'puzzles']: j({ played: 300, seen: [], rush: { best: 12, day: '2026-12-03', today: 4 } }) }, stamps: {} },
  { data: { [P + 'puzzles']: j({ played: 0, seen: [] }) }, stamps: {} },
);
assert.deepEqual(JSON.parse(m.data[P + 'puzzles']).rush, { best: 12, day: '2026-12-03', today: 4 });

// learned: union, an existing lesson is never replaced
m = mergeSides(
  { data: { [P + 'learned']: j({ london: { p1: 'Nf3' } }) }, stamps: {} },
  { data: { [P + 'learned']: j({ london: { p1: 'e3', p2: 'c3' } }) }, stamps: {} },
);
assert.deepEqual(JSON.parse(m.data[P + 'learned']), { london: { p1: 'Nf3', p2: 'c3' } });

// learned: a reset stays, in both directions; what is learned after it is merged as usual; others are not touched
const lessons = { london: { p1: 'e3', p2: 'c3' }, caro: { q: 'c6' } };
const afterReset = { london: { '@reset': '50', p9: 'h3' }, caro: { q: 'c6' } };
for (const [x, y] of [[lessons, afterReset], [afterReset, lessons]]) {
  m = mergeSides({ data: { [P + 'learned']: j(x) }, stamps: {} }, { data: { [P + 'learned']: j(y) }, stamps: {} });
  assert.deepEqual(JSON.parse(m.data[P + 'learned']), afterReset);
}
m = mergeSides(
  { data: { [P + 'learned']: j({ london: { '@reset': '50', a: 'd4' } }) }, stamps: {} },
  { data: { [P + 'learned']: j({ london: { '@reset': '50', b: 'e4' } }) }, stamps: {} },
);
assert.deepEqual(JSON.parse(m.data[P + 'learned']), { london: { '@reset': '50', a: 'd4', b: 'e4' } });

// custom-lines: every branch from both devices, once
m = mergeSides(
  { data: { [P + 'custom-lines']: j({ london: [{ moves: 'a', dev: 'x', at: 1 }] }) }, stamps: {} },
  { data: { [P + 'custom-lines']: j({ london: [{ moves: 'a', dev: 'x', at: 2 }, { moves: 'b', dev: 'y', at: 3 }], caro: [{ moves: 'c', dev: 'z', at: 4 }] }) }, stamps: {} },
);
const cl = JSON.parse(m.data[P + 'custom-lines']);
assert.deepEqual(cl.london.map((c: { moves: string }) => c.moves), ['a', 'b']);
assert.equal(cl.caro.length, 1);

// custom-lines: a branch removed on one device stays removed; added again later, it is back
m = mergeSides(
  { data: { [P + 'custom-lines']: j({ london: [{ moves: 'a', dev: 'x', at: 1, removed: 5 }, { moves: 'b', dev: 'y', at: 9 }] }) }, stamps: {} },
  { data: { [P + 'custom-lines']: j({ london: [{ moves: 'a', dev: 'x', at: 1 }, { moves: 'b', dev: 'y', at: 2, removed: 4 }] }) }, stamps: {} },
);
const rm = JSON.parse(m.data[P + 'custom-lines']).london as { moves: string; removed?: number }[];
assert.equal(rm.find((c) => c.moves === 'a')!.removed, 5);
assert.equal(rm.find((c) => c.moves === 'b')!.removed, undefined);

// the first sync of a device: the cloud's settings win even over a newer stamp (or when the cloud has none);
// progress is still merged, and a setting only this device has is kept
m = mergeSides(
  asNewDevice({
    data: { [P + 'skill']: '3', [P + 'threshold']: '20', [P + 'sound']: 'false', [P + 'daily']: j({ d1: 4 }) },
    stamps: { [P + 'skill']: 999, [P + 'threshold']: 999, [P + 'sound']: 999 },
  }),
  { data: { [P + 'skill']: '11', [P + 'threshold']: '30', [P + 'daily']: j({ d1: 2, d2: 1 }) }, stamps: { [P + 'skill']: 5 } },
);
assert.equal(m.data[P + 'skill'], '11');
assert.equal(m.data[P + 'threshold'], '30');
assert.equal(m.data[P + 'sound'], 'false');
assert.deepEqual(JSON.parse(m.data[P + 'daily']), { d1: 4, d2: 1 });

// another account's data kept aside on the device, and whose data it is, never leave the device
assert.equal(isSynced(P + 'aside:some-uid'), false);
assert.equal(isSynced(P + 'cloud-owner'), false);
assert.equal(isSynced(P + 'mistakes'), true);

// the streak: days in a row, one missed day a week passed over (a pattern from today back: 1 met, 0 missed)
const streak = (pattern: string) => {
  const now = new Date(2026, 11, 20, 12);
  const met = (d: Date) => pattern[Math.round((now.getTime() - d.getTime()) / 86_400_000)] === '1';
  return streakOf(met, now);
};
assert.equal(streak('111'), 3);
assert.equal(streak('0111'), 3); // today not yet: alive from yesterday
assert.equal(streak('11011'), 4); // one missed day: passed over
assert.equal(streak('1100111'), 2); // two in a row: broken
assert.equal(streak('1101111110111'), 11); // one a week: both passed over (7 days apart)
assert.equal(streak('110111110111'), 7); // 6 days apart: the second breaks it
assert.equal(streak('11010111'), 3); // two in one week: the second breaks it
assert.equal(streak('00111'), 3); // today not yet, yesterday missed: passed over
assert.equal(streak('1101'), 3);
assert.equal(streak('110'), 2); // missed, and nothing before: not a freeze

// the first puzzles' level, by the progress in Basics (none: the openings' 1200)
assert.deepEqual([[], ['a1.1'], ['a1.1', 'a16.1'], ['b3.2'], ['b12.1']].map((d) => basicsStart(d)), [1200, 600, 800, 800, 1000]);
// "I'm just starting" on the first visit, and Practice before any exercise: a beginner's puzzles, not a player's
assert.deepEqual([[], ['a1.1'], ['b12.1']].map((d) => basicsStart(d, true)), [600, 600, 1000]);


// bad data on one side (null, a number, an entry of the wrong kind) never stops the sync: the other side's data stays
{
  const P = 'chess-trainer:';
  const good = { data: { [P + 'mistakes']: JSON.stringify([{ fen: 'x', repertoire: 'r', at: 1, due: 1 }]), [P + 'mastery']: JSON.stringify({ london: { a: { at: 1 } } }), [P + 'daily']: '{"2026-12-01":3}' }, stamps: {} };
  for (const junk of ['null', '42', '"x"', '[null]', '{"london":null}']) {
    const bad = { data: { [P + 'mistakes']: junk, [P + 'mastery']: junk, [P + 'daily']: junk }, stamps: {} };
    const m = mergeSides(good, bad);
    assert.ok(m.data[P + 'mistakes'].includes('"fen":"x"') || junk === '[null]', `mistakes with ${junk}: ${m.data[P + 'mistakes']}`);
    assert.ok(m.data[P + 'daily'].includes('2026-12-01'), `daily with ${junk}`);
  }
}

// custom-lines that this app did not write (a repertoire that is not a list, a branch that is null or without moves as
// text): merged without throwing, the good branch kept
{
  const bad = mergeSides(
    { data: { [P + 'custom-lines']: j({ london: [null, { moves: 'd4', dev: 'x', at: 1 }], caro: 'str' }) }, stamps: {} },
    { data: { [P + 'custom-lines']: j({ london: [null, 42, { dev: 'x' }, { moves: 7 }, { moves: 'e4', dev: 'y', at: 2 }], caro: [{ moves: 'e4 c6', dev: 'z', at: 3 }], kid: 'x' }) }, stamps: {} },
  );
  const got = JSON.parse(bad.data[P + 'custom-lines']);
  assert.deepEqual(got.london.map((c: { moves: string }) => c.moves), ['d4', 'e4'], 'custom-lines damaged: the good branches of both');
  assert.deepEqual(got.caro.map((c: { moves: string }) => c.moves), ['e4 c6'], 'custom-lines damaged: a list where there was none');
}

console.log('check-sync: all good');
