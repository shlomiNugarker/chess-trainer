// Facts about a move, found by code (no engine, no language model): what it allows the opponent, and what it missed.
// Each fact is checked against the position itself (a capture that really wins, a mate that really is one), so the
// sentence made of it (explain.ts) is true; when nothing is found for sure, there is no fact and no sentence.
// No React: scripts/check-explain.ts measures them on the puzzle database.
//
// Speed: chess.js's full move objects are slow (a FEN and a SAN for each), so the move lists here are plain SAN, a
// cheap look at the board picks the candidates, and only those are played out.

import type { Chess, Square } from 'chess.js';
import { game, play, withTurn } from './rules.ts';
import { VALUE, canTakeBack, captureResult, cheapestTaker, gainOn } from './see.ts';

export type Piece = { piece: string; square: string };

export type Fact =
  | { kind: 'mateAllowed'; move: string } // after the move the opponent mates with `move` (SAN)
  | { kind: 'mateMissed'; move: string } // the move that would have mated
  | { kind: 'badTrade'; gave: string; got: string; on: string } // a capture that loses material in the end
  | { kind: 'hangsMoved'; piece: string; square: string; by: Piece; guarded: boolean } // the piece moved can be won (guarded: it can be taken back, and that is not enough)
  | { kind: 'leftHanging'; piece: string; square: string; by: Piece; guarded: boolean } // another piece can be won now
  | { kind: 'forkAllowed'; move: string; by: Piece; targets: Piece[] } // the opponent's move attacks two at once
  | { kind: 'skewerAllowed'; move: string; by: Piece; front: Piece; behind: Piece }
  | { kind: 'pinAllowed'; move: string; by: Piece; pinned: Piece }
  | { kind: 'freeMissed'; piece: string; square: string; with: Piece; free: boolean }; // a capture that won material, not played (free: the whole piece, with nothing given back)

type Color = 'w' | 'b';
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const sq = (f: number, r: number) => `${String.fromCharCode(97 + f)}${r + 1}`;
const fileOf = (s: string) => s.charCodeAt(0) - 97;
const rankOf = (s: string) => Number(s[1]) - 1;

type Board = Map<string, { type: string; color: Color }>;
const boardOf = (g: Chess): Board => new Map(g.board().flat().filter(Boolean).map((p) => [p!.square, { type: p!.type, color: p!.color as Color }]));

const STRAIGHT: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KNIGHT: [number, number][] = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

/** The squares a piece of `type` and `color` on `from` attacks on this board (`empty`: a square to see through). */
function attacksFrom(board: Board, type: string, color: Color, from: string, empty?: string): string[] {
  const f0 = fileOf(from), r0 = rankOf(from);
  const out: string[] = [];
  const inside = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;
  if (type === 'n' || type === 'k') {
    const steps = type === 'n' ? KNIGHT : [...STRAIGHT, ...DIAGONAL];
    for (const [df, dr] of steps) if (inside(f0 + df, r0 + dr)) out.push(sq(f0 + df, r0 + dr));
  } else if (type === 'p') {
    const dr = color === 'w' ? 1 : -1;
    for (const df of [-1, 1]) if (inside(f0 + df, r0 + dr)) out.push(sq(f0 + df, r0 + dr));
  } else {
    const dirs = type === 'r' ? STRAIGHT : type === 'b' ? DIAGONAL : [...STRAIGHT, ...DIAGONAL];
    for (const [df, dr] of dirs) {
      for (let f = f0 + df, r = r0 + dr; inside(f, r); f += df, r += dr) {
        const s = sq(f, r);
        out.push(s);
        if (board.has(s) && s !== empty) break;
      }
    }
  }
  return out;
}

