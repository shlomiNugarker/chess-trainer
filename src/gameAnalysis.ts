// Reviewing one game move by move: engine evaluation of every position, a label for every move (book, great, best,
// excellent, good, inaccuracy, mistake, miss, blunder), accuracy for both players, and where the game left the repertoire.
// The engine runs in the browser, so there is no daily limit. Pure logic (tested by scripts/check-review.ts),
// plus a small device-only cache so a reviewed game opens at once the next time.

import { Chess, type Move } from 'chess.js';
import { DROP, winPercent, type Analysis } from './engine.ts';
import { uciToSan } from './chessUtils.ts';
import { bookKey, followBook, pathTo, posKey, type Repertoire } from './repertoire.ts';

// side-to-move perspective; `second`: the score of the engine's second-best move, searched only where the move
// played was the engine's (to find a "great" move, the only good one); reviews stored before it have none
export type Eval = Pick<Analysis, 'cp' | 'mate' | 'bestMove' | 'pv'> & { second?: Pick<Analysis, 'cp' | 'mate'> };
export type MoveClass = 'book' | 'great' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';
export const MISTAKE_CLASSES: MoveClass[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];
/** The mistakes that are moments of the game, and that get a reason in words: not the inaccuracies. */
export const SERIOUS: MoveClass[] = ['mistake', 'miss', 'blunder'];

export type ParsedGame = {
  moves: Move[]; // verbose, in order
  fens: string[]; // fens[i] = the position before move i; fens[moves.length] = the final position
};

export function parseGame(pgn: string): ParsedGame | null {
  const c = new Chess();
  try {
    c.loadPgn(pgn);
  } catch {
    return null; // unusual PGN (custom start position, variant) — not reviewable
  }
  const moves = c.history({ verbose: true });
  // from a set-up position: its move numbers and sides are not those of a game from the start
  if (!moves.length || moves[0].before !== new Chess().fen()) return null;
  return { moves, fens: [moves[0].before, ...moves.map((m) => m.after)] };
}

/** Win% the mover lost with move i (0 if it held or improved), from the evals before and after it. */
export function dropOf(before: Pick<Eval, 'cp' | 'mate'>, after: Pick<Eval, 'cp' | 'mate'>): number {
  return Math.max(0, winPercent(before) - (100 - winPercent(after)));
}

/** Pawns (in centipawns) the mover gave away with the move, by the engine's score; 0 where either side has a mate. */
export function cpLossOf(before: Pick<Eval, 'cp' | 'mate'>, after: Pick<Eval, 'cp' | 'mate'>): number {
  if (before.cp === null || after.cp === null || before.mate !== null || after.mate !== null) return 0;
  return Math.max(0, before.cp + after.cp); // the after-score is the opponent's
}

/**
 * The app's thresholds (DROP): the engine's move (or one as good: within 0.5% and 0.3 pawns) is the best, within 2%
 * excellent, below DROP.inaccuracy good. In a game already decided the win% hardly moves, so a move that gives away
 * a lot of material there (2 pawns and a quarter of the score: an inaccuracy; 5 and half: a mistake) is still called
 * one, or hanging the queen at -8 would be "excellent". Great and miss need the moves around it: `buildReview` gives them.
 */
export function classify(drop: number, playedUci: string, bestUci: string, inBook: boolean, cpLoss = 0, cpBefore = 0): MoveClass {
  if (inBook) return 'book';
  if (playedUci === bestUci || (drop < 0.5 && cpLoss < 30)) return 'best';
  const byDrop: MoveClass = drop < 2 ? 'excellent' : drop < DROP.inaccuracy ? 'good' : drop >= DROP.blunder ? 'blunder' : drop >= DROP.mistake ? 'mistake' : 'inaccuracy';
  if (MISTAKE_CLASSES.includes(byDrop)) return byDrop;
  const size = Math.abs(cpBefore);
  if (cpLoss >= Math.max(500, size / 2)) return 'mistake';
  if (cpLoss >= Math.max(200, size / 4)) return 'inaccuracy';
  return byDrop;
}

/** Lichess's per-move accuracy from the win% lost (100 for a perfect move). */
export function moveAccuracy(drop: number): number {
  const a = 103.1668100711649 * Math.exp(-0.04354415386753951 * drop) - 3.166924740191411 + 1; // +1: engine noise
  return Math.max(0, Math.min(100, a));
}

