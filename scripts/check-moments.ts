// Checks the moments of a game against the bot and its praise (stage y7): the lesson of each fact, the moves accepted
// in a moment, the exercises made of them, the positions saved for My mistakes, and the move praised; and the text
// read aloud (speech.ts: moves and squares in words).
//   node --experimental-strip-types scripts/check-moments.ts
import assert from 'node:assert/strict';
import type { Engine } from '../src/engine.ts';
import { chooseMoments, lessonOf, momentMistakes, momentsLesson, type GameMove } from '../src/basics/moments.ts';
import { praiseOfGame } from '../src/basics/praise.ts';
import { LINKED_TITLES } from '../src/basics/titles.ts';
import { LESSONS } from '../src/basics/lessons.ts';
import { play } from '../src/basics/rules.ts';
import { moveCost, type EngineFact, type MoveCost } from '../src/basics/engineFacts.ts';
import { spoken } from '../src/speech.ts';

// every lesson a fact links to has its title, the lesson's own
const P = { piece: 'n', square: 'e5' };
const facts = [
  { kind: 'hangsMoved', piece: 'n', square: 'e5', by: P, guarded: false },
  { kind: 'leftHanging', piece: 'n', square: 'e5', by: P, guarded: false },
  { kind: 'freeMissed', piece: 'n', square: 'e5', with: P, free: true },
  { kind: 'freeMissed', piece: 'q', square: 'e5', with: P, free: false },
  { kind: 'badTrade', gave: 'q', got: 'n', on: 'e5' },
  { kind: 'mateAllowed', move: 'Qh4#' },
  { kind: 'mateSoon', moves: 2 },
  { kind: 'threatIgnored', move: 'Qh4' },
  { kind: 'mateMissed', move: 'Qh7#' },
  { kind: 'forkAllowed', move: 'Nc2+', by: { piece: 'n', square: 'c2' }, targets: [P, P] },
  { kind: 'forkAllowed', move: 'Qd4', by: { piece: 'q', square: 'd4' }, targets: [P, P] },
  { kind: 'pinAllowed', move: 'Bb4', by: P, pinned: P },
  { kind: 'skewerAllowed', move: 'Rd1', by: P, front: P, behind: P },
  { kind: 'losesMaterial', pawns: 2, better: 'Nf3' },
] as EngineFact[];
const want = ['b1', 'b1', 'b1', 'b2', 'b2', 'b6', 'b6', 'b6', 'b5', 'b8', 'b7', 'b9', 'b9', 'b4'];
facts.forEach((f, i) => assert.equal(lessonOf(f), want[i], f.kind));
for (const id of new Set(want)) {
  const lesson = LESSONS.find((l) => l.id === id);
  assert.ok(lesson && LINKED_TITLES[id] === lesson.title, `the title of ${id}`);
}

// a game: White's moves, each from its position
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
function moves(line: string[], costs: Record<number, Partial<MoveCost>> = {}): GameMove[] {
  let fen = START;
  const out: GameMove[] = [];
  line.forEach((u, ply) => {
    const p = play(fen, u.slice(0, 2), u.slice(2, 4))!;
    assert.ok(p, `${u} at ply ${ply}`);
    if (ply % 2 === 0) {
      const c = costs[ply];
      out.push({ ply, fen, from: u.slice(0, 2), to: u.slice(2, 4), san: p.move.san, cost: c ? { drop: 0, winDrop: 0, best: '', reply: '', decided: false, facts: [], ...c } : null });
    }
    fen = p.fen;
  });
  return out;
}