/** A SAN move's piece and target square (null: castling). */
function parseSan(san: string): { piece: string; to: string; capture: boolean } | null {
  const m = san.match(/([a-h][1-8])(=[QRBN])?[+#]?$/);
  if (!m) return null;
  return { piece: /^[KQRBN]/.test(san) ? san[0].toLowerCase() : 'p', to: m[1], capture: san.includes('x') };
}

/**
 * The facts of the move `from`-`to` in `fen` (the side to move plays it), the most important first. Nothing for a
 * move that is not legal (rules.ts says why).
 */
export function factsOf(fen: string, from: string, to: string): Fact[] {
  const me = fen.split(' ')[1] as Color;
  const them = other(me);
  const played = play(fen, from, to);
  if (!played) return [];
  const { move } = played;
  const after = played.fen;
  const g = game(after);
  if (g.isCheckmate()) return [];
  const out: Fact[] = [];

  // 1. a mate allowed, 2. a mate missed (a SAN ends with '#' when the move mates)
  const theirs = g.moves();
  const mate = theirs.find((s) => s.endsWith('#'));
  if (mate) out.push({ kind: 'mateAllowed', move: mate });
  const before = game(fen);
  const mine = before.moves();
  const myMate = mine.find((s) => s.endsWith('#'));
  if (myMate && myMate !== move.san) out.push({ kind: 'mateMissed', move: myMate });

  // a move that gives check is answered first: what it leaves is not claimed
  if (!g.inCheck()) {
    // 3. a capture that loses in the end, 4. the piece moved can be won
    if (move.captured) {
      if (captureResult(fen, from, to) < 0) out.push({ kind: 'badTrade', gave: move.piece, got: move.captured, on: to });
    } else if (move.piece !== 'k' && gainOn(after, to, them) > 0) {
      const by = cheapestTaker(after, to, them);
      if (by) out.push({ kind: 'hangsMoved', piece: move.promotion ?? move.piece, square: to, by, guarded: canTakeBack(after, to, them) });
    }
    // 5. another piece left to be won (not one that could already be won before the move)
    const board = boardOf(g);
    const minePieces = [...board].filter(([, p]) => p.color === me).map(([s, p]) => ({ piece: p.type, square: s }));
    const turned = withTurn(fen, them);
    for (const p of minePieces) {
      // a pawn that can be taken is rarely what the move got wrong (the corpus: true, and beside the point): not said
      if (p.square === to || p.piece === 'k' || p.piece === 'p' || !g.attackers(p.square as Square, them).length) continue;
      if (gainOn(after, p.square, them) > 0 && gainOn(turned, p.square, them) <= 0) {
        const by = cheapestTaker(after, p.square, them);
        if (by) out.push({ kind: 'leftHanging', piece: p.piece, square: p.square, by, guarded: canTakeBack(after, p.square, them) });
      }
    }
    // 6.-7. the opponent's next move: a fork, a skewer, a pin to the king (candidates by a look at the board first)
    for (const san of theirs) {
      const m = parseSan(san);
      if (!m || m.capture) continue; // a capture is a fact of its own above
      const hits = attacksFrom(board, m.piece, them, m.to).filter((s) => board.get(s)?.color === me);
      const slider = 'rbq'.includes(m.piece);
      if (hits.length < 2 && !(slider && hits.length >= 1)) continue;
      const g2 = game(after);
      const real = g2.move(san);
      const after2 = g2.fen();
      if (gainOn(after2, real.to, me) > 0) continue; // the attacking piece itself would be lost
      const board2 = boardOf(g2);
      const targets = attacksFrom(board2, real.piece, them, real.to)
        .filter((s) => board2.get(s)?.color === me)
        .map((s) => ({ piece: board2.get(s)!.type, square: s }))
        // a target is the king, or a piece (not a pawn) that is worth more than the attacker or not protected enough
        .filter((t) => t.piece === 'k' || (t.piece !== 'p' && (VALUE[t.piece] > VALUE[real.piece] || gainOn(withTurn(after2, them), t.square, them) > 0)));
      const by = { piece: real.piece, square: real.to };
      if (targets.length >= 2 && targets.some((t) => t.piece === 'k' || VALUE[t.piece] > VALUE[real.piece])) {
        out.push({ kind: 'forkAllowed', move: san, by, targets: targets.slice(0, 2) });
        break;
      }
      if (!slider) continue;
      // the first two pieces on a line from the slider: both mine, the front one worth more (or the king) - a skewer;
      // the one behind is the king - a pin
      let found = false;
      const dirs = real.piece === 'r' ? STRAIGHT : real.piece === 'b' ? DIAGONAL : [...STRAIGHT, ...DIAGONAL];
      for (const [df, dr] of dirs) {
        const met: Piece[] = [];
        for (let f = fileOf(real.to) + df, r = rankOf(real.to) + dr; f >= 0 && f < 8 && r >= 0 && r < 8 && met.length < 2; f += df, r += dr) {
          const p = board2.get(sq(f, r));
          if (p) met.push({ piece: p.color === me ? p.type : '', square: sq(f, r) });
        }
        const [front, behind] = met;
        if (!front?.piece || !behind?.piece) continue;
        // the piece behind is won once the front one steps aside (the front one taken off the board, it is asked)
        const stepped = game(after2);
        stepped.remove(front.square as Square);
        const wins = behind.piece !== 'k' && gainOn(withTurn(stepped.fen(), them), behind.square, them) > 0;
        if ((front.piece === 'k' || VALUE[front.piece] > VALUE[behind.piece]) && wins && VALUE[behind.piece] >= VALUE.n) {
          out.push({ kind: 'skewerAllowed', move: san, by, front, behind });
          found = true;
        } else if (behind.piece === 'k' && front.piece !== 'p' && VALUE[front.piece] > VALUE[real.piece] && gainOn(withTurn(after2, them), front.square, them) > 0 && gainOn(withTurn(after, them), front.square, them) <= 0) {
          // pinned to the king, and it can be won now (it cannot step away)
          out.push({ kind: 'pinAllowed', move: san, by, pinned: front });
          found = true;
        }
      }
      if (found) break;
    }
  }

  // 8. a capture that won a piece, there and not taken
  if (!move.captured || captureResult(fen, from, to) <= 0) {
    for (const san of mine) {
      const m = parseSan(san);
      if (!m?.capture) continue;
      const target = before.get(m.to as Square);
      if (!target || target.type === 'k' || VALUE[target.type] < VALUE.n) continue;
      const g3 = game(fen);
      const real = g3.move(san);
      if (real.from === from && real.to === to) continue;
      const won = captureResult(fen, real.from, real.to);
      if (won >= VALUE.n) {
        out.push({ kind: 'freeMissed', piece: target.type, square: real.to, with: { piece: real.piece, square: real.from }, free: won >= VALUE[target.type] });
        break;
      }
    }
  }
  return out.sort((x, y) => weight(y) - weight(x));
}

/** How much a fact matters, to say the most important one: a mate, then what is lost (a piece before a pawn). */
function weight(f: Fact): number {
  switch (f.kind) {
    case 'mateAllowed': return 1000;
    case 'mateMissed': return 900;
    case 'badTrade': return 100 + VALUE[f.gave] * 10;
    case 'hangsMoved': return 100 + VALUE[f.piece] * 10;
    case 'forkAllowed': return 95 + Math.max(...f.targets.map((t) => (t.piece === 'k' ? 0 : VALUE[t.piece]))) * 10;
    case 'skewerAllowed': return 95 + VALUE[f.behind.piece] * 10;
    case 'pinAllowed': return 90 + VALUE[f.pinned.piece] * 10;
    case 'leftHanging': return 80 + VALUE[f.piece] * 10;
    case 'freeMissed': return 10 + VALUE[f.piece];
  }
}