/**
 * A player's accuracy for the game: the mean of the arithmetic and the harmonic mean of the per-move accuracies,
 * so one blunder weighs more than in a plain average (close to Lichess, which also weights by volatility).
 */
export function gameAccuracy(accs: number[]): number | null {
  if (!accs.length) return null;
  const mean = accs.reduce((s, a) => s + a, 0) / accs.length;
  const harmonic = accs.length / accs.reduce((s, a) => s + 1 / Math.max(a, 1), 0);
  return (mean + harmonic) / 2;
}

export type BookInfo = {
  repId: string;
  plies: number; // the first `plies` moves of the game are repertoire moves
  left: { ply: number; mine: boolean; expected: string[] } | null; // where the game left the lines (null: a line ended)
  lineMoves: string; // the repertoire line that follows the game longest (to open in Learn)
};

/** Past the longest line: a game that comes back to a known position later than that is not in the opening. */
const BOOK_PLIES = 50;

/** How far the game followed the user's repertoire for that color (the one it followed longest). */
export function bookInfo(sans: string[], color: 'w' | 'b', reps: Repertoire[]): BookInfo | null {
  const c = new Chess();
  const fens: string[] = [];
  try {
    for (const san of sans.slice(0, BOOK_PLIES)) {
      const before = c.fen();
      c.move(san);
      fens.push(before);
    }
  } catch {
    /* a game from a set-up position: its moves do not fit the start */
  }
  const start = sans.slice(0, fens.length);
  let best: BookInfo | null = null;
  for (const rep of reps.filter((r) => r.userColor === color)) {
    const f = followBook(start, fens, rep);
    if (!f || !f.plies || (best && f.plies <= best.plies)) continue;
    // the line that shares the longest start with the game; a game in another order of moves: the line it came to
    let lineMoves = rep.lines[0]?.moves ?? '';
    if (f.reordered) lineMoves = pathTo(rep, posKey(fens[f.left ? f.left.ply : f.plies - 1]))!.line;
    else {
      let shared = -1;
      for (const l of rep.lines) {
        const ls = l.moves.split(/\s+/);
        let k = 0;
        while (k < ls.length && k < sans.length && ls[k] === sans[k]) k++;
        if (k > shared) [shared, lineMoves] = [k, l.moves];
      }
    }
    best = { repId: rep.id, plies: f.plies, left: f.left, lineMoves };
  }
  return best;
}

export type ReviewedMove = {
  ply: number;
  san: string;
  uci: string;
  color: 'w' | 'b';
  cls: MoveClass;
  drop: number;
  cpLoss: number; // pawns given away, in centipawns (cpLossOf)
  best: string; // SAN of the engine's move in the position before (may equal san)
  bestUci: string;
  pv: string[]; // engine line from the position before, UCI
};

export type SideSummary = { accuracy: number | null; counts: Record<MoveClass, number> };

export type GameReviewResult = {
  moves: ReviewedMove[];
  white: number[]; // White's win% at every position (fens order), for the graph and the eval bar
  sides: Record<'w' | 'b', SideSummary>;
};

const emptyCounts = (): Record<MoveClass, number> => ({ book: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 });

/** The engine's move, and the only good one: its second-best loses DROP.mistake or more, in a game not yet decided. */
export const isGreat = (before: Eval) =>
  !!before.second && winPercent(before) >= 10 && winPercent(before) <= 90 && winPercent(before) - winPercent(before.second) >= DROP.mistake;

/** A miss: the opponent's move before lost DROP.mistake or more, and this one gives back at least half of it. */
export const isMiss = (drop: number, opponentDrop: number | undefined) => opponentDrop !== undefined && opponentDrop >= DROP.mistake && drop >= opponentDrop / 2;

