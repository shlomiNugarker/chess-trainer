// The opening principles (Basics, lesson b3): a word on each of the learner's first ten moves, and the checklist at
// the end. Plain rules on the board, no engine: the center, the knights and bishops out, castling, the queen at home.

import { trKey } from '../i18n.ts';
import { game, play } from './rules.ts';

export const OPENING_MOVES = 10;
const HOME: Record<string, string> = { b1: 'n', g1: 'n', c1: 'b', f1: 'b' };

/** The knights and bishops of White no longer on their first squares. */
export const developed = (fen: string) => Object.entries(HOME).filter(([s, t]) => game(fen).get(s as never)?.type !== t).length;

/**
 * A word on White's move `from`-`to` in `fen`, the learner's move number `n` (1-10); `movedTo`: the squares White's
 * earlier moves went to. One note at most: a principle broken first, else praise for one kept, else nothing.
 */
export function openingNote(fen: string, from: string, to: string, n: number, movedTo: string[]): { tone: 'ok' | 'info'; text: string } | null {
  const p = play(fen, from, to);
  if (!p) return null;
  const m = p.move;
  const homeLeft = developed(fen) < 4;
  if (m.isKingsideCastle() || m.isQueensideCastle()) return { tone: 'ok', text: trKey('Castled: your king is safe, and the rook comes to the middle.') };
  if (m.captured) return null; // a capture is judged by what it wins, not by the principles
  if (m.piece === 'q' && n <= 5 && homeLeft) return { tone: 'info', text: trKey('The queen came out early: the bot’s pieces will chase it. Bring out a knight or a bishop first.') };
  if (m.piece !== 'p' && m.piece !== 'k' && movedTo.includes(from) && homeLeft && n <= 8)
    return { tone: 'info', text: trKey('The same piece twice: first bring the others out.') };
  if (m.piece === 'n' && (to[0] === 'a' || to[0] === 'h')) return { tone: 'info', text: trKey('A knight on the edge reaches fewer squares. f3 and c3 are better.') };
  if (m.piece === 'k') return { tone: 'info', text: trKey('The king walks without castling: it is safer to castle.') };
  if (m.piece === 'p' && 'abgh'.includes(from[0]) && n <= 6) return { tone: 'info', text: trKey('A pawn on the side does little now: the center and your pieces first.') };
  if (m.piece === 'p' && 'de'.includes(from[0]) && n <= 3) return { tone: 'ok', text: trKey('A pawn in the center: good.') };
  if ((m.piece === 'n' || m.piece === 'b') && HOME[from] === m.piece) return { tone: 'ok', text: trKey('A piece out: good.') };
  return null;
}

/**
 * What White's moves so far did: the squares they went to, whether one castled, and whether the queen came out early.
 * Found again from the moves of the game, so one taken back leaves nothing behind (it stayed in the checklist).
 */
export function openingSoFar(moves: { fen: string; from: string; to: string }[]): { movedTo: string[]; castled: boolean; queenEarly: boolean } {
  const played = moves.map((m) => ({ ...m, move: play(m.fen, m.from, m.to)?.move }));
  return {
    movedTo: moves.map((m) => m.to),
    castled: played.some(({ move }) => !!move && (move.isKingsideCastle() || move.isQueensideCastle())),
    queenEarly: played.some(({ move, fen }, i) => move?.piece === 'q' && !move.captured && i < 5 && developed(fen) < 4),
  };
}

/** The checklist after ten moves: what was kept, out of four. */
export function openingChecklist(fen: string, castled: boolean, queenEarly: boolean): { center: boolean; pieces: number; castled: boolean; queenHome: boolean; kept: number } {
  const g = game(fen);
  const center = ['d2', 'e2'].some((s) => g.get(s as never)?.type !== 'p');
  const pieces = developed(fen);
  const queenHome = !queenEarly;
  const kept = [center, pieces >= 3, castled, queenHome].filter(Boolean).length;
  return { center, pieces, castled, queenHome, kept };
}
