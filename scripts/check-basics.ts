// Checks the Basics lessons: node --experimental-strip-types scripts/check-basics.ts
// Every position loads; every star is on an empty square; every star exercise can be solved, and its budget is the
// fewest moves possible (a budget that is too easy or impossible would make the stars meaningless); every answer and
// refutation is a legal move, and a refutation's reply is legal after it; the picks and their explanations agree with
// the position (protected / attacks); the mini-games' opponents answer the start; ids are unique.
// The tracks: each lesson's order follows on in its track, a lesson "soon" has no exercises and the others do.
// The ids of the exercises are kept in scripts/basics-ids.json: the progress is saved by them, so one that disappears
// (renamed, removed) fails the check; `--write` updates the list on purpose.

import { LESSONS, PLACEMENT, PLACEMENT_LESSON, placementStart, type Exercise } from '../src/basics/lessons.ts';
import { factsOf } from '../src/basics/facts.ts';
import { battleReply, boardState, game, isProtected, kingReply, legalMove, meetsRule, pawnWarReply, pawnsReply, piecesOf, play, solveStars, withTurn } from '../src/basics/rules.ts';
import type { Square } from 'chess.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const problems: string[] = [];
const ids = new Set<string>();
const fail = (ex: Exercise, what: string) => problems.push(`${ex.id}: ${what}`);
const move = (fen: string, uci: string) => legalMove(fen, uci.slice(0, 2), uci.slice(2, 4));

