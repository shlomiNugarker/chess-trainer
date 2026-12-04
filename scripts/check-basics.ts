// Checks the Basics lessons: node --experimental-strip-types scripts/check-basics.ts
// Every position loads; every star is on an empty square; every star exercise can be solved, and its budget is the
// fewest moves possible (a budget that is too easy or impossible would make the stars meaningless); every answer and
// refutation is a legal move, and a refutation's reply is legal after it; the picks and their explanations agree with
// the position (protected / attacks); the mini-games' opponents answer the start; ids are unique.
// The tracks: each lesson's order follows on in its track, a lesson "soon" has no exercises and the others do.
// The ids of the exercises are kept in scripts/basics-ids.json: the progress is saved by them, so one that disappears
// (renamed, removed) fails the check; `--write` updates the list on purpose.

import { LESSONS, type Exercise } from '../src/basics/lessons.ts';
import { factsOf } from '../src/basics/facts.ts';
import { battleReply, game, isProtected, legalMove, pawnsReply, play, solveStars, withTurn } from '../src/basics/rules.ts';
import type { Square } from 'chess.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const problems: string[] = [];
const ids = new Set<string>();
const fail = (ex: Exercise, what: string) => problems.push(`${ex.id}: ${what}`);
const move = (fen: string, uci: string) => legalMove(fen, uci.slice(0, 2), uci.slice(2, 4));

for (const lesson of LESSONS)
  for (const ex of lesson.exercises) {
    if (ids.has(ex.id)) fail(ex, 'the id is used twice');
    ids.add(ex.id);
    let g;
    try {
      g = game(ex.fen);
    } catch {
      fail(ex, 'the position does not load');
      continue;
    }
    if (ex.fen.split(' ')[1] !== 'w') fail(ex, 'White must be to move');

    if (ex.kind === 'stars') {
      for (const s of ex.stars ?? []) if (g.get(s as Square)) fail(ex, `a star on ${s} stands on a piece`);
      const best = solveStars(ex.fen, ex.stars ?? [], ex.captureAll);
      if (!best) fail(ex, 'cannot be solved');
      else if (best.moves !== ex.budget) fail(ex, `the budget is ${ex.budget}, the fewest moves are ${best.moves}`);
      if (ex.arrow && !move(ex.fen, ex.arrow.join(''))) fail(ex, 'the arrow is not a legal move');
    }

    if (ex.kind === 'find' || ex.kind === 'avoid') {
      for (const a of ex.answers ?? []) if (!move(ex.fen, a)) fail(ex, `the answer ${a} is not legal`);
      if (ex.kind === 'find' && !ex.answers?.length) fail(ex, 'no answer');
      for (const [m, r] of Object.entries(ex.refutes ?? {})) {
        if (m !== '*' && !move(ex.fen, m)) fail(ex, `the refuted move ${m} is not legal`);
        if (m === '*' && r.reply) {
          // the reply must answer every other move (the piece moved may not stand in its way)
          for (const x of game(ex.fen).moves({ verbose: true })) {
            const uci = x.from + x.to;
            if (ex.answers?.includes(uci) || (ex.only && x.piece !== ex.only)) continue;
            const after = play(ex.fen, x.from, x.to)!.fen;
            if (!move(after, r.reply)) fail(ex, `the reply ${r.reply} is not legal after ${uci}`);
          }
        } else if (r.reply) {
          const after = play(ex.fen, m.slice(0, 2), m.slice(2, 4));
          if (!after || !move(after.fen, r.reply)) fail(ex, `the reply ${r.reply} to ${m} is not legal`);
        }
      }
      // a refutation written by hand agrees with the facts found by code: the piece it says is lost is the one taken
      for (const [m, r] of Object.entries(ex.refutes ?? {})) {
        if (m === '*' || !r.reply) continue;
        const facts = factsOf(ex.fen, m.slice(0, 2), m.slice(2, 4));
        const lost = r.reply.slice(2, 4);
        if (!facts.some((f) => ('square' in f && f.square === lost) || (f.kind === 'badTrade' && f.on === lost))) fail(ex, `${m}: the facts do not say the piece on ${lost} is lost (${JSON.stringify(facts)})`);
      }
      if (ex.kind === 'avoid') {
        // a refuted move really loses the piece; a move not refuted really is safe
        for (const x of game(ex.fen).moves({ verbose: true })) {
          const uci = x.from + x.to;
          const after = withTurn(play(ex.fen, x.from, x.to)!.fen, 'w');
          const attacked = game(after).isAttacked(x.to as Square, 'b');
          if (attacked !== !!ex.refutes?.[uci]) fail(ex, `${uci} is ${attacked ? 'attacked but not refuted' : 'safe but refuted'}`);
        }
      }
    }

    if (ex.kind === 'pick') {
      const black = game(ex.fen).board().flat().filter((p) => p && p.color === 'b').map((p) => p!.square as string);
      for (const s of ex.picks ?? []) if (!black.includes(s)) fail(ex, `the pick ${s} is not a black piece`);
      for (const s of Object.keys(ex.pickWhy ?? {})) if (!black.includes(s) || ex.picks?.includes(s)) fail(ex, `the explanation for ${s} is not of a wrong pick`);
      // the arrow of a wrong pick comes from a piece that really guards it
      for (const [s, guard] of Object.entries(ex.pickGuard ?? {})) {
        const g2 = game(ex.fen);
        g2.remove(s as Square);
        g2.put({ type: 'q', color: 'w' }, s as Square); // a white piece there: does the guard attack it?
        if (!black.includes(guard) || !legalMove(withTurn(g2.fen(), 'b'), guard, s)) fail(ex, `${guard} does not guard ${s}`);
      }
      if (ex.id === 'a8.5')
        for (const s of black) if (isProtected(ex.fen, s) === ex.picks!.includes(s)) fail(ex, `${s}: protected or not, the picks say otherwise`);
      if (ex.id === 'a8.6') {
        const queen = 'd4';
        for (const s of black) {
          const hits = !!move(withTurn(ex.fen, 'b'), s + queen);
          if (hits !== ex.picks!.includes(s)) fail(ex, `${s}: attacks the queen or not, the picks say otherwise`);
        }
      }
    }

    if (ex.kind === 'game') {
      const reply = ex.opponent === 'pawns' ? pawnsReply(ex.fen) : battleReply(ex.fen);
      if (!reply) fail(ex, 'the opponent has no move');
    }
  }

