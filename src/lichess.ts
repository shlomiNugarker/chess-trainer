// Lichess public API (https://lichess.org/api#tag/Games/operation/apiGamesUser). No auth, CORS-enabled.
// The games come as a stream (one JSON object per line, newest first) at about 20 a second, so a long history is
// slow the first time: the games already loaded are kept in the browser's Cache Storage, and the next load asks
// only for the games played since.

import { msg, tr } from './i18n.ts';
import { ChessComError as GamesError, countMoves, UNKNOWN, type GameSummary, type Result, type TimeClass } from './chesscom.ts';

type Player = { user?: { name: string; id: string }; rating?: number; aiLevel?: number; analysis?: { accuracy?: number } };
export type LichessGame = {
  id: string;
  rated: boolean;
  variant: string;
  speed: string;
  createdAt: number;
  lastMoveAt: number;
  status: string;
  winner?: 'white' | 'black';
  players: { white: Player; black: Player };
  opening?: { eco: string; name: string };
  pgn?: string;
};

const SITE = 'https://lichess.org';
/** How many games are read the first time: under half a minute at Lichess's pace (later loads add the new ones). */
export const FIRST_LOAD = 500;
/** As on Chess.com: enough for every statistic. */
const MAX_KEPT = 5000;

export class NoSuchUser extends GamesError {}
const noSuchUser = () => new NoSuchUser(() => tr('No Lichess user with this name.'));

const SPEEDS: Record<string, TimeClass> = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'rapid', correspondence: 'daily' };
const NOT_PLAYED = new Set(['created', 'started', 'aborted', 'noStart', 'unknownFinish']);
/** Lichess's endings in the words the review already knows (the Chess.com codes of reasonLabel). */
const ENDINGS: Record<string, string> = { mate: 'checkmated', resign: 'resigned', outoftime: 'timeout', timeout: 'abandoned', stalemate: 'stalemate', insufficientMaterialClaim: 'insufficient' };

/**
 * "Queen's Gambit Declined: Slav, Exchange" -> "Queens Gambit Declined Slav Exchange": the way Chess.com writes the
 * names, so matchRepertoire and the opening table work the same for both sites.
 */
export function chesscomStyle(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // Grünfeld -> Grunfeld, Réti -> Reti
    .replace(/['’]/g, '')
    .replace(/[-:,]/g, ' ')
    .replace(/^Owen Defense/, 'Owens Defense')
    .replace(/\s+/g, ' ')
    .trim();
}

export function summarizeLichess(g: LichessGame, username: string): GameSummary | null {
  if (g.variant !== 'standard' || !g.pgn || NOT_PLAYED.has(g.status)) return null;
  const color = g.players.white.user?.id === username.toLowerCase() ? 'w' : 'b';
  const me = color === 'w' ? g.players.white : g.players.black;
  const opp = color === 'w' ? g.players.black : g.players.white;
  const result: Result = !g.winner ? 'draw' : (g.winner === 'white') === (color === 'w') ? 'win' : 'loss';
  const full = g.opening ? chesscomStyle(g.opening.name) : UNKNOWN;
  const family = !g.opening ? UNKNOWN : /London System/.test(full) ? 'London System' : chesscomStyle(g.opening.name.split(':')[0]);
  const ending = ENDINGS[g.status] ?? g.status;
  return {
    url: `${SITE}/${g.id}`,
    endTime: g.lastMoveAt,
    timeClass: SPEEDS[g.speed] ?? 'blitz',
    rated: g.rated,
    color,
    result,
    // as on Chess.com: how the loser lost, or how the draw came
    reason: ending,
    opponent: opp.user?.name ?? (opp.aiLevel ? `Stockfish ${opp.aiLevel}` : '?'),
    opponentRating: opp.rating ?? 0,
    myRating: me.rating ?? 0,
    opening: family,
    openingFull: full,
    moveCount: countMoves(g.pgn),
    pgn: g.pgn,
    accuracy: me.analysis?.accuracy,
  };
}

/** The request did not get through (not an answer that says no). */
class NoAnswer extends GamesError {}

/** A connection that gives nothing for this long has stalled (a phone changing networks): it is dropped and asked again. */
const STALL_MS = 30_000;

/** One request's own stop: when `signal` stops, or after STALL_MS with no sign of life (`alive` starts the time again). */
function watch(signal: AbortSignal) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  let timer = setTimeout(stop, STALL_MS);
  if (signal.aborted) stop();
  signal.addEventListener('abort', stop);
  return {
    signal: ctl.signal,
    alive: () => {
      clearTimeout(timer);
      timer = setTimeout(stop, STALL_MS);
    },
    end: () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    },
  };
}

