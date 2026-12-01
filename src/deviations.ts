// Where the user's real games leave the repertoire: the opponent plays a move the lines don't answer, or the
// user plays something else than the line. Pure (tested by scripts/check-review.ts).

import { Chess } from 'chess.js';
import { bookKey, buildBook, moveLabel, posKey, type Repertoire } from './repertoire.ts';
import type { GameSummary } from './chesscom.ts';

export type OpponentDeviation = {
  repId: string;
  prefix: string[]; // SAN from the start, ending with the opponent's new move
  label: string; // that move, e.g. "2.Bc4"
  count: number;
  lastUrl: string;
};

export type UserDeviation = {
  repId: string;
  fen: string; // position where the user had to play the line's move
  prefix: string[]; // SAN before the user's move
  played: string;
  expected: string[]; // the line's move(s)
  label: string; // the line's move label, e.g. "3.e3"
  count: number;
  lastUrl: string;
};

const RECENT_GAMES = 400; // the most recent; enough for a picture and fast to parse
const MAX_PLIES = 30;

/** Walks one game through one repertoire's book. */
function walk(sans: string[], rep: Repertoire, book: ReturnType<typeof buildBook>) {
  const c = new Chess();
  for (let i = 0; i < sans.length && i < MAX_PLIES; i++) {
    const fen = c.fen();
    const moves = book.get(posKey(fen));
    if (!moves?.length) return { depth: i, dev: null }; // the line ended here: nothing to report
    if (!moves.includes(sans[i])) {
      return { depth: i, dev: { ply: i, fen, mine: c.turn() === rep.userColor, expected: moves } };
    }
    c.move(sans[i]);
  }
  return { depth: sans.length, dev: null };
}

/** Where one game left the repertoire it followed longest (null: it did not, or it is another opening). */
type GameDev = { repId: string; prefix: string[]; played: string; fen: string; mine: boolean; expected: string[]; ply: number } | null;
// per game and set of lines: a game is parsed and walked once, not again every time the list is shown
const seen = new Map<string, GameDev>();

function gameDev(g: GameSummary, reps: Repertoire[], key: string): GameDev {
  const id = `${g.url}|${key}`;
  if (seen.has(id)) return seen.get(id)!;
  const dev = walkGame(g, reps);
  seen.set(id, dev);
  return dev;
}

function walkGame(g: GameSummary, reps: Repertoire[]): GameDev {
  const own = reps.filter((r) => r.userColor === g.color);
  if (!own.length) return null;
  let sans: string[];
  try {
    const c = new Chess();
    c.loadPgn(g.pgn);
    sans = c.history();
  } catch {
    return null;
  }
  // the repertoire this game followed longest is the one it belongs to
  let best: { rep: Repertoire; res: ReturnType<typeof walk> } | null = null;
  for (const rep of own) {
    const res = walk(sans, rep, buildBook(rep));
    if (!best || res.depth > best.res.depth) best = { rep, res };
  }
  const dev = best?.res.dev;
  // a different first move (1.c4 against a 1.d4 repertoire, or the user's own 1...e5 instead of the
  // Caro-Kann's 1...c6) is another opening, not a branch
  if (!best || !dev || dev.ply === 0 || (dev.mine && dev.ply === 1)) return null;
  return { repId: best.rep.id, prefix: sans.slice(0, dev.ply), played: sans[dev.ply], fen: dev.fen, mine: dev.mine, expected: dev.expected, ply: dev.ply };
}

type Deviations = { opp: OpponentDeviation[]; mine: UserDeviation[] };

function collect(games: GameSummary[], devs: GameDev[]): Deviations {
  const opp = new Map<string, OpponentDeviation>();
  const mine = new Map<string, UserDeviation>();
  games.forEach((g, i) => {
    const d = devs[i];
    if (!d) return;
    const key = `${d.repId}|${posKey(d.fen)}|${d.played}`;
    if (d.mine) {
      const x = mine.get(key);
      if (x) {
        x.count++;
        x.lastUrl = g.url;
      } else {
        mine.set(key, { repId: d.repId, fen: d.fen, prefix: d.prefix, played: d.played, expected: d.expected, label: moveLabel(d.ply, d.expected[0]), count: 1, lastUrl: g.url });
      }
    } else {
      const x = opp.get(key);
      if (x) {
        x.count++;
        x.lastUrl = g.url;
      } else {
        opp.set(key, { repId: d.repId, prefix: [...d.prefix, d.played], label: moveLabel(d.ply, d.played), count: 1, lastUrl: g.url });
      }
    }
  });
  const byCount = <T extends { count: number }>(m: Map<string, T>) => [...m.values()].sort((a, b) => b.count - a.count);
  return { opp: byCount(opp), mine: byCount(mine) };
}

const keyOf = (reps: Repertoire[]) => reps.map(bookKey).join(',');

export function findDeviations(games: GameSummary[], reps: Repertoire[]): Deviations {
  const recent = games.slice(-RECENT_GAMES);
  const key = keyOf(reps);
  return collect(recent, recent.map((g) => gameDev(g, reps, key)));
}

/** findDeviations, at once when every game was walked before; null when some still need it (then use the chunked one). */
export function knownDeviations(games: GameSummary[], reps: Repertoire[]): Deviations | null {
  const recent = games.slice(-RECENT_GAMES);
  const key = keyOf(reps);
  return recent.every((g) => seen.has(`${g.url}|${key}`)) ? findDeviations(games, reps) : null;
}

/** findDeviations in small slices, giving the page back between them so it never freezes; null when cancelled. */
export async function findDeviationsChunked(games: GameSummary[], reps: Repertoire[], cancelled: () => boolean): Promise<Deviations | null> {
  const recent = games.slice(-RECENT_GAMES);
  const key = keyOf(reps);
  const devs: GameDev[] = [];
  let t = performance.now();
  for (const g of recent) {
    if (performance.now() - t > 12) {
      await new Promise((r) => setTimeout(r, 0));
      if (cancelled()) return null;
      t = performance.now();
    }
    devs.push(gameDev(g, reps, key));
  }
  return collect(recent, devs);
}

/** "1.e4 c6 2.Bc4" for a SAN list from the start. */
export function movesText(sans: string[]): string {
  return sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s)).join(' ');
}