// the lessons, and the placement test (its positions are checked the same way)
for (const lesson of [...LESSONS, PLACEMENT])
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
    if (ex.fen.split(' ')[1] !== 'w' && ex.kind !== 'choice') fail(ex, 'White must be to move');
    if (ex.fen.split(' ')[1] === 'b' && boardState(withTurn(ex.fen, 'w')) === 'check') fail(ex, 'the side not to move is in check');

    if (ex.kind === 'stars') {
      for (const s of ex.stars ?? []) if (g.get(s as Square)) fail(ex, `a star on ${s} stands on a piece`);
      const best = solveStars(ex.fen, ex.stars ?? [], ex.captureAll, ex.only);
      if (!best) fail(ex, 'cannot be solved');
      else if (best.moves !== ex.budget) fail(ex, `the budget is ${ex.budget}, the fewest moves are ${best.moves}`);
      if (ex.arrow && !move(ex.fen, ex.arrow.join(''))) fail(ex, 'the arrow is not a legal move');
    }

    if (ex.kind === 'find' || ex.kind === 'avoid') {
      const rule = typeof ex.answers === 'string' ? ex.answers : null;
      const list = Array.isArray(ex.answers) ? ex.answers : [];
      for (const a of list) if (!move(ex.fen, a)) fail(ex, `the answer ${a} is not legal`);
      if (ex.kind === 'find' && !rule && !list.length) fail(ex, 'no answer');
      if (rule) {
        // a rule: some legal move meets it, and (to be a lesson) not every one does
        const meets = game(ex.fen).moves({ verbose: true }).filter((x) => meetsRule(ex.fen, x.from, x.to, rule));
        if (!meets.length) fail(ex, `no move meets the rule ${rule}`);
        // (out of check, any way: every legal move does, and that is the lesson)
        if (rule !== 'escape' && meets.length === game(ex.fen).moves().length) fail(ex, `every move meets the rule ${rule}`);
      }
      for (const [m, r] of Object.entries(ex.refutes ?? {})) {
        if (m !== '*' && !move(ex.fen, m)) fail(ex, `the refuted move ${m} is not legal`);
        if (m === '*' && r.reply) {
          // the reply must answer every other move (the piece moved may not stand in its way)
          for (const x of game(ex.fen).moves({ verbose: true })) {
            const uci = x.from + x.to;
            if (list.includes(uci) || (ex.only && x.piece !== ex.only)) continue;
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

    if (ex.kind === 'pick' && ex.pickSquares) {
      for (const s of [...(ex.picks ?? []), ...Object.keys(ex.pickWhy ?? {})]) if (!/^[a-h][1-8]$/.test(s)) fail(ex, `${s} is not a square`);
      if (!ex.picks?.length) fail(ex, 'nothing to pick');
    } else if (ex.kind === 'pick') {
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

    if (ex.kind === 'choice') {
      const ids = (ex.options ?? []).map((o) => o.id);
      if (ids.length < 2 || !ex.answer || !ids.includes(ex.answer)) fail(ex, 'a question needs options and one right answer among them');
      // the right answer is the board's truth
      if (ex.verify?.startsWith('legal:')) {
        const uci = ex.verify.slice(6);
        const truth = move(withTurn(ex.fen, game(ex.fen).get(uci.slice(0, 2) as Square)?.color ?? 'w'), uci) ? 'yes' : 'no';
        if (truth !== ex.answer) fail(ex, `${uci} is ${truth === 'yes' ? 'legal' : 'not legal'}, the answer says ${ex.answer}`);
      } else if (ex.verify === 'state') {
        const truth = boardState(ex.fen);
        if (truth !== ex.answer) fail(ex, `the position is ${truth}, the answer says ${ex.answer}`);
      }
    }

    if (ex.kind === 'game' && ex.opponent === 'bot') {
      // a whole game against the beginner bot (checked by check-bot): it starts from a legal position with White to move
      if (game(ex.fen).moves().length !== 20 && ex.fen.split(' ')[0] !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') fail(ex, 'a bot game starts from the first position');
    } else if (ex.kind === 'game') {
      const reply = { pawns: pawnsReply, battle: battleReply, pawnWar: pawnWarReply, king: kingReply }[ex.opponent as 'pawns'];
      if (!reply(ex.fen)) fail(ex, 'the opponent has no move');
      // the winning line, against the opponent as it plays (the QA plays it too): it is legal, and it wins
      if (!ex.solution) fail(ex, 'a mini-game needs a winning line (solution)');
      else {
        let fen = ex.fen;
        let won = false;
        for (const [i, m] of ex.solution.entries()) {
          const p = play(withTurn(fen, 'w'), m.slice(0, 2), m.slice(2, 4));
          if (!p) {
            fail(ex, `solution move ${i + 1} (${m}) is not legal`);
            break;
          }
          const win = ex.win ?? 'captureAll';
          won = win === 'mate' ? game(p.fen).isCheckmate() : win === 'promote' ? !!p.move.promotion : piecesOf(p.fen, 'b').size === 0;
          if (won) {
            if (i !== ex.solution.length - 1) fail(ex, 'the solution wins before its end');
            break;
          }
          const r = reply(p.fen);
          if (!r) {
            fen = withTurn(p.fen, 'w');
            continue;
          }
          const q = play(withTurn(p.fen, 'b'), r[0], r[1])!;
          if (q.move.promotion && ex.opponent !== 'battle') {
            fail(ex, `Black promotes after solution move ${i + 1}`);
            break;
          }
          fen = q.fen;
        }
        if (!won) fail(ex, 'the solution does not win');
        if (ex.budget && ex.solution.length > ex.budget) fail(ex, `the solution takes ${ex.solution.length} moves, the budget is ${ex.budget}`);
      }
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

// the placement test: every position names a lesson that exists (or track b), and the lessons it names come in order
for (const ex of PLACEMENT.exercises) {
  const l = PLACEMENT_LESSON[ex.id];
  if (!l || (l !== 'b' && !LESSONS.some((x) => x.id === l && !x.soon))) fail(ex, `the lesson ${l} of the placement test is not built`);
  if (ex.kind === 'game' || ex.kind === 'stars') fail(ex, 'a placement position has one answer');
}
// where the placement test sends: the first lesson missed (in the order of the track), else the game, else the openings
const startOf = (wrong: string[]) => placementStart(PLACEMENT.exercises.map((e) => !wrong.includes(e.id)));
const expect = (got: unknown, want: unknown, what: string) => JSON.stringify(got) !== JSON.stringify(want) && problems.push(`placement, ${what}: ${JSON.stringify(got)}`);
expect(startOf([]), { lesson: 'a16', openings: true }, 'all right');
expect(startOf(['p6']), { lesson: 'a16', openings: false }, 'only the fork missed');
expect(startOf(['p3', 'p1']), { lesson: 'a8', openings: false }, 'p1 and p3 missed');
expect(startOf(['p4', 'p3']), { lesson: 'a10', openings: false }, 'p3 and p4 missed');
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