// the tracks
for (const track of ['a', 'b']) {
  const orders = LESSONS.filter((l) => l.track === track).map((l) => l.order);
  orders.forEach((o, i) => o !== i + 1 && problems.push(`track ${track}: lesson ${i + 1} has order ${o}`));
}
const lessonIds = new Set<string>();
for (const l of LESSONS) {
  if (lessonIds.has(l.id)) problems.push(`${l.id}: the lesson id is used twice`);
  lessonIds.add(l.id);
  if (l.id[0] !== l.track) problems.push(`${l.id}: not in track ${l.track}`);
  if (l.soon ? l.exercises.length : !l.exercises.length) problems.push(`${l.id}: ${l.soon ? 'soon, but has exercises' : 'has no exercises'}`);
  if (!l.soon && !l.learned) problems.push(`${l.id}: no "learned" sentence`);
  for (const ex of l.exercises) if (!ex.id.startsWith(`${l.id}.`)) problems.push(`${ex.id}: not an exercise of ${l.id}`);
}

// the ids the progress is saved by
const ID_FILE = 'scripts/basics-ids.json';
const all = LESSONS.flatMap((l) => l.exercises.map((e) => e.id));
if (process.argv.includes('--write')) writeFileSync(ID_FILE, `${JSON.stringify(all, null, 1)}\n`);
const kept: string[] = existsSync(ID_FILE) ? JSON.parse(readFileSync(ID_FILE, 'utf8')) : [];
for (const id of kept) if (!all.includes(id)) problems.push(`${id}: gone (the progress saved by it is lost) - if on purpose, run with --write`);
for (const id of all) if (!kept.includes(id)) problems.push(`${id}: new - add it to ${ID_FILE} with --write`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`basics: ${ids.size} exercises in ${LESSONS.filter((l) => !l.soon).length} lessons (${LESSONS.length} on the map) ok`);
