// Checks the facts behind Basics' sentences (src/basics/see.ts, facts.ts, explain.ts):
//   node --experimental-strip-types scripts/check-explain.ts [--corpus]
// 1. Positions made by hand: each move gives the fact it should, and traps (a protected piece, a capture that pays)
//    give none.
// 2. The same positions with the colors swapped (and the board turned): the same facts, on the mirrored squares.
// 3. Puzzles (CC0, public/puzzles-v5.json): the first move of a puzzle is the mistake, the rest the engine's answer.
//    The fact found for the mistake should agree with that answer (the same move, or a capture of the piece said to
//    be lost). Puzzles that end in mate are left out for the other facts: there a fact can be true and not the point.
//    A sample by default; --corpus: all of them (a minute or two).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureResult, gainOn } from '../src/basics/see.ts';
import { factsOf, type Fact } from '../src/basics/facts.ts';
import { explain } from '../src/basics/explain.ts';
import { whyNot } from '../src/basics/judge.ts';
import { game, illegalReason } from '../src/basics/rules.ts';

const problems: string[] = [];

// 1. by hand: [name, fen, move, the first fact's kind (null: none), and a check of its details]
const CASES: [string, string, string, Fact['kind'] | null, (f: Fact) => boolean][] = [
  ['knight to a square a pawn attacks', '4k3/8/4p3/8/8/2N5/8/4K3 w - - 0 1', 'c3d5', 'hangsMoved', (f) => f.kind === 'hangsMoved' && f.square === 'd5' && f.by.square === 'e6'],
  ['knight protected by a pawn, attacked by a rook: not lost', '4k3/3r4/8/8/4P3/2N5/8/4K3 w - - 0 1', 'c3d5', null, () => true],
  ['the queen takes a protected pawn', '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1', 'd1d5', 'badTrade', (f) => f.kind === 'badTrade' && f.gave === 'q' && f.got === 'p'],
  ['a rook takes a protected knight: a rook for a knight', '4k3/2p5/3n4/8/8/8/8/3RK3 w - - 0 1', 'd1d6', 'badTrade', (f) => f.kind === 'badTrade' && f.gave === 'r' && f.got === 'n'],
  ['a rook takes a protected rook: even, nothing to say', '4k3/2p5/3r4/8/8/8/8/3RK3 w - - 0 1', 'd1d6', null, () => true],
  ['the back rank opened', '4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a3', 'mateAllowed', (f) => f.kind === 'mateAllowed' && f.move === 'Re1#'],
  ['a mate in one not played', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'g1f1', 'mateMissed', (f) => f.kind === 'mateMissed' && f.move === 'Ra8#'],
  ['a knight fork allowed', '4k3/8/8/8/1n6/8/7P/R3K3 w - - 0 1', 'h2h3', 'forkAllowed', (f) => f.kind === 'forkAllowed' && f.move === 'Nc2+'],
  ['a skewer allowed', '7k/r7/8/8/4K3/8/7P/4Q3 w - - 0 1', 'h2h3', 'skewerAllowed', (f) => f.kind === 'skewerAllowed' && f.move === 'Re7+' && f.behind.square === 'e1'],
  ['a pin to the king allowed', 'r7/5k2/8/8/8/8/4Q2P/4K3 w - - 0 1', 'h2h3', 'pinAllowed', (f) => f.kind === 'pinAllowed' && f.pinned.square === 'e2'],
  ['the queen leaves the knight unprotected', '4k3/8/8/8/1b6/2N5/3Q4/4K3 w - - 0 1', 'd2h6', 'leftHanging', (f) => f.kind === 'leftHanging' && f.square === 'c3' && f.by.square === 'b4'],
  ['a bishop let at a protected rook: taking back is not enough', '6k1/1b6/2P5/8/4R3/5P2/8/6K1 w - - 0 1', 'c6c7', 'leftHanging', (f) => f.kind === 'leftHanging' && f.square === 'e4' && f.guarded],
  ['a knight its pinned guard cannot protect', '4r1k1/8/2p5/8/4B3/2N5/8/4K3 w - - 0 1', 'c3d5', 'hangsMoved', (f) => f.kind === 'hangsMoved' && !f.guarded],
  ['a free knight not taken', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h3', 'freeMissed', (f) => f.kind === 'freeMissed' && f.square === 'd5' && f.free],
  ['a protected queen a pawn could take: not for free', '4k3/8/4p3/3q4/2P5/8/7P/4K3 w - - 0 1', 'h2h3', 'freeMissed', (f) => f.kind === 'freeMissed' && !f.free && /won material by taking/.test(explain(f))],
  ['the first move of a game', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', null, () => true],
  ['a check is answered first: nothing claimed', '4k3/8/8/3n4/8/8/8/R3K3 w - - 0 1', 'a1a8', null, () => true],
  ['a pawn left to be taken is not the point', '4k3/8/8/3n4/8/2P5/1P6/4K3 w - - 0 1', 'b2b4', null, () => true],
];

// the swap of colors: the board turned upside down, white for black
const flipSq = (s: string) => `${s[0]}${9 - Number(s[1])}`;
function mirror(fen: string): string {
  const [board, turn, castle, ep, ...rest] = fen.split(' ');
  const rows = board.split('/').reverse().map((r) => [...r].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''));
  const c = castle === '-' ? '-' : [...castle].map((x) => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase())).sort().join('');
  return [rows.join('/'), turn === 'w' ? 'b' : 'w', c, ep === '-' ? '-' : flipSq(ep), ...rest].join(' ');
}
const squaresOf = (f: Fact) => JSON.stringify(f).match(/"[a-h][1-8]"/g)?.map((x) => x.slice(1, 3)) ?? [];

