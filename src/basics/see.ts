// Static exchange evaluation: what a run of captures on one square wins, without an engine. Built on chess.js's legal
// moves, so a pinned piece does not capture, a king does not take into check, and a piece behind another (an x-ray)
// joins in once the one in front has taken. Values in pawns. No React: scripts/check-explain.ts uses it.

import type { Chess, Move, Square } from 'chess.js';
import { game, withTurn } from './rules.ts';

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** The legal captures onto `square` for the side to move, least valuable piece first. */
function capturesOn(g: Chess, square: string): { from: string; piece: string }[] {
  // the attackers of the square, least valuable first; whether each may legally take is found when it is tried
  return g
    .attackers(square as Square, g.turn())
    .map((from) => ({ from, piece: g.get(from)!.type }))
    .sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
}

/** Plays the capture if it is legal (a pinned piece, a king into check: not), with what it took and whether it promoted. */
function take(g: Chess, from: string, square: string): { taken: string; promoted: boolean } | null {
  const target = g.get(square as Square);
  if (!target) return null;
  try {
    const m = g.move({ from, to: square, promotion: 'q' });
    return { taken: target.type, promoted: !!m.promotion };
  } catch {
    return null;
  }
}

/** What the side to move wins by starting (or not starting: never below 0) the captures on `square`. */
function swap(g: Chess, square: string, depth = 0): number {
  if (depth > 12) return 0;
  for (const a of capturesOn(g, square)) {
    const t = take(g, a.from, square);
    if (!t) continue; // not legal: the next attacker
    if (t.taken === 'k') {
      g.undo();
      return VALUE.k;
    }
    const back = swap(g, square, depth + 1);
    g.undo();
    return Math.max(0, VALUE[t.taken] + (t.promoted ? VALUE.q - VALUE.p : 0) - back);
  }
  return 0;
}

/**
 * What `by` wins on `square` if it is its turn: the best run of captures there (0: nothing, or taking does not pay).
 * The piece on the square is the other side's.
 */
export function gainOn(fen: string, square: string, by: 'w' | 'b'): number {
  const g = game(withTurn(fen, by));
  const target = g.get(square as Square);
  if (!target || target.color === by || target.type === 'k') return 0;
  return swap(g, square);
}

/** The result of one capture, then the best captures back: what the side making it wins (below 0: it loses). */
export function captureResult(fen: string, from: string, to: string): number {
  const g = game(fen);
  const target = g.get(to as Square);
  let m: Move;
  try {
    m = g.move({ from, to, promotion: 'q' });
  } catch {
    return 0;
  }
  const taken = (target ? VALUE[target.type] : m.isEnPassant() ? VALUE.p : 0) + (m.promotion ? VALUE.q - VALUE.p : 0);
  return taken - swap(g, to);
}

/** The pieces of `color` that attack `square` (by legal capture or, for an empty or own square, by reach). */
export function attackersOf(fen: string, square: string, color: 'w' | 'b'): { square: string; piece: string }[] {
  const g = game(fen);
  const own = g.get(square as Square);
  // an own piece on the square: "who attacks it" is asked of the other side, so swap it for an enemy one first
  if (own && own.color === color) {
    g.remove(square as Square);
    g.put({ type: own.type === 'k' ? 'q' : own.type, color: color === 'w' ? 'b' : 'w' }, square as Square);
  }
  return g.attackers(square as Square, color).map((s) => ({ square: s, piece: g.get(s)!.type }));
}

/** The least valuable attacker of `color` on `square` that can legally take there (its turn), or null. */
export function cheapestTaker(fen: string, square: string, color: 'w' | 'b'): { square: string; piece: string } | null {
  const g = game(withTurn(fen, color));
  for (const a of capturesOn(g, square)) {
    if (!take(g, a.from, square)) continue;
    g.undo();
    return { square: a.from, piece: a.piece };
  }
  return null;
}

/**
 * Once `by` takes on `square`, can it be taken back? Played out: a pinned guard does not, nor a king into check.
 * `false`: the piece there is lost for nothing.
 */
export function canTakeBack(fen: string, square: string, by: 'w' | 'b'): boolean {
  const taker = cheapestTaker(fen, square, by);
  if (!taker) return false;
  const g = game(withTurn(fen, by));
  return !!take(g, taker.square, square) && capturesOn(g, square).some((a) => {
    if (!take(g, a.from, square)) return false;
    g.undo();
    return true;
  });
}

/** The pieces of the same color as the one on `square` that guard it. */
export function defendersOf(fen: string, square: string): { square: string; piece: string }[] {
  const p = game(fen).get(square as Square);
  return p ? attackersOf(fen, square, p.color) : [];
}
