// Finds a winning line for a Basics mini-game against its opponent (for the exercise's `solution`, which
// check-basics plays out and the QA plays in the browser):
//   node --experimental-strip-types scripts/find-basics-line.ts <exercise id> [tries] [fen: another start to try]
// A greedy player with a little randomness, many times over: it never makes a move that loses at once (a piece
// taken for nothing, a stalemate, a black promotion), and keeps the shortest win. Also tells how often the simple
// player wins: a mini-game that it almost never wins is too hard for a first try, one it always wins too easy.

import { LESSONS } from '../src/basics/lessons.ts';
import { battleReply, game, isProtected, kingReply, pawnWarReply, pawnsReply, piecesOf, play, withTurn } from '../src/basics/rules.ts';

const id = process.argv[2];
const tries = Number(process.argv[3] ?? 300);
const found = LESSONS.flatMap((l) => l.exercises).find((e) => e.id === id);
if (!found || found.kind !== 'game') throw new Error(`no mini-game ${id}`);
const ex = process.argv[4] ? { ...found, fen: process.argv[4] } : found;
const reply = { pawns: pawnsReply, battle: battleReply, pawnWar: pawnWarReply, king: kingReply }[(ex.opponent ?? 'battle') as 'battle'];
const win = ex.win ?? 'captureAll';
const V: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const material = (fen: string, c: 'w' | 'b') => [...piecesOf(fen, c).values()].reduce((s, t) => s + V[t], 0);
const edge = (s: string) => Math.min(s.charCodeAt(0) - 97, 104 - s.charCodeAt(0), Number(s[1]) - 1, 8 - Number(s[1]));

function attempt(): string[] | null {
  let fen = ex!.fen;
  const line: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    let best: { score: number; uci: string; next: string; done: boolean } | null = null;
    for (const m of game(withTurn(fen, 'w')).moves({ verbose: true })) {
      const after = play(withTurn(fen, 'w'), m.from, m.to)!;
      const won = win === 'mate' ? game(after.fen).isCheckmate() : win === 'promote' ? !!after.move.promotion : piecesOf(after.fen, 'b').size === 0;
      if (won) {
        best = { score: 1e9, uci: m.from + m.to, next: after.fen, done: true };
        break;
      }
      if (game(after.fen).findPiece({ type: 'k', color: 'b' }).length && game(after.fen).isStalemate()) continue;
      const r = reply(after.fen);
      let next = withTurn(after.fen, 'w');
      if (r) {
        const q = play(withTurn(after.fen, 'b'), r[0], r[1])!;
        if (q.move.promotion) continue;
        if (q.move.captured && (ex!.opponent === 'king' || ex!.opponent === 'pawns' || (ex!.opponent === 'battle' && !isProtected(after.fen, q.move.to)))) continue;
        next = q.fen;
      }
      const key = next.split(' ')[0];
      let score = (material(next, 'w') - material(next, 'b')) * 100 - (seen.has(key) ? 80 : 0) + Math.random() * 5;
      if (win === 'mate') {
        const k = game(next).findPiece({ type: 'k', color: 'b' })[0];
        if (k) score += -edge(k) * 30 - game(withTurn(next, 'b')).moves().length * 3;
      }
      if (win === 'promote') {
        // a race: the pawn furthest ahead on each side counts (spreading the steps over pawns loses it)
        const ahead = (c: 'w' | 'b') => Math.max(0, ...[...piecesOf(next, c)].filter(([, t]) => t === 'p').map(([s]) => (c === 'w' ? Number(s[1]) : 9 - Number(s[1]))));
        score += ahead('w') * 15 - ahead('b') * 15;
      }
      if (!best || score > best.score) best = { score, uci: m.from + m.to, next, done: false };
    }
    if (!best) return null;
    line.push(best.uci);
    if (best.done) return line;
    seen.add(best.next.split(' ')[0]);
    fen = best.next;
  }
  return null;
}

let wins = 0;
let shortest: string[] | null = null;
for (let k = 0; k < tries; k++) {
  const l = attempt();
  if (!l) continue;
  wins++;
  if (!shortest || l.length < shortest.length) shortest = l;
}
console.log(`${id}: the simple player won ${wins}/${tries}`);
console.log(shortest ? `solution (${shortest.length} moves): ${JSON.stringify(shortest)}` : 'no winning line found');
