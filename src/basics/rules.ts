// The rules of the Basics exercises, around chess.js: positions without kings (skipValidation), a side that keeps the
// move (star exercises: only White moves), why a move is not legal, the shortest way to collect the stars, and the two
// small opponents of the mini-games. No React: scripts/check-basics.ts uses it too.

import { Chess, type Move, type Square } from 'chess.js';
import { trKey } from '../i18n.ts';
import type { Rule } from './lessons.ts';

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
/** Whether `sq` is on the straight or diagonal way from `from` to `to` (past `from`, up to and with `to`). */
function onPath(from: string, to: string, sq: string): boolean {
  const df = Math.sign(file(to) - file(from)), dr = Math.sign(rank(to) - rank(from));
  const n = Math.max(Math.abs(file(to) - file(from)), Math.abs(rank(to) - rank(from)));
  if (Math.abs(file(to) - file(from)) !== 0 && Math.abs(rank(to) - rank(from)) !== 0 && Math.abs(file(to) - file(from)) !== Math.abs(rank(to) - rank(from))) return false;
  for (let i = 1; i <= n; i++) if (String.fromCharCode(97 + file(from) + df * i) + (rank(from) + dr * i + 1) === sq) return true;
  return false;
}

export const PIECE_NAMES: Record<string, string> = {
  p: trKey('pawn'),
  n: trKey('knight'),
  b: trKey('bishop'),
  r: trKey('rook'),
  q: trKey('queen'),
  k: trKey('king'),
};

/**
 * Where the star is, after a one-move try that missed, in words a beginner has (no square names yet). It is read while
 * the piece stands where it went, and more so after it is back on its first square: each sentence is true in both, so the
 * line is the one the star is on from that first square. A knight has no line to look along, a bishop only diagonals.
 */
export function missText(piece: string, from: string, at: string, star: string): string {
  if (piece === 'n') return trKey('That L leads to another square. Look for an L that reaches the star.');
  const step = (a: string, b: string) => [Math.sign(file(b) - file(a)), Math.sign(rank(b) - rank(a))];
  const onLine = (a: string, b: string) => file(a) === file(b) || rank(a) === rank(b) || Math.abs(file(a) - file(b)) === Math.abs(rank(a) - rank(b));
  const [went, goal] = [step(from, at), step(from, star)];
  const far = (a: string) => Math.max(Math.abs(file(a) - file(from)), Math.abs(rank(a) - rank(from)));
  if (onLine(from, star) && onLine(from, at)) {
    if (went[0] === goal[0] && went[1] === goal[1]) {
      if (far(at) > far(star)) return trKey('Too far: the star is closer, on the same line.');
      if (!goal[0]) return goal[1] > 0 ? trKey('Almost: the star is further up, in the same column.') : trKey('Almost: the star is further down, in the same column.');
      return goal[1] ? trKey('Almost: the star is further along the same diagonal.') : trKey('Almost: the star is further along the same row.');
    }
    if (went[0] === -goal[0] && went[1] === -goal[1]) return trKey('The star is the other way, on the same line.');
  }
  return piece === 'b' ? trKey('Look from where it started: which diagonal leads to the star?') : trKey('Look from where it started: which line leads to the star?');
}

