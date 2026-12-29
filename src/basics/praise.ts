// One good move of a game against the bot, praised with a sentence about that move (stage y7): a capture that won
// material, a double attack, castling, a piece out in the opening. Found by code; the engine only vetoes
// (a move that cost something is never praised). No React.

import type { Square } from 'chess.js';
import { msg, tr } from '../i18n.ts';
import { moveWords } from './explain.ts';
import type { GameMove } from './moments.ts';
import { PIECE_NAMES, game, play } from './rules.ts';
import { VALUE, captureResult, gainOn } from './see.ts';

export type Praise = { san: string; text: () => string };

const name = (piece: string) => tr(PIECE_NAMES[piece]);

/** What is good about one move (null: nothing to say), and how good: the lower the rank, the better. */
function praiseOf(m: GameMove): { rank: number; text: () => string } | null {
  const p = play(m.fen, m.from, m.to);
  if (!p) return null;
  const { move } = p;
  if (game(p.fen).isCheckmate()) return null; // the end card's title says it ("Checkmate! You won.")
  const said = () => {
    const w = moveWords(move.san);
    return w.charAt(0).toUpperCase() + w.slice(1); // it begins the sentence
  };
  // a capture that wins material, even after the captures back
  if (move.captured) {
    const won = captureResult(m.fen, m.from, m.to);
    if (won >= 1) {
      const piece = move.captured;
      return won >= VALUE[piece] ? { rank: 1, text: () => tr(msg`${said()}: you won a ${name(piece)} for free.`, piece) } : { rank: 1, text: () => tr(msg`${said()}: a good trade, you won material.`) };
    }
  }
  // a double attack: after it, the moved piece wins on two squares (or gives check and wins on one)
  const them = m.fen.split(' ')[1] === 'w' ? 'b' : 'w';
  const g = game(p.fen);
  const targets = g
    .board()
    .flat()
    .filter((x) => x && x.color === them && x.type !== 'k' && g.attackers(x.square as Square, move.color).includes(m.to as Square) && gainOn(p.fen, x.square, move.color) >= 2);
  if (targets.length >= 2 || (g.inCheck() && targets.length >= 1)) return { rank: 2, text: () => tr(msg`${said()}: one move, two threats.`) };
  if (move.isKingsideCastle() || move.isQueensideCastle()) return { rank: 3, text: () => tr(msg`${said()}: your king is safe, and your rook comes into play.`) };
  // a knight or bishop out from its first row, in the first ten moves
  const first = move.color === 'w' ? '1' : '8';
  if ((move.piece === 'n' || move.piece === 'b') && m.from[1] === first && m.ply < 20) {
    const edge = m.to[0] === 'a' || m.to[0] === 'h';
    // a knight on the edge is what the opening lesson warns of (opening.ts): never praised
    if (move.piece === 'n' && edge) return null;
    // "toward the center" only when it is: past the pawns' row, and not on the edge (Ne2, Bg2 and Bh3 are only out)
    const out = !edge && m.to[1] !== (move.color === 'w' ? '2' : '7');
    return out ? { rank: 4, text: () => tr(msg`${said()}: a piece out, toward the center.`) } : { rank: 5, text: () => tr(msg`${said()}: a piece out, ready to play.`) };
  }
  return null;
}

/** The game's best move to praise: the best kind, the first of it; never a move that cost a pawn or more, nor a moment. */
export function praiseOfGame(moves: GameMove[], moments: { ply: number }[]): Praise | null {
  let best: { rank: number; san: string; text: () => string } | null = null;
  for (const m of moves) {
    if (moments.some((x) => x.ply === m.ply)) continue;
    if (m.cost && (m.cost.drop >= 30 || m.cost.facts.length)) continue;
    const p = praiseOf(m);
    if (p && (!best || p.rank < best.rank)) best = { ...p, san: m.san };
  }
  return best && { san: best.san, text: best.text };
}