for (const [name, fen, uci, kind, ok] of CASES) {
  const facts = factsOf(fen, uci.slice(0, 2), uci.slice(2, 4));
  const f = facts[0] ?? null;
  if ((f?.kind ?? null) !== kind) problems.push(`${name}: ${f?.kind ?? 'no fact'}, not ${kind ?? 'none'} (${JSON.stringify(facts)})`);
  else if (f && !ok(f)) problems.push(`${name}: details ${JSON.stringify(f)}`);
  // 2. the mirror
  const mf = factsOf(mirror(fen), flipSq(uci.slice(0, 2)), flipSq(uci.slice(2, 4)))[0] ?? null;
  if ((mf?.kind ?? null) !== (f?.kind ?? null)) problems.push(`${name} (colors swapped): ${mf?.kind ?? 'no fact'}, not ${f?.kind ?? 'none'}`);
  else if (f && mf && squaresOf(mf).join() !== squaresOf(f).map(flipSq).join()) problems.push(`${name} (colors swapped): other squares ${JSON.stringify(mf)}`);
}

// the exchange itself
assert.equal(gainOn('4k3/8/4p3/3N4/8/8/8/4K3 w - - 0 1', 'd5', 'b'), 3);
assert.equal(gainOn('3rk3/3r4/8/3N4/8/8/8/3RK3 w - - 0 1', 'd5', 'b'), 3, 'x-ray: the second rook joins');
assert.equal(gainOn('4r1k1/8/2p5/3N4/4B3/8/8/4K3 w - - 0 1', 'd5', 'b'), 3, 'a pinned defender does not defend');
assert.equal(gainOn('8/8/8/3k4/3Q4/8/3R4/4K3 w - - 0 1', 'd4', 'b'), 0, 'the king does not take a protected piece');
assert.equal(captureResult('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7', 'b8'), 13, 'a capture that promotes');
assert.equal(captureResult('4k3/8/8/2Pp4/8/8/8/4K3 w - d6 0 1', 'c5', 'd6'), 1, 'en passant takes a pawn');