/** Labels and summary from the evals (one per position; missing ones — still being analyzed — are skipped). */
export function buildReview(game: ParsedGame, evals: (Eval | undefined)[], bookPlies: number): GameReviewResult {
  const white = game.fens.map((fen, i) => {
    const e = evals[i];
    if (!e) return NaN;
    const w = winPercent(e);
    return fen.split(' ')[1] === 'w' ? w : 100 - w;
  });
  const moves: ReviewedMove[] = [];
  const accs: Record<'w' | 'b', number[]> = { w: [], b: [] };
  const sides: GameReviewResult['sides'] = {
    w: { accuracy: null, counts: emptyCounts() },
    b: { accuracy: null, counts: emptyCounts() },
  };
  game.moves.forEach((m, i) => {
    const before = evals[i];
    const after = evals[i + 1];
    if (!before || !after) return;
    const uci = m.from + m.to + (m.promotion ?? '');
    const drop = dropOf(before, after);
    const cpLoss = cpLossOf(before, after);
    let cls = classify(drop, uci, before.bestMove, i < bookPlies, cpLoss, before.cp ?? 0);
    const opponentDrop = i > 0 && evals[i - 1] ? dropOf(evals[i - 1]!, before) : undefined;
    if (MISTAKE_CLASSES.includes(cls) && isMiss(drop, opponentDrop)) cls = 'miss';
    else if (cls === 'best' && uci === before.bestMove && isGreat(before)) cls = 'great';
    moves.push({ ply: i, san: m.san, uci, color: m.color, cls, drop, cpLoss, best: uciToSan(m.before, before.bestMove), bestUci: before.bestMove, pv: before.pv });
    sides[m.color].counts[cls]++;
    accs[m.color].push(cls === 'book' ? 100 : moveAccuracy(drop));
  });
  sides.w.accuracy = gameAccuracy(accs.w);
  sides.b.accuracy = gameAccuracy(accs.b);
  return { moves, white, sides };
}

/** A start from the repertoire shorter than that is no moment of its own: every game has one or two such moves. */
const BOOK_MOMENT = 4;

/**
 * The moments of a game worth stopping at, by both sides, in order (the plies of the moves): where it left the repertoire,
 * every mistake, miss and blunder, every great move, and the last move. Inaccuracies are left out. `total`: the number
 * of moves of the game; while it is still analyzed, the moments known so far.
 */
export function momentsOf(moves: ReviewedMove[], bookPlies: number, total: number): number[] {
  return moves
    .filter((m) => m.cls === 'great' || SERIOUS.includes(m.cls) || (bookPlies >= BOOK_MOMENT && m.ply === bookPlies - 1) || m.ply === total - 1)
    .map((m) => m.ply);
}

/**
 * Evaluates every position: a pass over the whole game first (so the review fills in fast), then a deeper look
 * at both sides of every move that seems to lose DROP.inaccuracy or more. Searches are by depth, not by time: a fresh
 * single-threaded engine given the same positions in the same order then always returns the same evals, so the
 * same game always gets the same review (by time, results moved with how busy the device was). In the browser
 * depth 14 takes ~0.1s a position and depth 16 ~0.4s on a desktop.
 * `onUpdate` gets the evals so far after every position, and the progress in percent (`done` of `total` = 100), which
 * only goes up across the three passes.
 */
export async function analyzePositions(
  engine: { analyze: (fen: string, go: string, lines?: number) => Promise<Analysis>; newGame?: () => Promise<unknown> },
  game: ParsedGame,
  opts: {
    depth?: number;
    refineDepth?: number;
    great?: boolean; // also search the second-best move where the engine's move was played (the game review; not My review)
    onUpdate?: (evals: (Eval | undefined)[], done: number, total: number) => void;
    cancelled?: () => boolean;
  } = {},
): Promise<(Eval | undefined)[] | null> {
  // what the engine remembers from another game would change the results
  await engine.newGame?.();
  const depth = opts.depth ?? 14;
  const refineDepth = opts.refineDepth ?? 16;
  const evals: (Eval | undefined)[] = new Array(game.fens.length).fill(undefined);
  const trim = (a: Analysis): Eval => ({ cp: a.cp, mate: a.mate, bestMove: a.bestMove, pv: a.pv.slice(0, 8) });
  const total = game.fens.length;
  // One progress for the three passes, weighed by what a search costs (a deeper one ~4 times a first-pass one, a
  // second-best one ~2 times). A pass not started yet is estimated until its size is known; the percent never goes
  // back (it waits instead when a pass turns out bigger than its estimate).
  const REFINE = 4;
  const SECOND = 2;
  let refineUnits = total * 0.3 * REFINE;
  let secondUnits = opts.great ? total * 0.25 * SECOND : 0;
  let shown = 0;
  const report = (units: number) => {
    shown = Math.max(shown, Math.min(100, Math.floor((units / (total + refineUnits + secondUnits)) * 100)));
    opts.onUpdate?.([...evals], shown, 100);
  };
  for (let i = 0; i < total; i++) {
    if (opts.cancelled?.()) return null;
    evals[i] = trim(await engine.analyze(game.fens[i], `depth ${depth}`));
    report(i + 1);
  }
  const suspects = game.moves.map((_, i) => i).filter((i) => dropOf(evals[i]!, evals[i + 1]!) >= DROP.inaccuracy);
  // a position between two suspects in a row is searched once
  const refine = [...new Set(suspects.flatMap((i) => [i, i + 1]))];
  refineUnits = refine.length * REFINE;
  for (const [j, k] of refine.entries()) {
    if (opts.cancelled?.()) return null;
    evals[k] = trim(await engine.analyze(game.fens[k], `depth ${refineDepth}`));
    report(total + (j + 1) * REFINE);
  }
  if (opts.great) {
    // the second-best move, only where the engine's own move was played and the game is not decided yet
    const engineMoves = game.moves
      .map((_, i) => i)
      .filter((i) => {
        const m = game.moves[i];
        const w = winPercent(evals[i]!);
        return m.from + m.to + (m.promotion ?? '') === evals[i]!.bestMove && w >= 10 && w <= 90;
      });
    secondUnits = engineMoves.length * SECOND;
    for (const [k, i] of engineMoves.entries()) {
      if (opts.cancelled?.()) return null;
      const second = (await engine.analyze(game.fens[i], `depth ${depth}`, 2)).lines?.[1];
      if (second) evals[i] = { ...evals[i]!, second: { cp: second.cp, mate: second.mate } };
      report(total + refineUnits + (k + 1) * SECOND);
    }
  }
  return evals;
}