/** The user's number of games (and whether the user exists). */
async function gameCount(user: string, signal: AbortSignal): Promise<number> {
  // a second try, as the games themselves have: one stall here failed the whole first load
  for (let attempt = 0; ; attempt++) {
    const live = watch(signal);
    try {
      return await askCount(user, live.signal);
    } catch (e) {
      if (!(e instanceof NoAnswer) || attempt > 0 || signal.aborted || navigator.onLine === false) throw e;
    } finally {
      live.end();
    }
    await pause(attempt);
  }
}

async function askCount(user: string, signal: AbortSignal): Promise<number> {
  let res: Response;
  try {
    res = await fetch(`${SITE}/api/user/${encodeURIComponent(user)}`, { signal });
  } catch {
    throw new NoAnswer(() => tr('Cannot reach Lichess. Check your internet connection and try again.'));
  }
  if (res.status === 404) throw noSuchUser();
  if (!res.ok) throw new GamesError(() => tr(msg`Lichess returned an error (${res.status}). Try again in a moment.`));
  // a page that came instead of the answer (a Wi-Fi that wants a sign-in first, a proxy): the network, not the name;
  // it said there is no such user
  const u = (await res.json().catch(() => undefined)) as { count?: { all?: number }; disabled?: boolean } | null | undefined;
  if (u === undefined) throw new GamesError(() => tr('Cannot reach Lichess. Check your internet connection and try again.'));
  if (!u || u.disabled) throw noSuchUser();
  return u.count?.all ?? 0;
}

const CACHE = 'lichess-games-v1';
const cacheKey = (user: string) => `${SITE}/api/games/user/${encodeURIComponent(user)}#kept`;

/** Tries of a load whose connection dropped, before it stops and says so. */
const NET_TRIES = 4;
const pause = (attempt: number) => new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));

type Kept = { games: GameSummary[]; since: number; older: boolean }; // older: games before the first load were not read

async function readKept(user: string): Promise<Kept> {
  try {
    const res = await (await caches.open(CACHE)).match(cacheKey(user));
    if (res) return (await res.json()) as Kept;
  } catch {
    /* no Cache Storage, or a broken entry: start over */
  }
  return { games: [], since: 0, older: false };
}