// the praise: not the mate (the end card's title says it); a free piece first; never a moment, nor a move that cost something
const scholar = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];
assert.equal(praiseOfGame(moves(scholar), [])?.text(), 'The bishop to c4: a piece out, toward the center.');
const freePawn = ['e2e4', 'e7e5', 'g1f3', 'h7h6', 'd2d4', 'a7a6', 'f3e5'];
assert.equal(praiseOfGame(moves(freePawn), [])?.text(), 'The knight to e5: you won a pawn for free.');
const protectedPawn = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'h7h6', 'f3e5'];
assert.equal(praiseOfGame(moves(protectedPawn), [])?.text(), 'The knight to f3: a piece out, toward the center.'); // Nxe5 loses the knight
const knightOut = ['g1f3', 'e7e5', 'b1c3', 'a7a6'];
assert.equal(praiseOfGame(moves(knightOut), [])?.text(), 'The knight to f3: a piece out, toward the center.');
assert.equal(praiseOfGame(moves(knightOut), [{ ply: 0 }])?.text(), 'The knight to c3: a piece out, toward the center.'); // a moment: not praised
assert.equal(praiseOfGame(moves(knightOut, { 0: { drop: 40 } }), [])?.text(), 'The knight to c3: a piece out, toward the center.'); // it cost: not praised
assert.equal(praiseOfGame(moves(['a2a3', 'a7a6', 'h2h3', 'h7h6']), []), null);
// a knight on the edge is not praised (the opening lesson warns of it), and "toward the center" is said only when it is
assert.equal(praiseOfGame(moves(['g1h3', 'a7a6', 'b1a3', 'h7h6']), []), null);
assert.equal(praiseOfGame(moves(['e2e3', 'a7a6', 'g1e2', 'h7h6']), [])?.text(), 'The knight to e2: a piece out, ready to play.');
assert.equal(praiseOfGame(moves(['e2e3', 'a7a6', 'g1e2', 'h7h6', 'b1c3', 'b7b6']), [])?.text(), 'The knight to c3: a piece out, toward the center.');
const castle = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1'];
assert.equal(praiseOfGame(moves(castle), [{ ply: 2 }, { ply: 4 }])?.text(), 'Castling: your king is safe, and your rook comes into play.');

// the moments: the costliest three, in the game's order; the move played never an answer, nor one far from the best
const fool = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const lines: Record<string, { uci: string; cp: number | null; mate: number | null; pv: string[] }[]> = {};
const engine = {
  analyze: async (fen: string) => {
    const l = lines[fen] ?? [];
    return { bestMove: l[0]?.uci ?? '', cp: l[0]?.cp ?? null, mate: l[0]?.mate ?? null, pv: l[0]?.pv ?? [], lines: l };
  },
} as unknown as Engine;
const g = moves(fool, {
  0: { drop: 60, winDrop: 6, facts: [] }, // under a pawn: no fact, not a moment
  2: { drop: 1500, winDrop: 80, facts: [{ kind: 'mateAllowed', move: 'Qh4#' }], reply: 'd8h4' },
});
const before = g[1].fen;
lines[before] = [
  { uci: 'e2e4', cp: -40, mate: null, pv: ['e2e4'] },
  { uci: 'd2d4', cp: -60, mate: null, pv: ['d2d4'] },
  { uci: 'g2g4', cp: -80, mate: null, pv: ['g2g4'] }, // the move played (as the engine might see it): not an answer
  { uci: 'h2h4', cp: -300, mate: null, pv: ['h2h4'] }, // far from the best
];
const found = await chooseMoments(engine, g);
assert.equal(found.length, 1);
assert.deepEqual(found[0].answers, ['e2e4', 'd2d4']);
assert.equal(found[0].lesson, 'b6');
const lesson = momentsLesson(found, 'test');
const ex = lesson.exercises[0];
assert.equal(ex.kind, 'find');
assert.equal(ex.fen, before);
assert.deepEqual(ex.answers, ['e2e4', 'd2d4']);
assert.equal(ex.refutes?.g2g4.reply, 'd8h4'); // the bot's mate, played on the board
assert.equal(ex.say?.played, 'g4');
assert.equal(ex.lesson, 'b6');
const saved = momentMistakes(found);
assert.deepEqual(saved, [{ fen: before, played: 'g4', correct: 'e4', source: 'engine', repertoire: 'basics', lesson: 'b6' }]);

