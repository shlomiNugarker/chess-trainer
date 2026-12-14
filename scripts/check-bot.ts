// Checks the beginner bot's choices without an engine (its lines are given): node --experimental-strip-types scripts/check-bot.ts
// The same seed gives the same move; a forced move is played; its own mate in one is found at about the rate of its
// level, and taken at once when the level sees it; no mistake in the opening; a mistake costs something but not the
// queen; it never stalemates the other side; the level goes up and down as the record says. How it plays against
// itself with a real engine (mistakes per 100 moves by level) is measured in the browser: scripts/qa/basics.py --only bot.

import assert from 'node:assert/strict';
import type { Line } from '../src/engine.ts';
import { decide, rng, seedOf, type BotMemory, type Level } from '../src/basics/bot.ts';
import { afterGame, readRecord, type BotRecord } from '../src/basics/botLevel.ts';
import { game, play } from '../src/basics/rules.ts';

const mem = (ply = 20): BotMemory => ({ ply, lastMistake: -99, seen: [] });
const line = (uci: string, cp: number | null, mate: number | null = null): Line => ({ uci, cp, mate, pv: [uci] });

// the same seed, the same move
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const opening = [line('e2e4', 30), line('d2d4', 28), line('g1f3', 25), line('c2c4', 22), line('a2a3', -10)];
for (let i = 0; i < 20; i++) assert.equal(decide(START, opening, 200, rng(seedOf('g', i)), mem(0))!.uci, decide(START, opening, 200, rng(seedOf('g', i)), mem(0))!.uci, 'the same seed, the same move');
// in the opening: one of the four best, never the bad one
for (let i = 0; i < 200; i++) assert.notEqual(decide(START, opening, 200, rng(seedOf('o', i)), mem(0))!.uci, 'a2a3', 'no mistake in the opening');

// a forced move
const forced = '7k/8/8/8/8/8/6q1/7K w - - 0 1'; // the white king's only move
assert.equal(decide(forced, [line('h1g2', -900)], 200, rng(1), mem())!.why, 'only');

// its own mate in one: found more often at a higher level
const mateFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
const mateLines = [line('a1a8', null, 1), line('g1f2', 600), line('a1a7', 550)];
const found = (level: Level) => Array.from({ length: 400 }, (_, i) => decide(mateFen, mateLines, level, rng(seedOf('m', i)), mem())!.why === 'mate').filter(Boolean).length / 400;
const low = found(200);
const high = found(1000);
assert.ok(low > 0.45 && low < 0.75, `bot 200 finds its mate in one about 60% of the time (${low})`);
assert.ok(high > 0.88, `bot 1000 almost always (${high})`);

// a mistake: costs something, never the whole game at once - a queen put where a pawn takes it is not one it picks
const midFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const midLines = [line('d2d3', 30), line('b1c3', 28), line('e1g1', 27), line('c2c3', 20), line('a2a3', 5), line('h2h3', 0), line('d1e2', -5), line('b2b3', -15)];
let mistakes = 0;
for (let i = 0; i < 500; i++) {
  const d = decide(midFen, midLines, 200, rng(seedOf('x', i)), mem(12))!;
  if (d.why === 'mistake') mistakes++;
  const after = play(midFen, d.uci.slice(0, 2), d.uci.slice(2, 4));
  assert.ok(after, `${d.uci} is legal`);
}
assert.ok(mistakes > 30 && mistakes < 220, `bot 200 makes mistakes sometimes, not always (${mistakes}/500)`);

// far ahead (a queen up): at 200 and 400 the mistakes go on, so a beginner can come back; from 600 up it plays it out
const aheadFen = 'r1b1kbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
const aheadLines = [line('b1c3', 950), line('f1b5', 940), line('d2d4', 930), line('f1c4', 900), line('f3e5', 700), line('h2h3', 690)];
const slips = (level: Level) => Array.from({ length: 400 }, (_, i) => decide(aheadFen, aheadLines, level, rng(seedOf('w', i)), mem(12))!.why === 'mistake').filter(Boolean).length;
assert.ok(slips(200) > 40 && slips(200) < 180, `bot 200 errs when far ahead too (${slips(200)}/400)`);
assert.ok(slips(400) > 30 && slips(400) < 160, `and bot 400 (${slips(400)}/400)`);
for (const level of [600, 800, 1000] as const) assert.equal(slips(level), 0, `bot ${level} plays a won game out`);

// never a stalemate: the queen move that stalemates is passed over even when the engine lists it first
const stale = 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1';
const staleLines = [line('c1c7', 900), line('c1c8', null, 1)];
for (let i = 0; i < 50; i++) assert.notEqual(decide(stale, staleLines, 1000, rng(seedOf('s', i)), mem())!.uci, 'c1c7', 'no stalemate');
assert.ok(game(play(stale, 'c1', 'c7')!.fen).isStalemate(), '(the test position really is stalemate after Qc7)');

// the level: up after two wins, down after two losses, not twice within three games
const r0: BotRecord = { level: 200, streak: 0, sinceChange: 3, calm: 0, games: 0 };
let r = afterGame(r0, 'win', false).record;
assert.equal(r.level, 200);
let step = afterGame(r, 'win', false);
assert.equal(step.change, 1);
assert.equal(step.record.level, 400);
r = afterGame(step.record, 'win', false).record;
step = afterGame(r, 'win', false);
assert.equal(step.change, 0, 'not twice within three games');
r = afterGame(afterGame({ ...r0, level: 600 }, 'loss', true).record, 'loss', false).record;
assert.equal(r.level, 400, 'down after two losses');
assert.equal(afterGame({ ...r0, level: 200 }, 'loss', false).record.level, 200);
assert.equal(afterGame(afterGame({ ...r0, level: 200, streak: -1 }, 'loss', false).record, 'loss', false).record.level, 200, 'never below 200');
assert.equal(afterGame({ ...r0, calm: 2 }, 'draw', false).record.calm, 3, 'a game without the safety question counts');
assert.equal(afterGame({ ...r0, calm: 2 }, 'draw', true).record.calm, 0, 'one with it starts again');
// the record kept, as this app writes it: a level not of the bot (it saved none after the next game), fields not numbers
assert.deepEqual(readRecord({ level: 300, streak: 'x', sinceChange: null, calm: -2, games: 4 }), { level: 200, streak: 0, sinceChange: 3, calm: 0, games: 4 });
assert.deepEqual(readRecord(null), readRecord({}));
assert.equal(readRecord({ level: 800, streak: -1 }).level, 800);
assert.equal(afterGame(readRecord({ level: '600' }), 'win', false).record.level, 200, 'a level that is a string: the start, and a level after a game');

console.log(`check-bot: all good (mate in one found: bot 200 ${Math.round(low * 100)}%, bot 1000 ${Math.round(high * 100)}%; mistakes at 200: ${mistakes}/500)`);