// ---- device-only cache (listed as local in syncMerge.ts: it can be large and is cheap to rebuild) ----

const KEY = 'chess-trainer:game-reviews';
const VERSION = 3; // bump when the analysis changes; 2: searches by depth (stable), not by time; 3: a clean engine for every game
const MAX = 40;
type Store = { v: number; games: Record<string, { evals: Eval[]; at: number }> };

function readStore(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Store | null;
    // its games a map (anything else, a damaged copy, starts over: they are cheap to rebuild)
    return s?.v === VERSION && s.games && typeof s.games === 'object' && !Array.isArray(s.games) ? s : { v: VERSION, games: {} };
  } catch {
    return { v: VERSION, games: {} };
  }
}

const accuracies = new Map<string, number | null>(); // storedAccuracy's, per game

export function loadReview(url: string): Eval[] | undefined {
  const evals = readStore().games[url]?.evals;
  return Array.isArray(evals) ? evals : undefined;
}

export function saveReview(url: string, evals: Eval[]) {
  for (const k of accuracies.keys()) if (k.startsWith(`${url}|`)) accuracies.delete(k);
  const s = readStore();
  s.games[url] = { evals, at: Date.now() };
  const urls = Object.keys(s.games);
  if (urls.length > MAX) for (const u of urls.sort((a, b) => (s.games[a]?.at ?? 0) - (s.games[b]?.at ?? 0)).slice(0, urls.length - MAX)) delete s.games[u];
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or unavailable — the review still works, it just is not kept */
  }
}

export const isReviewed = (url: string) => !!readStore().games[url];

/** Every stored review, read once (for the accuracy-over-time chart). */
export const storedReviews = (): Record<string, Eval[]> =>
  Object.fromEntries(Object.entries(readStore().games).filter(([, g]) => Array.isArray(g?.evals)).map(([url, g]) => [url, g.evals]));

/** The user's accuracy in a stored review, or null if there is none (or it does not fit the game). */
export function storedAccuracy(game: { url?: string; pgn: string; color: 'w' | 'b' }, evals: Eval[] | undefined, reps: Repertoire[]): number | null {
  if (!evals) return null;
  // parsing the game and walking the openings is slow: once per game (a new review of it clears it, see saveReview)
  const key = `${game.url ?? game.pgn}|${game.color}|${evals.length}|${reps.map(bookKey).join(',')}`;
  if (accuracies.has(key)) return accuracies.get(key)!;
  const g = parseGame(game.pgn);
  let acc: number | null = null;
  if (g && evals.length === g.fens.length) {
    const book = bookInfo(g.moves.map((m) => m.san), game.color, reps);
    acc = buildReview(g, evals, book?.plies ?? 0).sides[game.color].accuracy;
  }
  accuracies.set(key, acc);
  return acc;
}
