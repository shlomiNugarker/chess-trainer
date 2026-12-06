import { useState, type CSSProperties } from 'react';
import { Chess, type Square } from 'chess.js';
import type { SquareHandlerArgs } from 'react-chessboard';

const SELECTED: CSSProperties = { background: 'rgba(95, 179, 107, 0.55)' };
const TARGET: CSSProperties = { background: 'radial-gradient(circle, rgba(0, 0, 0, 0.18) 24%, transparent 26%)' };
const CAPTURE: CSSProperties = { background: 'radial-gradient(circle, transparent 58%, rgba(0, 0, 0, 0.18) 60%)' };

/**
 * The king put on its own rook, as Lichess and Chess.com castle: the castling square, when that castling is legal
 * (null otherwise, and the move is what it is).
 */
export function castleTo(fen: string, from: string, to: string): string | null {
  try {
    const g = new Chess(fen, { skipValidation: true });
    const king = g.get(from as Square);
    const rook = g.get(to as Square);
    if (king?.type !== 'k' || rook?.type !== 'r' || rook.color !== king.color || from[1] !== to[1]) return null;
    const dest = `${to[0] > from[0] ? 'g' : 'c'}${from[1]}`;
    return g.moves({ square: from as Square, verbose: true }).some((m) => m.to === dest && /[kq]/.test(m.flags)) ? dest : null;
  } catch {
    return null;
  }
}

/**
 * Tap a piece, then tap where it goes — alongside drag & drop (easier on phones).
 * `canSelect(color)` says whose pieces may be picked; `onMove` is the same handler a drop uses.
 */
export function useClickToMove(
  fen: string,
  canSelect: (color: 'w' | 'b') => boolean,
  onMove: (from: string, to: string) => boolean,
) {
  // the selection belongs to one position: any move (drag, engine, undo) ends it
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null);
  const selected = selection?.fen === fen ? selection.square : null;
  const setSelected = (square: string | null) => setSelection(square ? { fen, square } : null);

  const onSquareClick = ({ piece, square }: SquareHandlerArgs) => {
    const own = piece && canSelect(piece.pieceType[0] as 'w' | 'b');
    if (selected && selected !== square) {
      if (onMove(selected, castleTo(fen, selected, square) ?? square)) return setSelected(null);
      return setSelected(own ? square : null); // illegal target: re-select another own piece, or drop the selection
    }
    setSelected(own && selected !== square ? square : null);
  };

  /**
   * Use as the board's drop handler. A drag that ends on its own square is really a tap
   * (a finger always moves a little), so it selects the piece instead of being a failed move.
   */
  const onDrop = (from: string, to: string | null) => {
    if (!to || to === from) {
      // only what stands there is read: Basics' positions often have no kings, which chess.js refuses to load
      const piece = new Chess(fen, { skipValidation: true }).get(from as Square);
      setSelected(piece && canSelect(piece.color) && selected !== from ? from : null);
      return false;
    }
    return onMove(from, castleTo(fen, from, to) ?? to);
  };

  const styles: Record<string, CSSProperties> = {};
  if (selected) {
    styles[selected] = SELECTED;
    try {
      for (const m of new Chess(fen, { skipValidation: true }).moves({ square: selected as Square, verbose: true })) {
        styles[m.to] = m.captured ? CAPTURE : TARGET;
      }
    } catch {
      /* stale selection — ignore */
    }
  }

  return { onSquareClick, onDrop, clickStyles: styles, selected, clearSelection: () => setSelected(null) };
}
