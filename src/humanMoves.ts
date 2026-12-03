// What players at the user's level play in the book's positions (humanMovesCore.ts): the file, loaded once when
// training starts and kept for offline (public/sw.js), and the band of the user. Without the file the opponent picks
// among the book's replies alike, as before.

import { BANDS, HUMAN_MOVES_FILE, bandOf, type Band, type HumanMoves } from './humanMovesCore';
import { loadStats } from './puzzleData';
import { readStored } from './storage';

export const HUMAN_MOVES_URL = '/' + HUMAN_MOVES_FILE;

let data: HumanMoves | null = null;
let loading: Promise<HumanMoves | null> | null = null;

/** Starts loading the file (once); resolves to null when it is not there (not built yet, or offline on a first visit). */
export function loadHumanMoves(): Promise<HumanMoves | null> {
  loading ??= fetch(HUMAN_MOVES_URL)
    .then((r) => (r.ok ? (r.json() as Promise<HumanMoves>) : null))
    .catch(() => null)
    .then((d) => (data = d));
  return loading;
}

/** The data, if it is here already (the opponent never waits for it). */
export const humanMoves = () => data;

/** The opponents' level: chosen in Play's options, or from the puzzle rating (players near it), or the lower band. */
export type BandChoice = 'auto' | Band;
export function userBand(): Band {
  const chosen = readStored<BandChoice>('opponent-band', 'auto');
  if (chosen !== 'auto' && (BANDS as readonly string[]).includes(chosen)) return chosen;
  const s = loadStats();
  return s.played >= 10 ? bandOf(s.rating) : 'low';
}
