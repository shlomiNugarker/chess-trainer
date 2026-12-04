// The puzzles of Basics, track B: from the app's puzzles (public/puzzles-v5.json, Lichess, CC0), by motif, for a learner
// of 400-1000. Written to src/basics/puzzles.ts, read by lessons.ts (the lessons) and the mixed review.
//   node --experimental-strip-types scripts/pick-basics-puzzles.ts
//
// A puzzle is kept when:
//   - its rating is under 1000 and the learner has at most 3 moves in it (the opponent's first move is played first);
//   - it ends as its motif says: a mate for the mates, else the learner up material (2 points or more; a defense: no
//     material lost);
//   - it is in one motif only (the first that takes it, in the order below), so the lessons do not share puzzles.
// The learner always plays White: a puzzle for Black is mirrored (the board turned over, the colors swapped).
// The choice is stable (sorted by rating, then id): the ids of the lessons' exercises come from it.

import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

type Row = [string, string, string, number, string, ...unknown[]];
const rows = JSON.parse(readFileSync('public/puzzles-v5.json', 'utf8')) as Row[];

const PER_MOTIF = 60;
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** The motifs, in the order a puzzle is given to one: the first whose test it passes. */
const MOTIFS: { id: string; theme: string; mate?: boolean; defense?: boolean; knight?: boolean; noKnight?: boolean }[] = [
  { id: 'backRank', theme: 'backRankMate', mate: true },
  { id: 'mate1', theme: 'mateIn1', mate: true },
  { id: 'mate2', theme: 'mateIn2', mate: true },
  { id: 'knightFork', theme: 'fork', knight: true },
  { id: 'fork', theme: 'fork', noKnight: true },
  { id: 'pin', theme: 'pin' },
  { id: 'skewer', theme: 'skewer' },
  { id: 'discovered', theme: 'discoveredAttack' },
  { id: 'deflection', theme: 'deflection' },
  { id: 'defense', theme: 'defensiveMove', defense: true },
  { id: 'hanging', theme: 'hangingPiece' },
];

const flipSq = (s: string) => s[0] + String(9 - Number(s[1]));
const flipMove = (m: string) => flipSq(m.slice(0, 2)) + flipSq(m.slice(2, 4)) + m.slice(4);
/** The same position with the board turned over and the colors swapped: Black to move becomes White to move. */
function mirror(fen: string): string {
  const [board, turn, castle, ep, half, full] = fen.split(' ');
  const rowsOf = board.split('/').reverse().map((r) => [...r].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''));
  const c = castle === '-' ? '-' : [...castle].map((x) => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase())).sort((a, b) => 'KQkq'.indexOf(a) - 'KQkq'.indexOf(b)).join('');
  return [rowsOf.join('/'), turn === 'w' ? 'b' : 'w', c, ep === '-' ? '-' : flipSq(ep), half, full].join(' ');
}
const material = (g: Chess, color: 'w' | 'b') =>
  g.board().flat().reduce((n, p) => n + (p ? (p.color === color ? 1 : -1) * VALUE[p.type] : 0), 0);

const out: Record<string, [string, string, string, string, number][]> = {};
for (const m of MOTIFS) out[m.id] = [];
const taken = new Set<string>();
const sorted = rows.filter((r) => r[3] < 1000).sort((a, b) => a[3] - b[3] || a[0].localeCompare(b[0]));

for (const [id, rawFen, rawMoves, rating, themes] of sorted) {
  let fen = rawFen;
  let moves = rawMoves.split(' ');
  if (moves.length < 2 || moves.length > 6) continue; // the opponent's move, then 1-3 of yours (and the answers)
  if (moves.some((x) => x.length === 5 && x[4] !== 'q')) continue; // no under-promotion
  if (fen.split(' ')[1] === 'w') {
    // White moves first, so the learner is Black: turned over
    fen = mirror(fen);
    moves = moves.map(flipMove);
  }
  const tags = themes.split(' ');
  for (const m of MOTIFS) {
    if (taken.has(id) || out[m.id].length >= PER_MOTIF || !tags.includes(m.theme)) continue;
    const g = new Chess(fen);
    try {
      g.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
    } catch {
      break;
    }
    const start = material(g, 'w');
    let ok = true;
    let first = '';
    const gains: number[] = []; // after each move of the line, your material against the start
    for (const [i, x] of moves.slice(1).entries()) {
      try {
        const mv = g.move({ from: x.slice(0, 2), to: x.slice(2, 4), promotion: x[4] });
        if (i === 0) first = mv.piece;
        gains.push(material(g, 'w') - start);
      } catch {
        ok = false;
        break;
      }
    }
    if (!ok) break;
    if (m.knight && first !== 'n') continue;
    if (m.noKnight && first === 'n') continue;
    const end = material(g, 'w');
    const good = m.mate ? g.isCheckmate() : m.defense ? end >= start : end - start >= 2 || g.isCheckmate();
    if (!good) continue;
    // a line that wins material stops at your move that won it (2 points or more, and still so after the answer):
    // what follows (a pawn race, a mop-up) is another lesson than the motif
    let line = moves.slice(1);
    if (!m.mate && !m.defense && !g.isCheckmate()) {
      const at = gains.findIndex((x, i) => i % 2 === 0 && x >= 2 && (i + 1 >= gains.length || gains[i + 1] >= 2));
      if (at >= 0) line = line.slice(0, at + 1);
    }
    out[m.id].push([id, fen, moves[0], line.join(' '), rating]);
    taken.add(id);
  }
}

writeFileSync(
  'src/basics/puzzles.ts',
  '// Written by scripts/pick-basics-puzzles.ts: do not edit. From Lichess puzzles (CC0), turned so that White moves.\n' +
    "// motif -> [lichess id, position, the opponent's first move, the line (yours first), rating]\n" +
    `export const PUZZLES: Record<string, [string, string, string, string, number][]> = ${JSON.stringify(out)};\n`,
);
console.log(Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(', '));
