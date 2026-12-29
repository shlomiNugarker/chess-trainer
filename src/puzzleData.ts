// Puzzles from the Lichess puzzle database (CC0), bundled as public/puzzles-v5.json by scripts/build-puzzles.py.
// Lichess format: `fen` is the position BEFORE the opponent's move; moves[0] is that move, then the solver and
// the opponent alternate. The solver plays the side to move after moves[0].

import { Chess } from 'chess.js';
import { readStored } from './storage';
import { START_RATING, basicsStart } from './puzzleStart';
import { tr, trKey } from './i18n';

export type Puzzle = {
  id: string;
  fen: string;
  moves: string[]; // UCI
  rating: number;
  themes: string[];
  openings: string[]; // the repertoires whose games reach it ('london', 'caro', ...); may be empty
};

/** 'theme': a theme chosen in the picker (THEME_GROUPS); 'rush': three minutes, three mistakes (rushStart, rushNext). */
export type PuzzleMode = 'level' | 'openings' | 'mates' | 'theme' | 'rush';

export const PUZZLES_URL = `${import.meta.env.BASE_URL}puzzles-v5.json`;

let cache: Promise<Puzzle[]> | null = null;

/** Loads the puzzle set once (the service worker keeps it for offline use). */
export function loadPuzzles(): Promise<Puzzle[]> {
  cache ??= fetch(PUZZLES_URL)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<[string, string, string, number, string, string][]>;
    })
    .then((rows) => rows.map(([id, fen, moves, rating, themes, opening]) => ({ id, fen, moves: moves.split(' '), rating, themes: themes ? themes.split(' ') : [], openings: opening ? opening.split(' ') : [] })))
    .catch((e) => {
      cache = null; // let a later visit try again
      throw e;
    });
  return cache;
}

// ---- the solver's progress (localStorage) ----

/** themes: per theme of the picker, [tried, solved] (the weakest one is offered); rush: the best score, and today's. */
export type PuzzleStats = {
  rating: number;
  played: number;
  solved: number;
  streak: number;
  best: number;
  seen: string[];
  themes?: Record<string, [number, number]>;
  rush?: { best: number; day: string; today: number };
};

const KEY = 'chess-trainer:puzzles';
export { START_RATING };
const MAX_SEEN = 2000;

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

export function loadStats(): PuzzleStats {
  const start = basicsStart(Object.keys(readStored<Record<string, unknown>>('basics', {})), readStored<string>('welcome-answer', '') === 'beginner');
  const s = { ...readStored<Partial<PuzzleStats>>('puzzles', {}) } as Record<string, unknown>;
  // only what this app writes: a stored rating that is not a number (a sync, a restore) showed "Rating x" and chose the
  // puzzles at 500; the counts are counts, seen a list of ids
  const rating = typeof s.rating === 'number' && Number.isFinite(s.rating) ? Math.min(3500, Math.max(100, s.rating)) : start;
  const seen = Array.isArray(s.seen) ? s.seen.filter((x): x is string => typeof x === 'string') : [];
  return { ...(s as Partial<PuzzleStats>), rating, played: count(s.played), solved: count(s.solved), streak: count(s.streak), best: count(s.best), seen };
}

function saveStats(s: PuzzleStats) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable — ignore */
  }
}

/** Elo update against the puzzle's rating. Returns the new stats and the rating change. */
/**
 * score: 1 solved, 0.5 solved with a hint (like a draw), 0 failed. A puzzle solved with a hint never lowers the rating
 * (half of an easy one is below what is expected, but "Solved" and a lower rating read as a mistake of the app): it
 * raises it less than a clean solve, or leaves it.
 * rated: false for a newcomer's first puzzle: it counts as played, the rating stays.
 */
export function recordResult(p: Puzzle, score: number, rated = true): { stats: PuzzleStats; delta: number } {
  const s = loadStats();
  const solved = score === 1;
  const k = s.played < 30 ? 32 : 16; // move fast while the level is still unknown
  const expected = 1 / (1 + 10 ** ((p.rating - s.rating) / 400));
  const raw = Math.round(k * (score - expected));
  const delta = !rated || (score > 0 && raw < 0) ? 0 : raw;
  const streak = solved ? s.streak + 1 : 0;
  const stats: PuzzleStats = {
    rating: Math.max(400, s.rating + delta),
    played: s.played + 1,
    solved: s.solved + (solved ? 1 : 0),
    streak,
    best: Math.max(s.best, streak),
    seen: [...s.seen.filter((id) => id !== p.id), p.id].slice(-MAX_SEEN),
    themes: countThemes(s.themes, p, score > 0),
    ...(s.rush && { rush: s.rush }),
  };
  saveStats(stats);
  return { stats, delta };
}