// what is said of a lost piece is true of it: "nothing protects it" only when it cannot be taken back (b6.1, f3: the
// pawn protects the knight, and a pawn still takes it)
assert.match(whyNot('6k1/5ppp/8/3p4/4N3/8/5PPP/6K1 w - - 0 1', 'f2', 'f3', 'safe'), /taking back does not make up/, 'a protected knight is not "left unprotected"');
assert.match(whyNot('6k1/5ppp/8/3p4/4N3/8/5PPP/6K1 w - - 0 1', 'g1', 'f1', 'safe'), /left unprotected/, 'an unprotected one is');

// why a move is not legal, with kings on the board
const why = (fen: string, uci: string) => illegalReason(fen, uci.slice(0, 2), uci.slice(2, 4));
assert.match(why('4k3/8/8/8/8/8/3N4/r3K3 w - - 0 1', 'd2f3'), /in check/, 'in check: get out of it first');
assert.match(why('4k3/8/8/8/1b6/8/3N4/4K3 w - - 0 1', 'd2f3'), /pinned/, 'a pinned piece');
assert.match(why('4k3/8/8/8/8/8/8/r3K3 w - - 0 1', 'e1e2'), /The king may not/, 'the king into check');
assert.match(why('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'a1b2'), /straight lines/, 'a rook diagonally (as before)');
// castling: the rule that stops it, not "the king moves one square"
assert.match(why('4k3/8/8/8/8/5n2/8/R3K2R w KQ - 0 1', 'e1g1'), /out of check/, 'castling out of check');
assert.match(why('4k3/8/8/8/2b5/8/8/4K2R w K - 0 1', 'e1g1'), /pass through/, 'castling through an attacked square');
assert.match(why('6k1/8/8/8/8/8/8/4K2R w - - 0 1', 'e1g1'), /not moved/, 'castling after the king moved');
assert.match(why('4k3/8/8/8/8/8/8/R2QK3 w Q - 0 1', 'e1c1'), /empty/, 'castling with a piece between');
assert.match(why('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', 'e1c2'), /one square/, 'a king two squares off its row is still a king move');

// 3. the puzzles
const all = process.argv.includes('--corpus');
const rows: [string, string, string, number, string][] = JSON.parse(readFileSync('public/puzzles-v5.json', 'utf8'));
const pick = rows.filter((r) => r[3] < 1200 && /\b(fork|pin|skewer|hangingPiece|mateIn1|backRankMate|discoveredAttack)\b/.test(r[4]));
const sample = all ? pick : pick.filter((_, i) => i % 4 === 0);
let said = 0;
let agree = 0;
const misses: string[] = [];
for (const [id, fen, moves] of sample) {
  const ms = moves.split(' ');
  const f = factsOf(fen, ms[0].slice(0, 2), ms[0].slice(2, 4))[0];
  if (!f || f.kind === 'freeMissed' || f.kind === 'mateMissed') continue; // the mistake's own chances: not in the line
  const g = game(fen);
  const sans = ms.map((m) => g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san);
  const mates = sans[sans.length - 1].endsWith('#');
  if (mates && f.kind !== 'mateAllowed') continue;
  said++;
  const answer = ms.slice(1).filter((_, i) => i % 2 === 0); // the winning side's moves
  const ok =
    f.kind === 'mateAllowed' ? sans[1] === f.move || mates
    : f.kind === 'forkAllowed' || f.kind === 'skewerAllowed' || f.kind === 'pinAllowed' ? sans[1] === f.move
    : f.kind === 'badTrade' ? answer.some((m) => m.slice(2, 4) === f.on)
    : answer.some((m) => m.slice(2, 4) === f.square);
  if (ok) agree++;
  else if (misses.length < 5) misses.push(`${id}: ${JSON.stringify(f)} / ${sans.join(' ')}`);
}
const precision = agree / said;
console.log(`check-explain: ${CASES.length} positions (and mirrored); puzzles ${said} facts of ${sample.length}, ${(precision * 100).toFixed(1)}% agree with the answer`);
if (precision < 0.95) problems.push(`puzzles: ${(precision * 100).toFixed(1)}% agree, below 95%\n  ${misses.join('\n  ')}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