/** Why a piece cannot go there: a sentence for a beginner (an English text of the dictionary, shown with tr()). */
export function illegalReason(fen: string, from: string, to: string): string {
  const g = game(fen);
  const piece = g.get(from as Square);
  const target = g.get(to as Square);
  if (!piece) return trKey('Pick one of your pieces first.');
  // the king put on its own rook castles (as on Lichess) when castling is legal; here it is not: why not, as for the
  // king's two squares
  if (piece.type === 'k' && target?.type === 'r' && target.color === piece.color && from === `e${piece.color === 'w' ? '1' : '8'}` && to[1] === from[1])
    return illegalReason(fen, from, `${to[0] > from[0] ? 'g' : 'c'}${from[1]}`);
  if (target && target.color === piece.color) return trKey('That square has one of your own pieces.');
  // castling (the king two squares along its first row): why not, in the rule that stops it
  const home = piece.color === 'w' ? '1' : '8';
  if (piece.type === 'k' && from === `e${home}` && to[1] === home && (to[0] === 'g' || to[0] === 'c')) {
    const short = to[0] === 'g';
    const rights = fen.split(' ')[2] ?? '-';
    const right = piece.color === 'w' ? (short ? 'K' : 'Q') : short ? 'k' : 'q';
    const rook = g.get(`${short ? 'h' : 'a'}${home}` as Square);
    const enemy = piece.color === 'w' ? 'b' : 'w';
    if (!rights.includes(right) || rook?.type !== 'r' || rook.color !== piece.color)
      return trKey('Castling is allowed only when the king and that rook have not moved yet.');
    if ((short ? ['f', 'g'] : ['b', 'c', 'd']).some((f) => g.get(`${f}${home}` as Square)))
      return trKey('To castle, every square between the king and the rook must be empty.');
    if (g.inCheck()) return trKey('You may not castle out of check.');
    if (g.isAttacked(`${short ? 'f' : 'd'}${home}` as Square, enemy)) return trKey('The king may not pass through a square that is attacked.');
    return trKey('The king may not step where it can be taken.');
  }
  // with kings on the board: the move may be fine for the piece, and wrong for the king
  const king = g.findPiece({ type: 'k', color: piece.color })[0];
  if (king) {
    const free = game(fen);
    if (piece.type !== 'k') free.remove(king);
    // the king itself in the way (a pawn behind its own king): not a pin, the piece's own rule says why
    const kingInTheWay = piece.type !== 'k' && piece.type !== 'n' && onPath(from, to, king);
    const reachable = piece.type === 'k' ? kingStep(from, to) : !kingInTheWay && !!legalMove(free.fen(), from, to);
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
    case 'p': {
      const fwd = piece.color === 'w' ? 1 : -1;
      const steps = (rank(to) - rank(from)) * fwd;
      const at = (i: number) => (String.fromCharCode(97 + file(from)) + (rank(from) + fwd * i + 1)) as Square;
      if (df === 0 && (steps === 1 || steps === 2)) {
        if (g.get(at(1)) || (steps === 2 && g.get(at(2))))
          return trKey('The pawn is blocked: a piece stands in front of it, and a pawn captures only diagonally.');
        if (steps === 2) return trKey('A pawn steps two squares only on its first move.');
      }
      if (df === 1 && steps === 1 && !target) return trKey('A pawn moves diagonally only to capture a piece there.');
      return trKey('The pawn moves straight forward, and captures one square diagonally forward.');
    }
    default:
      return trKey('The king moves one square in any direction.');
  }
}

/**
 * The fewest moves that land on every star (passing over a star does not collect it) and capture every black piece
 * when `captureAll`; only White moves. With the first move of such a way (for a hint). Null: no way within 8 moves.
 */