/** Marks a puzzle as seen without rating it (e.g. skipped before trying). */
export function markSeen(id: string) {
  const s = loadStats();
  if (!s.seen.includes(id)) saveStats({ ...s, seen: [...s.seen, id].slice(-MAX_SEEN) });
}

const isMate = (p: Puzzle) => p.themes.some((t) => t.startsWith('mate') || t.endsWith('Mate'));

// ---- themes ----

/** The theme picker: groups of themes, each with enough puzzles at every level (scripts/build-puzzles.py THEME_PICKER). */
export const THEME_GROUPS: { id: string; label: string; themes: string[] }[] = [
  { id: 'tactics', label: trKey('Tactics'), themes: ['fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'deflection', 'sacrifice'] },
  { id: 'mates', label: trKey('Mates'), themes: ['mate', 'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate'] },
  { id: 'endgames', label: trKey('Endgames'), themes: ['endgame'] },
  { id: 'defense', label: trKey('Defense'), themes: ['defensiveMove'] },
];
const PICKER = THEME_GROUPS.flatMap((g) => g.themes);

/** A puzzle has the theme ("mate": any mate). */
export const hasTheme = (p: Puzzle, theme: string) => (theme === 'mate' ? isMate(p) : p.themes.includes(theme));

/** The tries and solves of the picker's themes, with one more puzzle counted. */
function countThemes(was: PuzzleStats['themes'], p: Puzzle, solved: boolean): PuzzleStats['themes'] {
  const out = { ...(was ?? {}) };
  for (const t of PICKER)
    if (hasTheme(p, t)) {
      const [tried, ok] = out[t] ?? [0, 0];
      out[t] = [tried + 1, ok + (solved ? 1 : 0)];
    }
  return out;
}

/** The theme the user solves least often, among those tried at least `min` times (the broad "any mate" aside). */
export function weakestTheme(s: PuzzleStats, min = 5): { theme: string; tried: number; solved: number } | null {
  // a theme never missed is not weak: with every one at 100%, there is nothing to recommend
  const tried = Object.entries(s.themes ?? {}).filter(([t, [n, ok]]) => t !== 'mate' && n >= min && ok < n);
  if (!tried.length) return null;
  const [theme, [n, ok]] = tried.sort(([, [a, x]], [, [b, y]]) => x / a - y / b)[0];
  return { theme, tried: n, solved: ok };
}

// ---- the rush: three minutes, three mistakes, each solve a little harder ----

export const RUSH_SECONDS = 180;
export const RUSH_STRIKES = 3;
/** The first puzzle of a rush: easy for the user. */
export const rushStart = (rating: number) => Math.max(400, rating - 600);
/** After each one solved: a little harder. */
export const rushNext = (target: number) => target + 60;

/** The rush's next puzzle: not used in this rush, as near the target as there is. */
export function pickRush(all: Puzzle[], target: number, used: Set<string>): Puzzle | undefined {
  const pool = all.filter((p) => !used.has(p.id));
  for (const width of [50, 100, 200]) {
    const near = pool.filter((p) => Math.abs(p.rating - target) <= width);
    if (near.length) return near[Math.floor(Math.random() * near.length)];
  }
  return [...pool].sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target))[0];
}

/** A rush ended: the best score and today's. */
export function recordRush(score: number, day: string): PuzzleStats {
  const s = loadStats();
  const today = s.rush?.day === day ? Math.max(s.rush.today, score) : score;
  const stats = { ...s, rush: { best: Math.max(s.rush?.best ?? 0, score), day, today } };
  saveStats(stats);
  return stats;
}

/**
 * The next puzzle for this mode: unseen, as close to the solver's rating as possible, with some variety.
 * `mine` — the repertoires the user plays (not hidden): "from my openings" takes puzzles from those only, where the
 * user solves for the side they play in that opening (a London puzzle as White, not as Black).
 */