// at most three, the costliest, in the game's order
const many = moves(['a2a3', 'a7a6', 'b2b3', 'b7b6', 'c2c3', 'c7c6', 'd2d3', 'd7d6'], {
  0: { drop: 200, winDrop: 20, facts: [{ kind: 'losesMaterial', pawns: 2, better: 'e4' }] },
  2: { drop: 300, winDrop: 10, facts: [{ kind: 'losesMaterial', pawns: 3, better: 'e4' }] },
  4: { drop: 900, winDrop: 40, facts: [{ kind: 'losesMaterial', pawns: 9, better: 'e4' }] },
  6: { drop: 500, winDrop: 30, facts: [{ kind: 'losesMaterial', pawns: 5, better: 'e4' }], decided: true }, // decided: not one
});
for (const m of many) lines[m.fen] = [{ uci: 'e2e4', cp: 0, mate: null, pv: ['e2e4'] }];
assert.deepEqual((await chooseMoments(engine, many)).map((m) => m.ply), [0, 2, 4]);

// only "loses about a pawn" (no fact for sure): a moment from 1.5 pawns, not under (1.g4 at the start)
const plain = moves(['g2g4', 'e7e5', 'a2a3', 'a7a6'], {
  0: { drop: 110, winDrop: 11, facts: [{ kind: 'losesMaterial', pawns: 1, better: 'e4' }] },
  2: { drop: 120, winDrop: 12, facts: [{ kind: 'hangsMoved', piece: 'p', square: 'a3', by: P, guarded: false }] },
});
for (const m of plain) lines[m.fen] = [{ uci: 'e2e4', cp: 0, mate: null, pv: ['e2e4'] }];
assert.deepEqual((await chooseMoments(engine, plain)).map((m) => m.ply), [2]);

// a capture missed, of a piece that may be protected (a pawn could take a queen): its hint does not say "unprotected"
assert.doesNotMatch(momentsLesson([{ ...plain[0], fact: { kind: 'freeMissed', piece: 'q', square: 'e5', with: P, free: false }, answers: ['e2e4'], lesson: null }], 'test').exercises[0].hint!, /unprotected/);

// a won ending: from "mate in 8" to +500 (what the engine gives there) or +700 is not "loses about 8 pawns"; a winning position thrown away still is a loss
const ending = '2k5/5R2/8/2K5/8/8/8/8 w - - 0 1';
const afterRf1 = play(ending, 'f7', 'f1')!.fen;
lines[ending] = [{ uci: 'c5d6', cp: null, mate: 7, pv: ['c5d6'] }];
lines[afterRf1] = [{ uci: 'c8d7', cp: -700, mate: null, pv: ['c8d7'] }];
assert.deepEqual((await moveCost(engine, ending, 'f7', 'f1'))?.facts, []);
lines[afterRf1] = [{ uci: 'c8d7', cp: -500, mate: null, pv: ['c8d7'] }];
assert.deepEqual((await moveCost(engine, ending, 'f7', 'f1'))?.facts, []);
lines[afterRf1] = [{ uci: 'c8d7', cp: -50, mate: null, pv: ['c8d7'] }];
assert.equal((await moveCost(engine, ending, 'f7', 'f1'))?.facts[0]?.kind, 'losesMaterial');

// read aloud: moves and squares in words, the print marks gone (in English: the dictionary is not loaded here)
assert.equal(spoken('You played ⁨Nf3⁩. After this move, Qh4# is checkmate.'), 'You played knight to f 3. After this move, queen to h 4 is checkmate.');
assert.equal(spoken('Exercise 1/8: column e, a pawn.'), 'Exercise 1 of 8: column e, a pawn.'); // a lone letter: only in Hebrew
assert.equal(spoken('exd5 e8=Q+ O-O O-O-O'), 'pawn takes on d 5 pawn to e 8, and it becomes a queen, check castles castles long');

console.log('check-moments: all good');