export function solveStars(fen: string, stars: string[], captureAll = false, only?: string): { moves: number; first: [string, string] | null; line: string[] } | null {
  type Node = { fen: string; left: string[]; first: [string, string] | null; line: string[] };
  const done = (n: Node) => n.left.length === 0 && (!captureAll || piecesOf(n.fen, 'b').size === 0);
  const key = (n: Node) => `${n.fen.split(' ')[0]}|${n.left.join()}`;
  let level: Node[] = [{ fen: withTurn(fen, 'w'), left: [...stars].sort(), first: null, line: [] }];
  const seen = new Set(level.map(key));
  for (let depth = 0; depth <= 8; depth++) {
    const hit = level.find(done);
    if (hit) return { moves: depth, first: hit.first, line: hit.line };
    const next: Node[] = [];
    for (const n of level)
      for (const m of game(n.fen).moves({ verbose: true })) {
        if (only && m.piece !== only) continue; // the exercise moves one kind of piece
        const after = play(n.fen, m.from, m.to)!;
        const child: Node = { fen: withTurn(after.fen, 'w'), left: n.left.filter((s) => s !== m.to), first: n.first ?? [m.from, m.to], line: [...n.line, m.from + m.to] };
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

/** What the position is for the side to move: checkmate, stalemate, check, or nothing of these. */
export function boardState(fen: string): 'mate' | 'stalemate' | 'check' | 'none' {
  const g = game(fen);
  return g.isCheckmate() ? 'mate' : g.isStalemate() ? 'stalemate' : g.inCheck() ? 'check' : 'none';
}

/** Does the legal move from-to meet the rule? (In check, every legal move gets out of it: the rule says which way.) */
export function meetsRule(fen: string, from: string, to: string, rule: Rule): boolean {
  const m = legalMove(fen, from, to);
  if (!m) return false;
  const after = play(fen, from, to)!.fen;
  switch (rule) {
    case 'check':
      return game(after).inCheck();
    case 'mate':
      return game(after).isCheckmate();
    case 'castle':
      return m.isKingsideCastle() || m.isQueensideCastle();
    case 'enPassant':
      return m.isEnPassant();
    case 'escape':
      return game(fen).inCheck();
    case 'escape:move':
      return game(fen).inCheck() && m.piece === 'k';
    case 'escape:capture':
      return game(fen).inCheck() && !!m.captured; // the king may take the checker too, when nothing protects it
    case 'escape:block':
      return game(fen).inCheck() && m.piece !== 'k' && !m.captured;
    default:
      return false; // 'safe' needs the facts: judge.ts
  }
}

/** Why a legal move does not meet the rule (an English text of the dictionary). */
export function ruleWhy(fen: string, from: string, to: string, rule: Rule): string {
  const after = play(fen, from, to)?.fen;
  const state = after ? boardState(after) : 'none';
  if (state === 'stalemate') return trKey('Stalemate! The king has no move and is not in check: a draw. Leave it a square.');
  switch (rule) {
    case 'check':
      return trKey('That is not check: none of your pieces attacks the king now.');
    case 'mate':
      return state === 'check' ? trKey('Check, but not checkmate: the king can still get out of it.') : trKey('That is not even check. Look for a check the king cannot escape.');
    case 'castle':
      return trKey('To castle, move the king two squares toward the rook.');
    case 'enPassant':
      return trKey('Capture the pawn that just jumped: your pawn goes to the square behind it.');
    case 'escape:move':
      return trKey('That gets out of check too, but this time move the king.');
    case 'escape:capture':
      return trKey('That gets out of check too, but this time capture the piece that gives check.');
    case 'escape:block':
      return trKey('That gets out of check too, but this time block: put a piece between.');
    default:
      return trKey('Not this one. Try again.');
  }
}

/** White to move, and no move: the pawns are all blocked (a game without kings has no other end for it). */
export const whiteIsStuck = (fen: string) => !game(withTurn(fen, 'w')).moves().length;

/**
 * A lone king (Black) running from mate: it takes a piece left unprotected, else goes where it keeps the most room
 * (away from the edge, with the most moves after); against a pawn, it goes in front of it instead, to stop it. Always
 * the same answer to the same position.
 */
export function kingReply(fen: string): [string, string] | null {
  const g = game(withTurn(fen, 'b'));
  const moves = g.moves({ verbose: true });
  if (!moves.length) return null;
  const take = moves.find((m) => m.captured);
  if (take) return [take.from, take.to];
  const room = (s: string) => Math.min(file(s), 7 - file(s), rank(s), 7 - rank(s));
  // against a pawn: in front of it, the closer the better (the pawn is stopped there), not out in the open
  const pawn = game(fen).findPiece({ type: 'p', color: 'w' }).sort((a, b) => rank(b) - rank(a))[0];
  const dist = (a: string, b: string) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
  const score = (m: (typeof moves)[number]) => {
    const after = game(play(withTurn(fen, 'b'), m.from, m.to)!.fen);
    const mobility = game(withTurn(after.fen(), 'b')).moves().length;
    if (pawn) {
      const front = `${pawn[0]}${Math.min(8, Number(pawn[1]) + 1)}`; // the square in front of the pawn
      return -dist(m.to, front) * 10 - (file(m.to) === file(pawn) && rank(m.to) > rank(pawn) ? 0 : 3) + mobility * 0.01 - file(m.to) * 0.001;
    }
    return room(m.to) * 10 + mobility - file(m.to) * 0.001;
  };
  const best = [...moves].sort((a, b) => score(b) - score(a))[0];
  return [best.from, best.to];
}

/**
 * Black's pawns in a pawn war: promote if it can, take a pawn when it does not lose one, else move the most advanced
 * pawn that is safe where it goes (the same answer to the same position).
 */
export function pawnWarReply(fen: string): [string, string] | null {
  const start = withTurn(fen, 'b');
  const moves = game(start).moves({ verbose: true });
  if (!moves.length) return null;
  const promote = moves.find((m) => m.promotion);
  if (promote) return [promote.from, promote.to];
  const safe = (m: (typeof moves)[number]) => {
    const after = withTurn(play(start, m.from, m.to)!.fen, 'w');
    return !game(after).isAttacked(m.to as Square, 'w') || game(after).isAttacked(m.to as Square, 'b');
  };
  const take = moves.find((m) => m.captured && safe(m)) ?? moves.find((m) => m.captured);
  if (take) return [take.from, take.to];
  const score = (m: (typeof moves)[number]) => (safe(m) ? 100 : 0) + (7 - rank(m.to)) - file(m.to) * 0.01;
  const best = [...moves].sort((a, b) => score(b) - score(a))[0];
  return [best.from, best.to];
}