export function pickNext(
  all: Puzzle[],
  mode: PuzzleMode,
  rating: number,
  seen: string[],
  mine: { id: string; userColor: 'w' | 'b' }[],
  exclude?: string,
  theme?: string,
): Puzzle | undefined {
  const done = new Set(seen);
  if (exclude) done.add(exclude);
  const fromMine = (p: Puzzle) => mine.some((r) => p.openings.includes(r.id) && r.userColor === solverColor(p));
  const fits = (p: Puzzle) =>
    mode === 'level' || mode === 'rush' || (mode === 'openings' ? fromMine(p) : mode === 'theme' && theme ? hasTheme(p, theme) : isMate(p));
  let pool = all.filter((p) => !done.has(p.id) && fits(p));
  // everything here was seen: start the round again (but not the same puzzle twice in a row)
  if (!pool.length) pool = all.filter((p) => p.id !== exclude && fits(p));
  if (!pool.length) pool = all.filter((p) => p.id !== exclude && p.openings.length); // none of my openings has puzzles
  for (const width of [100, 200, 350]) {
    const near = pool.filter((p) => Math.abs(p.rating - rating) <= width);
    if (near.length >= 3 || (width === 350 && near.length)) return near[Math.floor(Math.random() * near.length)];
  }
  return [...pool].sort((a, b) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating))[0];
}

// ---- solving ----

/** The solver plays the side to move after the opponent's first move. */
export function solverColor(p: Puzzle): 'w' | 'b' {
  return p.fen.split(' ')[1] === 'w' ? 'b' : 'w';
}

/**
 * Is the solver's move right at this ply? The solution's move, or any move that gives mate (as on Lichess).
 * `uci` is from+to only: the board always promotes to a queen, so a promotion counts by its squares
 * (the solution's own piece is then played).
 */
export function isCorrect(p: Puzzle, ply: number, fenBefore: string, uci: string): boolean {
  if (uci.slice(0, 4) === p.moves[ply].slice(0, 4)) return true;
  try {
    const g = new Chess(fenBefore);
    g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' });
    return g.isCheckmate();
  } catch {
    return false;
  }
}

/** Plays a UCI move on a FEN; returns the new FEN and the SAN. */
export function applyUci(fen: string, uci: string) {
  const g = new Chess(fen);
  const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { fen: g.fen(), san: m.san };
}

// ---- theme names ----

const THEME_NAMES: Record<string, string> = {
  fork: trKey('Fork'),
  pin: trKey('Pin'),
  skewer: trKey('Skewer'),
  discoveredAttack: trKey('Discovered attack'),
  doubleCheck: trKey('Double check'),
  hangingPiece: trKey('Hanging piece'),
  sacrifice: trKey('Sacrifice'),
  deflection: trKey('Deflection'),
  attraction: trKey('Attraction'),
  backRankMate: trKey('Back-rank mate'),
  smotheredMate: trKey('Smothered mate'),
  mateIn1: trKey('Mate in 1'),
  mateIn2: trKey('Mate in 2'),
  mateIn3: trKey('Mate in 3'),
  promotion: trKey('Promotion'),
  advancedPawn: trKey('Advanced pawn'),
  trappedPiece: trKey('Trapped piece'),
  kingsideAttack: trKey('Kingside attack'),
  exposedKing: trKey('Exposed king'),
  capturingDefender: trKey('Capturing the defender'),
  clearance: trKey('Clearance'),
  interference: trKey('Interference'),
  intermezzo: trKey('Intermezzo'),
  xRayAttack: trKey('X-ray attack'),
  quietMove: trKey('Quiet move'),
  defensiveMove: trKey('Defensive move'),
  zugzwang: trKey('Zugzwang'),
  endgame: trKey('Endgame'),
};

/** A theme's name ("mate": any mate). */
export const themeLabel = (t: string) => (t === 'mate' ? tr('Any mate') : tr(THEME_NAMES[t] ?? t));

/** Named themes of a puzzle, most specific first ("Mate in 2" rather than "Mate"). */
export function themeNames(p: Puzzle, chosen?: string): string[] {
  // THEME_NAMES lists the specific tactics first and the broad labels (endgame...) last; the theme the user chose
  // comes first, or the three shown could leave it out (a back-rank mate that is also a pin, a deflection...)
  return Object.keys(THEME_NAMES)
    .filter((t) => p.themes.includes(t))
    .sort((a, b) => Number(b === chosen) - Number(a === chosen))
    .slice(0, 3)
    .map((t) => tr(THEME_NAMES[t]));
}
