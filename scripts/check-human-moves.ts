// The opponent in training (src/humanMovesCore.ts): the book's replies by how often players play them, none under the
// floor, a common move outside the book only with "like real players", and as before when nothing is known.
// With the data file there (public/human-moves-v1.json), every opponent position of the book has its numbers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FLOOR, HUMAN_MOVES_FILE, OUTSIDE_WEIGHT, WIDE_MIN, bandOf, pickReply, type HumanMoves } from '../src/humanMovesCore.ts';
import { REPERTOIRES, buildBook } from '../src/repertoire.ts';

/** How often each move comes in n picks (a fixed sequence of numbers in [0, 1), so the check never flakes). */
function shares(stats: [string, number][] | undefined, book: string[], wide: boolean, n = 10_000) {
  const seen: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const r = pickReply(stats, book, wide, (i + 0.5) / n);
    seen[r.san] = (seen[r.san] ?? 0) + 1 / n;
  }
  return seen;
}
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

// by how often they are played
let s = shares([['e5', 600], ['c5', 300], ['e6', 100]], ['e5', 'c5', 'e6'], false);
assert.ok(near(s.e5, 0.6) && near(s.c5, 0.3) && near(s.e6, 0.1), JSON.stringify(s));

// a book reply hardly played still comes now and then (the floor), one with no numbers too
s = shares([['e5', 990], ['c5', 1]], ['e5', 'c5', 'c6'], false);
const floor = (FLOOR * 991) / 3;
assert.ok(s.c5 > 0.02 && s.c6 > 0.02 && near(s.c6, floor / (990 + 2 * floor), 0.005), JSON.stringify(s));

// a common move outside the book: never without "like real players"; with it, by a part of its share
s = shares([['e5', 500], ['d5', 300], ['c5', 200]], ['e5', 'c5'], false);
assert.equal(s.d5, undefined);
s = shares([['e5', 500], ['d5', 300], ['c5', 200]], ['e5', 'c5'], true);
assert.ok(near(s.d5, (300 * OUTSIDE_WEIGHT) / (700 + 300 * OUTSIDE_WEIGHT)), JSON.stringify(s)); // a part of its share: now and then
// … only from WIDE_MIN
s = shares([['e5', 800], ['h6', WIDE_MIN - 1], ['c5', 51]], ['e5', 'c5'], true);
assert.equal(s.h6, undefined);
assert.equal(pickReply([['e5', 500], ['d5', 300]], ['e5'], true, 0.9).outside, true);
assert.equal(pickReply([['e5', 500], ['d5', 300]], ['e5'], true, 0.1).outside, false);

// nothing known: every book reply alike, as before
s = shares(undefined, ['e5', 'c5'], true);
assert.ok(near(s.e5, 0.5) && near(s.c5, 0.5), JSON.stringify(s));
assert.equal(pickReply(undefined, ['e5'], false, 0.99).share, null);
assert.equal(pickReply([['e5', 412]], ['e5', 'c5'], false, 0.01).share, 0.412);

// bands
assert.equal(bandOf(undefined), 'low');
assert.equal(bandOf(1599), 'low');
assert.equal(bandOf(1600), 'high');

// the data file, once built: every opponent position of the book is in it (re-run scripts/build-human-moves.ts after
// changing the lines), and its numbers are well formed
if (existsSync('public/' + HUMAN_MOVES_FILE)) {
  const data = JSON.parse(readFileSync('public/' + HUMAN_MOVES_FILE, 'utf8')) as HumanMoves;
  const missing: string[] = [];
  for (const r of REPERTOIRES)
    for (const [k] of buildBook(r)) if (k.split(' ')[1] !== r.userColor && !(k in data)) missing.push(`${r.id}: ${k}`);
  assert.equal(missing.length, 0, `positions with no data (node --experimental-strip-types scripts/build-human-moves.ts): ${missing.slice(0, 3).join('; ')}…`);
  for (const [k, bands] of Object.entries(data))
    for (const list of Object.values(bands ?? {}))
      for (const [san, n] of list ?? []) assert.ok(typeof san === 'string' && Number.isInteger(n) && n > 0 && n <= 1000, `${k}: ${san} ${n}`);
  console.log(`check-human-moves: all good (${Object.keys(data).length} positions)`);
} else {
  console.log('check-human-moves: all good (no data file yet: the opponent picks among the book alike)');
}
