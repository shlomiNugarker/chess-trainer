import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Engine, type Analysis } from './engine';

/** Every live search in the game review: the depth of the review's first pass, so a move gets the same verdict. */
export const LIVE_DEPTH = 14;
/** How many of the engine's best moves the review shows for a position. */
export const LIVE_LINES = 3;

/** A move of a variation tried from a position of the reviewed game. */
export type XMove = { san: string; uci: string; from: string; to: string; fen: string; by: 'user' | 'engine' };

/**
 * Moves tried from position `from` of the game (whose FEN is `fen`); the first `at` of them are on the board
 * (0 = the game's own position). One line, not a tree: a move after stepping back cuts what came after it.
 * Never saved. `retry`: the user looks for a better move than the game's, and the engine does not answer.
 */
export type Explore = { from: number; fen: string; moves: XMove[]; at: number; retry?: boolean };

/** The move from `from` to `to` in `fen` (a pawn promotes to a queen, as everywhere in the app), or null if illegal. */
export function moveOf(fen: string, from: string, to: string, promotion = 'q', by: XMove['by'] = 'user'): XMove | null {
  try {
    const c = new Chess(fen);
    const m = c.move({ from, to, promotion });
    return { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), from: m.from, to: m.to, fen: c.fen(), by };
  } catch {
    return null;
  }
}

/** The engine's move in UCI ("e7e8q") as a move of `fen`. */
export const engineMove = (fen: string, uci: string) => moveOf(fen, uci.slice(0, 2), uci.slice(2, 4), uci[4] ?? 'q', 'engine');

/**
 * The review's live engine: searches every position in `wanted` (the best LIVE_LINES moves, at LIVE_DEPTH) and keeps
 * the results by FEN. A search that is no longer wanted (the user stepped on) is dropped. The engine starts the first
 * time something is wanted and stops when the review closes.
 */
export function useLiveAnalysis(wanted: string[]): Record<string, Analysis> {
  const engine = useRef<Engine | null>(null);
  const pending = useRef(new Set<string>());
  const [found, setFound] = useState<Record<string, Analysis>>({});
  const need = wanted.filter((f, i) => !(f in found) && wanted.indexOf(f) === i).join('|');

  useEffect(() => () => engine.current?.terminate(), []);
  useEffect(() => {
    if (!need) return;
    const fens = need.split('|');
    engine.current ??= new Engine();
    const e = engine.current;
    if ([...pending.current].some((f) => !fens.includes(f))) {
      e.cancel(); // its promises never settle: the positions still wanted are asked for again below
      pending.current.clear();
    }
    for (const fen of fens) {
      if (pending.current.has(fen)) continue;
      pending.current.add(fen);
      void e.analyze(fen, `depth ${LIVE_DEPTH}`, LIVE_LINES).then((a) => {
        pending.current.delete(fen);
        setFound((x) => ({ ...x, [fen]: a }));
      });
    }
  }, [need]);

  return found;
}
