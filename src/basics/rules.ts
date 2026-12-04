// The rules of the Basics exercises, around chess.js: positions without kings (skipValidation), a side that keeps the
// move (star exercises: only White moves), why a move is not legal, the shortest way to collect the stars, and the two
// small opponents of the mini-games. No React: scripts/check-basics.ts uses it too.

import { Chess, type Move, type Square } from 'chess.js';
import { trKey } from '../i18n.ts';

export const game = (fen: string) => new Chess(fen, { skipValidation: true });

/** The same position with `color` to move (and no en passant square). */
export function withTurn(fen: string, color: 'w' | 'b'): string {
  const f = fen.split(' ');
  f[1] = color;
  f[3] = '-';
  return f.join(' ');
}

/** The pieces of a color: square -> type ('r', 'p'…). */
export function piecesOf(fen: string, color: 'w' | 'b'): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of game(fen).board()) for (const p of row) if (p && p.color === color) out.set(p.square, p.type);
  return out;
}

/** The legal move from -> to (a pawn that reaches the last rank becomes a queen), or null. */
export function legalMove(fen: string, from: string, to: string): Move | null {
  try {
    return game(fen).moves({ square: from as Square, verbose: true }).find((m) => m.to === to) ?? null;
  } catch {
    return null;
  }
}

/** The position after the move. */
export function play(fen: string, from: string, to: string): { fen: string; move: Move } | null {
  const g = game(fen);
  try {
    const move = g.move({ from, to, promotion: 'q' });
    return { fen: g.fen(), move };
  } catch {
    return null;
  }
}

const file = (s: string) => s.charCodeAt(0) - 97;
/** One step of a king (castling is two: it has rules of its own, said by chess.js's refusal). */
const kingStep = (from: string, to: string) => Math.max(Math.abs(file(to) - file(from)), Math.abs(rank(to) - rank(from))) === 1;
const rank = (s: string) => Number(s[1]) - 1;

export const PIECE_NAMES: Record<string, string> = {
  p: trKey('pawn'),
  n: trKey('knight'),
  b: trKey('bishop'),
  r: trKey('rook'),
  q: trKey('queen'),
  k: trKey('king'),
};

/** Why a piece cannot go there: a sentence for a beginner (an English text of the dictionary, shown with tr()). */
export function illegalReason(fen: string, from: string, to: string): string {
  const g = game(fen);
  const piece = g.get(from as Square);
  const target = g.get(to as Square);
  if (!piece) return trKey('Pick one of your pieces first.');
  if (target && target.color === piece.color) return trKey('That square has one of your own pieces.');
  // with kings on the board: the move may be fine for the piece, and wrong for the king
  const king = g.findPiece({ type: 'k', color: piece.color })[0];
  if (king) {
    const free = game(fen);
    if (piece.type !== 'k') free.remove(king);
    const reachable = piece.type === 'k' ? kingStep(from, to) : !!legalMove(free.fen(), from, to);
    if (reachable) {
      if (piece.type === 'k') return g.inCheck() ? trKey('The king may not stay in check, nor step where it can be taken.') : trKey('The king may not step where it can be taken.');
      return g.inCheck() ? trKey('Your king is in check: first get it out of check (move it, block, or capture).') : trKey('That piece is pinned to your king: if it moves, your king can be taken.');
    }
  }
  const df = Math.abs(file(to) - file(from));
  const dr = Math.abs(rank(to) - rank(from));
  const straight = df === 0 || dr === 0;
  const diagonal = df === dr;
  switch (piece.type) {
    case 'r':
      return straight ? trKey('The rook does not jump over pieces.') : trKey('The rook moves only in straight lines.');
    case 'b':
      return diagonal ? trKey('The bishop does not jump over pieces.') : trKey('The bishop moves only diagonally.');
    case 'q':
      return straight || diagonal ? trKey('The queen does not jump over pieces.') : trKey('The queen moves in straight lines and diagonals.');
    case 'n':
      return trKey('The knight moves in an L shape: two squares one way, then one to the side.');
    case 'p':
      return trKey('The pawn moves straight forward, and captures one square diagonally forward.');
    default:
      return trKey('The king moves one square in any direction.');
  }
}

