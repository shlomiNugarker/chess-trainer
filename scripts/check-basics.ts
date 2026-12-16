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
import { danger, meets } from '../src/basics/judge.ts';
import { openingChecklist, openingNote } from '../src/basics/opening.ts';
import { battleReply, boardState, game, isProtected, kingReply, legalMove, missText, whiteIsStuck, pawnWarReply, pawnsReply, piecesOf, play, solveStars, withTurn } from '../src/basics/rules.ts';
import { continueWith } from '../src/basics/progress.ts';
import { VALUE, gainOn } from '../src/basics/see.ts';
import type { Square } from 'chess.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const problems: string[] = [];
const assert = (ok: boolean, what: string) => ok || problems.push(what);
const ids = new Set<string>();
const fail = (ex: Exercise, what: string) => problems.push(`${ex.id}: ${what}`);
const move = (fen: string, uci: string) => legalMove(fen, uci.slice(0, 2), uci.slice(2, 4));

const MATE = 100;
/**
 * The material White's move wins for sure, two moves deep: after every answer of Black, the best capture there is
 * (below 0: it loses). Without the engine: enough for the small positions of the lessons.
 */
function wins(fen: string, from: string, to: string): number {
  const count = (f: string) => game(f).board().flat().reduce((n, p) => n + (p && p.type !== 'k' ? (p.color === 'w' ? 1 : -1) * VALUE[p.type] : 0), 0);
  const after = play(fen, from, to)!.fen;
  if (game(after).isCheckmate()) return MATE;
  const results = game(after).moves({ verbose: true }).map((r) => {
    const then = play(after, r.from, r.to)!.fen;
    const g = game(then);
    if (g.isCheckmate()) return -MATE;
    if (g.moves().some((s) => s.endsWith('#'))) return MATE;
    const gains = g.board().flat().map((p) => (p && p.color === 'b' && p.type !== 'k' ? gainOn(then, p.square, 'w') : 0));
    return count(then) + Math.max(0, ...gains) - count(fen);
  });
  return results.length ? Math.min(...results) : 0;
}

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
    // a beginner learns from what the board shows: no pawn on the first or last row (it cannot stand there)
    { const rows = ex.fen.split(' ')[0].split('/'); if (/p/i.test(rows[0]) || /p/i.test(rows[7])) fail(ex, 'a pawn on the first or last row'); }
    if (ex.fen.split(' ')[1] !== 'w' && ex.kind !== 'choice' && !(ex.kind === 'line' && ex.pre)) fail(ex, 'White must be to move');
    // either side: with White to move too, a black king already attacked cannot happen in a game (two lessons had it)
    { const turn = ex.fen.split(' ')[1], other = turn === 'w' ? 'b' : 'w'; if (ex.fen.split(' ')[0].includes(other === 'w' ? 'K' : 'k') && ['check', 'mate'].includes(boardState(withTurn(ex.fen, other)))) fail(ex, 'the side not to move is in check'); }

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
      for (const a of ex.also ?? []) if (!rule || !move(ex.fen, a) || meets(ex.fen, a.slice(0, 2), a.slice(2, 4), rule)) fail(ex, `${a}, right beside the rule, is not legal or meets it`);
      // the answers win material: a refused move that wins as much would be a right answer called wrong (a discovered
      // check took two bishop moves and refused five as good)
      if (ex.kind === 'find' && list.length && list.every((a) => move(ex.fen, a))) {
        const worst = Math.min(...list.map((a) => wins(ex.fen, a.slice(0, 2), a.slice(2, 4))));
        if (worst > 0)
          for (const x of game(ex.fen).moves({ verbose: true }))
            if (!list.includes(x.from + x.to) && (!ex.only || x.piece === ex.only) && wins(ex.fen, x.from, x.to) >= worst) fail(ex, `${x.san} is refused, and wins as much as the answers`);
      }
      if (rule) {
        // a rule: some legal move meets it, and (to be a lesson) not every one does
        const meeting = game(ex.fen).moves({ verbose: true }).filter((x) => meets(ex.fen, x.from, x.to, rule));
        if (!meeting.length) fail(ex, `no move meets the rule ${rule}`);
        // (out of check, any way: every legal move does, and that is the lesson)
        if (rule !== 'escape' && meeting.length === game(ex.fen).moves().length) fail(ex, `every move meets the rule ${rule}`);
        // getting out of check: at least one right answer that does not hand the opponent a piece (a queen blocking a
        // rook, alone on e5, taught to give it away)
        if (rule.startsWith('escape') && meeting.length && meeting.every((m) => danger(ex.fen, m.from, m.to))) fail(ex, `every way to ${rule} loses material`);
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

    if (ex.kind === 'line') {
      // a line: every move legal in turn (after the opponent's first move), and it ends as it should (a mate, or
      // material won, or for a defense nothing lost)
      const g = game(ex.fen);
      try {
        if (ex.pre) g.move({ from: ex.pre.slice(0, 2), to: ex.pre.slice(2, 4), promotion: 'q' });
        if (g.turn() !== 'w') fail(ex, 'White must move first in the line');
        for (const [i, m] of (ex.line ?? []).entries()) {
          g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] ?? 'q' });
          // a line written by hand (a puzzle's are the engine's): Black cannot simply win the piece just moved (a
          // "perpetual check" gave the queen to a rook, and the line had Black move its king instead)
          if (!ex.puzzle && i % 2 === 0 && gainOn(g.fen(), m.slice(2, 4), 'b') > 0) fail(ex, `after ${m} Black wins the piece on ${m.slice(2, 4)}`);
        }
        // and what is said of a wrong move there is of a move that can be played in it
        if (!ex.puzzle) {
          const h = game(ex.fen);
          const mine = new Set<string>();
          for (const [i, m] of (ex.line ?? []).entries()) {
            if (i % 2 === 0) for (const x of h.moves({ verbose: true })) mine.add(x.from + x.to);
            h.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] ?? 'q' });
          }
          for (const m of Object.keys(ex.refutes ?? {})) if (m !== '*' && !mine.has(m)) fail(ex, `the refuted move ${m} is not a move of the line`);
        }
      } catch {
        fail(ex, 'a move of the line is not legal');
      }
      if (!ex.line?.length || ex.line.length % 2 === 0) fail(ex, 'a line ends with your move');
    }

    if (ex.kind === 'pick' && ex.pickSquares) {
      for (const s of [...(ex.picks ?? []), ...Object.keys(ex.pickWhy ?? {})]) if (!/^[a-h][1-8]$/.test(s)) fail(ex, `${s} is not a square`);
      if (!ex.picks?.length) fail(ex, 'nothing to pick');
    } else if (ex.kind === 'pick') {
      const black = game(ex.fen).board().flat().filter((p) => p && p.color === 'b').map((p) => p!.square as string);
      const own = game(ex.fen).board().flat().filter((p) => p && p.color === 'w').map((p) => p!.square as string);
      for (const s of ex.picks ?? []) if (!black.includes(s) && !(ex.pickBy && own.includes(s))) fail(ex, `the pick ${s} is not a black piece`);
      // picks by a rule: exactly the pieces that meet it
      if (ex.pickBy) {
        const g = game(ex.fen);
        const moves = g.moves({ verbose: true });
        const want = new Set(
          ex.pickBy === 'unprotected' ? own.filter((s) => g.get(s as Square)!.type !== 'k' && !isProtected(ex.fen, s))
          : ex.pickBy === 'checkers' ? moves.filter((m) => /[+#]/.test(m.san)).map((m) => m.from)
          : ex.pickBy === 'captures' ? moves.filter((m) => m.captured).map((m) => m.to)
          : ex.pickBy === 'pinned' ? black.filter((sq) => g.get(sq as Square)!.type !== 'k' && !game(withTurn(ex.fen, 'b')).moves({ square: sq as Square }).length)
          : ex.pickBy === 'hanging' ? own.filter((s) => g.get(s as Square)!.type !== 'k' && g.isAttacked(s as Square, 'b') && !isProtected(ex.fen, s))
          : own.filter((s) => { const p = g.get(s as Square)!; return (p.type === 'n' && ['b1', 'g1'].includes(s)) || (p.type === 'b' && ['c1', 'f1'].includes(s)); }),
        );
        const picks = new Set(ex.picks);
        if (want.size !== picks.size || [...want].some((s) => !picks.has(s))) fail(ex, `the picks by ${ex.pickBy} are ${[...want].join(' ')}`);
      }
      // a wrong pick's explanation: a piece that can be picked (black, or one's own when picked by a rule) and is not an answer
      for (const s of Object.keys(ex.pickWhy ?? {})) if (!(black.includes(s) || (ex.pickBy && own.includes(s))) || ex.picks?.includes(s)) fail(ex, `the explanation for ${s} is not of a wrong pick`);
      // "protected" said of an own piece: it is
      if (ex.pickBy === 'unprotected') for (const s of Object.keys(ex.pickWhy ?? {})) if (!isProtected(ex.fen, s)) fail(ex, `the explanation says ${s} is protected, it is not`);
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

// what a one-move try that missed is told, for every legal miss of every such exercise: true where the piece went, and
// true again when it is back on its first square, where the sentence is read (it said "further down" of a star above it)
const xy = (s: string) => [s.charCodeAt(0), Number(s[1])];
/** Is `b` between `a` and `c`, on one row, column or diagonal? */
const between = (a: string, b: string, c: string) => {
  const [[ax, ay], [bx, by], [cx, cy]] = [xy(a), xy(b), xy(c)];
  const line = (dx: number, dy: number) => dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
  return line(cx - ax, cy - ay) && line(bx - ax, by - ay) && (bx - ax) * (cy - ay) === (by - ay) * (cx - ax) && (bx - ax) * (cx - bx) >= 0 && (by - ay) * (cy - by) >= 0;
};
let misses = 0;
for (const ex of LESSONS.flatMap((l) => l.exercises)) {
  const star = ex.stars?.[0];
  if (ex.kind !== 'stars' || ex.budget !== 1 || !star) continue;
  for (const x of game(ex.fen).moves({ verbose: true })) {
    if (x.to === star || (ex.only && x.piece !== ex.only)) continue;
    misses++;
    const said = missText(x.piece, x.from, x.to, star);
    const [[fx, fy], [sx, sy]] = [xy(x.from), xy(star)];
    const short = between(x.from, x.to, star);
    const truth: [RegExp, boolean][] = [
      [/further up, in the same column/, fx === sx && sy > fy && short],
      [/further down, in the same column/, fx === sx && sy < fy && short],
      [/further along the same row/, fy === sy && short],
      [/further along the same diagonal/, Math.abs(fx - sx) === Math.abs(fy - sy) && short],
      [/Too far/, between(x.from, star, x.to)],
      [/the other way/, between(x.to, x.from, star)],
      [/which diagonal/, x.piece === 'b' && !short],
      [/which line/, 'rqkp'.includes(x.piece) && !short],
      [/another square\. Look for an L/, x.piece === 'n'],
    ];
    const hit = truth.filter(([re]) => re.test(said));
    if (hit.length !== 1 || !hit[0][1]) fail(ex, `${x.san}, the star on ${star}: "${said}"`);
  }
}
if (misses < 150) problems.push(`only ${misses} misses of the one-move exercises were checked`);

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
  for (const ex of l.exercises) if (!ex.id.startsWith(`${l.id}.`) && !ex.id.startsWith(`${l.id}:`)) problems.push(`${ex.id}: not an exercise of ${l.id}`);
}

// the pawn war with every pawn blocked: White has no move, and it is said (not at the start, nor with a way open)
assert(whiteIsStuck('8/8/8/8/1p2p3/1P2P3/8/8 w - - 0 1') && !whiteIsStuck('8/ppp5/8/8/8/8/1PPP4/8 w - - 0 1') && !whiteIsStuck('8/8/8/8/1p6/1P6/2P5/8 w - - 0 1'), 'whiteIsStuck');

// the map offers what the placement test said to start with, until it is begun; a lesson in the middle comes first
{
  const of = (id: string, tries: number) => Object.fromEntries(LESSONS.find((l) => l.id === id)!.exercises.map((e) => [e.id, { best: 1, at: 1, tries }]));
  const known = Object.assign({}, ...LESSONS.filter((l) => l.track === 'a' && l.order < 16).map((l) => of(l.id, 0)));
  const next = (p: object, start: string | null) => continueWith(p as never, start)?.lesson.id;
  assert(next(known, 'b8') === 'b8' && next(known, null) === 'a16', 'after the placement test: its lesson');
  assert(next({ ...known, ...of('b8', 1) }, 'b8') === 'a16', 'once done: the first one not started');
  assert(next({ ...known, 'b2.1': { best: 3, at: 1, tries: 1 } }, 'b8') === 'b2', 'a lesson in the middle first');
}

// the placement test: every position names a lesson that exists (or track b), and the lessons it names come in order
for (const ex of PLACEMENT.exercises) {
  const l = PLACEMENT_LESSON[ex.id];
  if (!l || !LESSONS.some((x) => x.id === l && !x.soon)) fail(ex, `the lesson ${l} of the placement test is not built`);
  if (ex.kind === 'game' || ex.kind === 'stars') fail(ex, 'a placement position has one answer');
}
// where the placement test sends: the first lesson missed (in the order of the track), else the game, else the openings
const startOf = (wrong: string[]) => placementStart(PLACEMENT.exercises.map((e) => !wrong.includes(e.id)));
const expect = (got: unknown, want: unknown, what: string) => JSON.stringify(got) !== JSON.stringify(want) && problems.push(`placement, ${what}: ${JSON.stringify(got)}`);
expect(startOf([]), { lesson: 'a16', openings: true }, 'all right');
expect(startOf(['p6']), { lesson: 'b8', openings: false }, 'only the fork missed');
expect(startOf(['p3', 'p1']), { lesson: 'a8', openings: false }, 'p1 and p3 missed');
expect(startOf(['p4', 'p3']), { lesson: 'a10', openings: false }, 'p3 and p4 missed');
// the opening notes (lesson b3): one word per move, on the principle it keeps or breaks
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const note = (fen: string, uci: string, n: number, moved: string[] = []) => openingNote(fen, uci.slice(0, 2), uci.slice(2, 4), n, moved)?.text ?? '';
const expectNote = (got: string, want: RegExp, what: string) => !want.test(got) && problems.push(`opening, ${what}: "${got}"`);
expectNote(note(START_FEN, 'e2e4', 1), /center/, 'e4 first');
expectNote(note(START_FEN, 'g1h3', 1), /edge/, 'a knight on the edge');
expectNote(note(START_FEN, 'a2a4', 1), /side/, 'a pawn on the side');
expectNote(note(E4E5, 'd1h5', 2), /queen came out early/, 'an early queen');
expectNote(note(E4E5, 'g1f3', 2), /piece out/, 'a knight out');
expectNote(note('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g5', 3, ['e4', 'f3']), /same piece twice/, 'the same piece twice');
expectNote(note('r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'e1g1', 4), /Castled/, 'castling');
const c = openingChecklist('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w kq - 0 6', true, false);
if (c.kept !== 4 || c.pieces !== 3) problems.push(`opening checklist: ${JSON.stringify(c)}`);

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
