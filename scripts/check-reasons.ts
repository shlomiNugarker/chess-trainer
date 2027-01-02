// Checks the sentence on why a mistake of a reviewed game was one (src/reviewReason.ts):
//   node --experimental-strip-types scripts/check-reasons.ts
// 1. Positions made by hand with the engine's lines before and after the move: the reason each should give, in words.
// 2. Traps: lines that do not show a reason (an even trade, a loss that comes late, a promotion, an evaluation that does
//    not agree with what falls) give none. A wrong reason is worse than none.
// 3. The same positions with the colors swapped and the board turned: the same reasons.

import assert from 'node:assert/strict';
import { reasonFor, reasonOf, type Reason } from '../src/reviewReason.ts';

type Score = { cp: number | null; mate: number | null; pv: string[] };
const cp = (v: number, line: string): Score => ({ cp: v, mate: null, pv: line.split(' ').filter(Boolean) });
const mate = (n: number, line: string): Score => ({ cp: null, mate: n, pv: line.split(' ').filter(Boolean) });
type Case = [name: string, fen: string, move: string, before: Score, after: Score, kind: Reason['kind'] | null, text?: RegExp, prior?: { to: string; captured?: string }];

const CASES: Case[] = [
  ['a loose knight not taken', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h3', cp(560, 'd1d5'), cp(-150, 'd5f6'), 'missedWin', /Rxd5.* would have won a knight\./],
  ['the queen left where a queen takes her', 'r2q2k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', 'd1d7', cp(-500, 'd1d8 a8d8'), cp(1400, 'd8d7'), 'fact', /queen on d7/],
  ['a queen for a rook', '3r2k1/3r1ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 1', 'd2d7', cp(20, 'd2b4 d7d1'), cp(380, 'd8d7 d1d7'), null], // a rook twice: even
  ['the knight was loose: it is named, not the bishop traded after it', '3bk1q1/8/8/8/8/5N2/3B4/4K3 w - - 0 1', 'f3g5', cp(-600, 'e1e2'), cp(1000, 'd8g5 d2g5 g8g5'), 'fact', /knight on g5/],
  ['a rook for a knight, by a fork', '4k3/8/8/8/1n6/8/3K3P/R7 w - - 0 1', 'd2e3', cp(300, 'a1a8 e8d7'), cp(200, 'b4c2 e3d3 c2a1'), 'fact', /knight to c2 attacks/],
  ['taken back: not taken', '4k3/8/8/3b4/4P3/8/7P/4K3 w - - 0 1', 'h2h3', cp(200, 'e4d5'), cp(250, 'd5e4'), 'takeBack', /taken back on d5/, { to: 'd5', captured: 'n' }],
  ['taken back, with the wrong piece', '4k3/8/8/2Bp4/4P3/8/3R3P/4K3 w - - 0 1', 'd2d5', cp(200, 'e4d5'), cp(-10, 'e8d7'), null, undefined, { to: 'd5', captured: 'p' }],
  ['a mate in one allowed', '4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a3', cp(0, 'a1d1'), mate(1, 'e8e1'), 'mateNow', /Re1#/],
  ['a mate allowed', '4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a3', cp(0, 'a1d1'), mate(3, 'e8e1'), 'mateIn', /in 3 moves/],
  ['a mate in one not played', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'g1f1', mate(1, 'a1a8'), cp(-500, 'g7g6'), 'mateMissed', /checkmate: .*Ra8#/],
  ['a mate not played', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'g1f1', mate(4, 'a1a8'), cp(-500, 'g7g6'), 'mateInMissed', /in 4 moves/],
  ['stalemate', '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7', mate(1, 'f1f8'), { cp: 0, mate: null, pv: [] }, 'stalemate', /draw/],
  ['a bishop for a pawn, with check', 'rnbqk2r/ppppbppp/5n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'c4f7', cp(120, 'f3e5 e8g8 d2d4'), cp(300, 'e8f7 f3e5 f7e8 d2d4 d7d6'), 'fact', /pawn on f7 was protected.*bishop.*for a .*pawn/],
  ['a bishop for a pawn, and a pawn back later', 'r2qkb1r/ppp1n1pp/2np1p2/4p1B1/2B1P1b1/3P1N2/PPP2PPP/RN1Q1RK1 w kq - 2 7', 'g5f6', cp(-20, 'g5e3 d8d7'), cp(380, 'g7f6 b1c3 f8g7'), 'fact', /pawn on f6 was protected/],
  ['a queen there to take comes before a rook lost', 'r3kb1r/ppp1n1p1/6p1/3qp3/3P3Q/6P1/PPP2P1P/R1B2RK1 b kq - 1 17', 'e8c8', cp(900, 'h8h4 g3h4 d5d4'), cp(390, 'h4h8 d5d4'), 'missedWin', /Rxh4.* would have won a queen/],
  ['the queen left to be taken, where the best line has no count', '1k1rr3/1p6/1p4p1/1N1n3p/4Q3/b6P/P4PP1/2R2RK1 w - - 1 28', 'c1c2', cp(940, ''), cp(-10, 'e8e4 b5a3 d5b4'), 'loses', /Rxe4.* you lose a queen/],
  ['a pawn taken, and a queen that was there', 'rn3rk1/p5p1/2p2q1p/1pp4Q/4Nn2/3P4/PPP2PPP/4RRK1 w - - 8 18', 'h5c5', cp(730, 'e4f6 f8f6 h5c5'), cp(320, 'f6g6 g2g3 f4h3 g1h1'), 'missedWin', /Nxf6.* would have won a queen for a knight/],
  ['the queen left for a bishop, in a line that never comes to rest', 'rnb2rk1/ppp2ppp/8/3pq3/2B3Q1/7P/PPP2PP1/RNB2RK1 w - - 0 11', 'c4b3', cp(550, ''), cp(610, 'c8g4 h3g4'), 'loses', /Bxg4.* you lose a queen for a bishop/],
  // traps
  ['a rook taken, and another one falls in the same line', 'r3kQnr/pp2p2p/2np2p1/2q3N1/8/8/PPbB1PPP/RN2KB1R b KQkq - 0 10', 'e8d7', cp(39, 'e8f8 g5e6 f8f7 e6c5 d6c5 f1c4 e7e6 f2f3'), cp(749, 'f8a8 c5b6 f1e2 b6b2 e1g1 g8f6 a8h8 c6d4'), null],
  ['a rook that falls after other pieces are traded', 'r1bq1rk1/p4ppp/1p2nb2/2pB4/8/2PP1Q1N/PP3PPP/R1B1R1K1 b - - 0 14', 'e6g5', cp(-100, 'c8b7'), cp(600, 'h3g5 f6g5 c1g5 c8g4 d5a8'), null],
  ['knights traded, and another one falls later', 'r4r2/ppp3pp/4k3/4p3/3nN1n1/3K4/PPPB2PP/R3R3 b - - 5 16', 'g4f2', cp(100, 'g4h2 e1h1'), cp(250, 'e4f2 f8f2 d2e3 f2f5 e3d4'), null],
  ['the same, not played', 'r4r2/ppp3pp/4k3/4p3/3nN3/3K4/PPPB1nPP/R3R3 w - - 6 17', 'd3c4', cp(250, 'e4f2 f8f2 d2e3 f2f5 e3d4'), cp(150, 'f2e4 e1e4'), null, undefined, { to: 'f2' }],
  ['two pawns that fall at different moments', 'rnbqkbnr/ppp1p3/5p1p/3p2p1/3P2P1/2N2N2/PPP1PP1P/R1BQKB1R w KQkq - 0 5', 'c3b5', cp(50, 'h2h3 c7c6'), cp(150, 'c8g4 h2h4 d8d7 c2c4 d5c4'), null],
  ['it can be taken back, for all the board shows', 'r2qkb1r/ppp2b1p/2np1p2/3Pp3/2B5/3P1N1P/PPP2PP1/R2Q1RK1 b kq - 0 11', 'c6d4', cp(20, 'c6e7 d1e2'), cp(330, 'f3d4 f8g7 d4e6'), null],
  ['already being mated', '4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a3', mate(-4, 'a1d1'), mate(1, 'e8e1'), null],
  ['an even trade', '4k3/2p5/3r4/8/8/8/8/3RK3 w - - 0 1', 'd1d6', cp(-50, 'd1b1'), cp(300, 'c7d6'), null],
  ['the evaluation says nothing was lost', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h3', cp(300, 'd1d5'), cp(-290, 'd5f6'), null],
  ['the evaluation fell for something far bigger', '4k3/8/8/3p4/8/8/7P/3RK3 w - - 0 1', 'h2h3', cp(900, 'd1d5'), cp(600, 'e8e7'), null],
  ['a promotion in the line', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h3', cp(560, 'd1d5'), cp(-150, 'd5f6 h3h4 f6e4 h4h5 e4f6 h5h6 f6h7'), 'missedWin'],
  ['the knight falls at the end of a long line', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h4', cp(560, 'e1e2 e8e7 e2e1 e7e8 e1f1 e8e7 d1d5'), cp(-150, 'd5f6'), null],
  ['no line', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h3', cp(560, ''), cp(-150, ''), null],
  ['a move that is not one', '4k3/8/8/3n4/8/8/7P/3RK3 w - - 0 1', 'h2h5', cp(560, 'd1d5'), cp(-150, 'd5f6'), null],
];

const flipSq = (s: string) => `${s[0]}${9 - Number(s[1])}`;
const flipUci = (u: string) => flipSq(u.slice(0, 2)) + flipSq(u.slice(2, 4)) + u.slice(4);
const flipFen = (fen: string) => {
  const [board, turn, castling, ...rest] = fen.split(' ');
  const swap = (r: string) => [...r].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('');
  return [board.split('/').reverse().map(swap).join('/'), turn === 'w' ? 'b' : 'w', swap(castling), ...rest].join(' ');
};
const flip = (s: Score): Score => ({ ...s, pv: s.pv.map(flipUci) });

for (const [name, fen, move, before, after, kind, text, prior] of CASES) {
  const r = reasonOf(fen, move, before, after, prior);
  assert.equal(r?.kind ?? null, kind, `${name}: ${JSON.stringify(r)}`);
  const said = reasonFor(fen, move, before, after, prior);
  if (text) assert.match(said ?? '', text, name);
  const m = reasonOf(flipFen(fen), flipUci(move), flip(before), flip(after), prior && { ...prior, to: flipSq(prior.to) });
  assert.equal(m?.kind ?? null, kind, `${name}, the colors swapped: ${JSON.stringify(m)}`);
}
console.log(`check-reasons: all good (${CASES.length} positions, and their mirrors)`);