async function keep(user: string, data: Kept) {
  try {
    await (await caches.open(CACHE)).put(cacheKey(user), new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    /* not kept: the next load reads them again */
  }
}

/** How long before the last load a correspondence game may have started, to be asked for again. */
const CORRESPONDENCE_MS = 120 * 86_400_000;

/**
 * Correspondence games that started before the last load (`since`). Lichess gives the games by when they started, and
 * such a game goes on for weeks: one that ended after that load never came. Nothing when it fails: the next load asks.
 */
async function lateCorrespondence(user: string, since: number, signal: AbortSignal): Promise<GameSummary[]> {
  const live = watch(signal); // the new games have all come by now: a stall here must not lose them
  try {
    const q = new URLSearchParams({ perfType: 'correspondence', since: String(since - CORRESPONDENCE_MS), until: String(since), max: '100', pgnInJson: 'true', opening: 'true', accuracy: 'true', clocks: 'false', evals: 'false' });
    const res = await fetch(`${SITE}/api/games/user/${encodeURIComponent(user)}?${q}`, { headers: { Accept: 'application/x-ndjson' }, signal: live.signal });
    if (!res.ok) return [];
    return (await res.text()).split('\n').flatMap((line) => {
      try {
        const s = line.trim() ? summarizeLichess(JSON.parse(line) as LichessGame, user) : null;
        return s && Number.isFinite(s.endTime) ? [s] : [];
      } catch {
        return []; // a line that is not a game: left out, not the others with it
      }
    });
  } catch {
    return [];
  } finally {
    live.end();
  }
}

/**
 * Load a player's standard-chess games from Lichess, oldest first: the ones kept from earlier loads, and the games
 * played since (the first time, the latest FIRST_LOAD). `partial`: older games were not read.
 */
export async function fetchLichessGames(
  username: string,
  onProgress: (fraction: number, games: number) => void,
  cancel?: AbortSignal,
  opts: { cacheOnly?: boolean } = {},
): Promise<{ games: GameSummary[]; partial: boolean; stale?: boolean; cached?: boolean }> {
  const user = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(user)) throw noSuchUser();
  const stop = new AbortController();
  cancel?.addEventListener('abort', () => stop.abort());
  const kept = await readKept(user);
  // fetched a few minutes ago: the kept games, no request at all
  if (opts.cacheOnly && kept.since) return { games: kept.games, partial: kept.older, cached: true };
  // the user's game count only sizes the progress bar of a first load: with games kept, one request (the new games)
  let total = 0;
  if (!kept.since)
    try {
      total = await gameCount(user, stop.signal);
    } catch (e) {
    // offline, or Lichess busy: the games kept from before (a name that does not exist is still an error)
      if (kept.games.length && !(e instanceof NoSuchUser) && !cancel?.aborted) return { games: kept.games, partial: kept.older, stale: true };
      throw e;
    }
  const want = kept.since ? 0 : Math.min(total, FIRST_LOAD); // 0: an unknown number of new games
  onProgress(0, 0);
  const max = kept.since ? MAX_KEPT : FIRST_LOAD;
  const fresh: GameSummary[] = [];
  let since = kept.since;
  let read = 0;
  // the games come newest first: a connection cut in the middle (a phone, a weak Wi-Fi) goes on from the oldest one
  // read, a few times, instead of losing them all (a first load is one long request, about 20 games a second)
  let oldest = Infinity;
  const got = new Map<string, number>(); // id -> when it began: the games of the very moment of the cut come again, counted once
  for (let attempt = 0; ; attempt++) {
    const again = () => attempt < NET_TRIES - 1 && !cancel?.aborted && navigator.onLine !== false;
    const q = new URLSearchParams({ max: String(max - read + [...got.values()].filter((t) => t === oldest).length), pgnInJson: 'true', opening: 'true', accuracy: 'true', clocks: 'false', evals: 'false' });
    if (kept.since) q.set('since', String(kept.since + 1));
    if (oldest < Infinity) q.set('until', String(oldest)); // (two games of one millisecond, and the cut between them: the second was lost)
    let res: Response;
    const live = watch(stop.signal); // this attempt's: a stall ends it, and the next one goes on from the oldest game read
    try {
      res = await fetch(`${SITE}/api/games/user/${encodeURIComponent(user)}?${q}`, { headers: { Accept: 'application/x-ndjson' }, signal: live.signal });
    } catch {
      live.end();
      if (again()) {
        await pause(attempt);
        continue;
      }
      if (kept.games.length && !cancel?.aborted) return { games: kept.games, partial: kept.older, stale: true }; // offline: what was kept
      throw new GamesError(() => tr('Cannot reach Lichess. Check your internet connection and try again.'));
    }
    if (!res.ok || !res.body) live.end();
    // Lichess busy or down (429, 5xx, its export answering 404 for everyone): the games kept from before, if any
    if ((!res.ok || !res.body) && kept.games.length) return { games: kept.games, partial: kept.older, stale: true };
    if (res.status === 429) throw new GamesError(() => tr('Lichess asks to wait a minute before loading again.'));
    if (!res.ok || !res.body) throw new GamesError(() => tr(msg`Lichess returned an error (${res.status}). Try again in a moment.`));
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    // a whole line (a line break after it) that is not a game is left out, the others load; only the last one, which
    // the stream may have cut, throws (and is read again whole): one bad line took the whole load down
    const take = (line: string, whole = true) => {
      if (!line.trim()) return;
      let g: LichessGame;
      try {
        g = JSON.parse(line) as LichessGame;
      } catch (e) {
        if (whole) return;
        throw e;
      }
      if (!g || typeof g !== 'object' || typeof g.createdAt !== 'number' || got.has(g.id)) return;
      got.set(g.id, g.createdAt);
      read++;
      since = Math.max(since, g.createdAt);
      oldest = Math.min(oldest, g.createdAt);
      try {
        const s = summarizeLichess(g, user);
        if (s && Number.isFinite(s.endTime)) fresh.push(s);
      } catch {
        /* a game without what Lichess says each has: left out, the others load (as chesscom.ts) */
      }
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        live.alive();
        const parts = (rest + value).split('\n');
        rest = parts.pop() ?? '';
        parts.forEach((l) => take(l));
        onProgress(want ? Math.min(1, read / want) : 1, kept.games.length + fresh.length);
        // all that was asked for is here: a connection that does not close is not waited for (it ended as an error)
        if (read >= max) {
          rest = '';
          void reader.cancel().catch(() => {});
          break;
        }
      }
      take(rest, false);
      live.end();
      break;
    } catch (e) {
      live.end();
      if (cancel?.aborted) {
        stop.abort();
        throw e;
      }
      // cut in the middle: the rest, from the oldest game read (a line cut in two is read again whole)
      if (again() && read < max) {
        await pause(attempt);
        continue;
      }
      stop.abort();
      if (kept.games.length) return { games: kept.games, partial: kept.older, stale: true }; // cut, or not games: what was kept
      throw new GamesError(() => tr('Cannot reach Lichess. Check your internet connection and try again.'));
    }
  }
  // only for a player of such games: one more request
  if (kept.since && [...kept.games, ...fresh].some((g) => g.timeClass === 'daily')) {
    const got = new Set(fresh.map((g) => g.url));
    fresh.push(...(await lateCorrespondence(user, kept.since, stop.signal)).filter((g) => !got.has(g.url)));
  }
  const seen = new Set(fresh.map((g) => g.url));
  const games = [...kept.games.filter((g) => !seen.has(g.url)), ...fresh].sort((a, b) => a.endTime - b.endTime).slice(-MAX_KEPT);
  const older = kept.since ? kept.older : read >= FIRST_LOAD;
  await keep(user, { games, since, older });
  return { games, partial: older };
}