/**
 * The fewest moves that land on every star (passing over a star does not collect it) and capture every black piece
 * when `captureAll`; only White moves. With the first move of such a way (for a hint). Null: no way within 8 moves.
 */
export function solveStars(fen: string, stars: string[], captureAll = false): { moves: number; first: [string, string] | null } | null {
  type Node = { fen: string; left: string[]; first: [string, string] | null };
  const done = (n: Node) => n.left.length === 0 && (!captureAll || piecesOf(n.fen, 'b').size === 0);
  const key = (n: Node) => `${n.fen.split(' ')[0]}|${n.left.join()}`;
  let level: Node[] = [{ fen: withTurn(fen, 'w'), left: [...stars].sort(), first: null }];
  const seen = new Set(level.map(key));
  for (let depth = 0; depth <= 8; depth++) {
    const hit = level.find(done);
    if (hit) return { moves: depth, first: hit.first };
    const next: Node[] = [];
    for (const n of level)
      for (const m of game(n.fen).moves({ verbose: true })) {
        const after = play(n.fen, m.from, m.to)!;
        const child: Node = { fen: withTurn(after.fen, 'w'), left: n.left.filter((s) => s !== m.to), first: n.first ?? [m.from, m.to] };
        const k = key(child);
        if (!seen.has(k)) {
          seen.add(k);
          next.push(child);
        }
      }
    level = next;
  }
  return null;
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Is the square attacked by `by`? (The square may be empty or hold a piece of either side.) */
const attacked = (fen: string, square: string, by: 'w' | 'b') => game(fen).isAttacked(square as Square, by);

/**
 * "Rook against pawns": Black's pawns. Takes the rook when a pawn can; otherwise moves the pawn that goes where the
 * rook cannot take it for free (a square another pawn guards, or the rook does not see), the most advanced first.
 */
export function pawnsReply(fen: string): [string, string] | null {
  const moves = game(withTurn(fen, 'b')).moves({ verbose: true });
  if (!moves.length) return null;
  const take = moves.find((m) => m.captured);
  if (take) return [take.from, take.to];
  const score = (m: Move) => {
    const after = withTurn(play(withTurn(fen, 'b'), m.from, m.to)!.fen, 'w');
    const safe = !attacked(after, m.to, 'w') || attacked(after, m.to, 'b');
    return (safe ? 100 : 0) + (7 - rank(m.to)) - file(m.to) * 0.01; // Black goes down the board
  };
  const best = [...moves].sort((a, b) => score(b) - score(a))[0];
  return [best.from, best.to];
}

/**
 * "A small battle" (no kings): Black takes a piece when it wins material or the piece is not protected, and does not
 * leave one of its own where it can be taken for free. One move ahead, no search: a fair opponent for a first battle.
 */
export function battleReply(fen: string): [string, string] | null {
  const start = withTurn(fen, 'b');
  const moves = game(start).moves({ verbose: true });
  if (!moves.length) return null;
  const score = (m: Move) => {
    const after = withTurn(play(start, m.from, m.to)!.fen, 'w');
    let s = 0;
    if (m.captured) {
      const guarded = attacked(after, m.to, 'w');
      s += guarded ? VALUE[m.captured] - VALUE[m.piece] : VALUE[m.captured];
      s += 10; // a capture is always tried first, when it does not lose
    }
    // a black piece left where White takes it for free
    for (const [sq, type] of piecesOf(after, 'b')) if (attacked(after, sq, 'w') && !attacked(after, sq, 'b')) s -= VALUE[type] * 2;
    if (m.piece === 'p') s += 0.2 * (7 - rank(m.to)); // pawns go forward when nothing else is better
    if (m.promotion) s += 8;
    return s - file(m.to) * 0.001; // the same choice every time
  };
  const best = [...moves].sort((a, b) => score(b) - score(a))[0];
  return [best.from, best.to];
}

/** Is a white piece on `square` protected by another white piece? */
export function isProtected(fen: string, square: string): boolean {
  const g = game(fen);
  const p = g.get(square as Square);
  if (!p) return false;
  // a protector "attacks" its own piece's square: chess.js counts it when the piece there is of the other color, so ask
  // with the piece swapped for an enemy one
  g.remove(square as Square);
  g.put({ type: p.type, color: p.color === 'w' ? 'b' : 'w' }, square as Square);
  return g.isAttacked(square as Square, p.color);
}
