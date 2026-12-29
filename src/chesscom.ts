// Chess.com public API (https://www.chess.com/news/view/published-data-api). No auth, CORS-enabled.
// We load the monthly archives (newest first, up to MAX_GAMES games) and boil each game down to the few fields the review needs.

import { msg, tr, trKey } from './i18n.ts';

export type Result = 'win' | 'loss' | 'draw';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';

export type GameSummary = {
  url: string;
  endTime: number; // ms
  timeClass: TimeClass;
  rated: boolean;
  color: 'w' | 'b';
  result: Result;
  reason: string; // how the game ended, chess.com code (checkmated, resigned, timeout, agreed, ...)
  opponent: string;
  opponentRating: number;
  myRating: number;
  opening: string; // family, e.g. "Italian Game"
  openingFull: string; // full chess.com name, used to match repertoires
  moveCount: number; // full moves
  pgn: string;
  accuracy?: number; // only for games reviewed on chess.com
};

/** A game played against the computer in Play, opened in the game review ("local:<when it ended>"): no site has it. */
export const isLocalGame = (url?: string) => !!url?.startsWith('local:');
/**
 * A game's page, to link to or open: only an https address. The address comes from the site's answer and from what is
 * kept (and synced), so anything else (javascript:, data:) is not opened.
 */
export const gamePage = (url?: string) => (url && /^https:\/\/[^/]/i.test(url) ? url : undefined);

type ApiPlayer = { username: string; rating: number; result: string };
type ApiGame = {
  url: string;
  pgn?: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  eco?: string;
  accuracies?: { white: number; black: number };
  white: ApiPlayer;
  black: ApiPlayer;
};

const API = 'https://api.chess.com/pub/player';
const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

/** A failure to load the games, said to the user. `say`: at render, in the language of that moment. */
export class ChessComError extends Error {
  readonly say: () => string;
  constructor(say: () => string) {
    super(say());
    this.say = say;
  }
}
export class NoSuchUser extends ChessComError {}
const noSuchUser = () => new NoSuchUser(() => tr('No Chess.com user with this name.'));

/** Chess.com did not answer: no reply, or a page instead of its data (a Wi-Fi that wants a sign-in, no data left). */
const cannotReach = () => new ChessComError(() => tr('Cannot reach Chess.com. Check your internet connection and try again.'));

/** Tries of a request whose connection dropped or stalled, before the load stops and says so. */
const NET_TRIES = 4;
/** A request with no answer by now has stalled (a month is up to ~1.5MB: seconds on a phone): asked again. */
const STALL_MS = 45_000;
const pause = (attempt: number) => new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    // a connection that drops or stalls in the middle of a month (a phone, a weak Wi-Fi, an app's browser): asked
    // again a few times; it stopped the whole load, and each "Load" went a few months further
    const again = () => attempt < NET_TRIES - 1 && !signal?.aborted && (typeof navigator === 'undefined' || navigator.onLine !== false);
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    signal?.addEventListener('abort', stop);
    const timer = setTimeout(stop, STALL_MS);
    try {
      let res: Response;
      try {
        res = await fetch(url, { signal: ctl.signal });
      } catch {
        if (again()) {
          await pause(attempt);
          continue;
        }
        throw cannotReach();
      }
      // rate limited: 429, or a 403 that Chess.com gives now and then in a burst of requests (about 1 in 25 months of
      // a first load), and that a second try a moment later gets through — back off and ask again
      if ((res.status === 429 || res.status === 403) && attempt < 3) {
        await pause(attempt);
        continue;
      }
      if (res.status === 404) throw noSuchUser();
      const status = res.status;
      if (!res.ok) throw new ChessComError(() => tr(msg`Chess.com returned an error (${status}). Try again in a moment.`));
      try {
        return (await res.json()) as T;
      } catch {
        // cut in the middle: asked again. Not JSON at all (a page that came instead: a Wi-Fi that wants a sign-in, a
        // phone out of data) is the network, not Chess.com; it said "Chess.com returned an error (200)"
        if (again()) {
          await pause(attempt);
          continue;
        }
        throw cannotReach();
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }
}

/** The opening of a game Chess.com gives no opening for (translated where it is shown: openingName). */
export const UNKNOWN = trKey('Unknown');
/** Chess.com's opening addresses have no apostrophes ("Queens-Gambit"): they come back where the name is shown. */
const possessive = (name: string) => name.replace(/\b(King|Queen|Bishop|Bird|Petrov|Alekhine|Philidor|Owen|Larsen|Morphy|Robatsch|Lasker)s\b/g, "$1's");
export const openingName = (name: string) => (name === UNKNOWN ? tr(UNKNOWN) : possessive(name));

/**
 * An opening's name among the games of one color: Chess.com names the game's opening, whoever chose it, so the other
 * side's choice says so ("vs. Sicilian Defense" in White's games, "vs. English Opening" in Black's). A defense (or a
 * countergambit, or the Indian Game: 1.d4 Nf6) is Black's choice, the rest White's.
 */
export function openingNameAs(name: string, color: 'w' | 'b'): string {
  if (name === UNKNOWN) return tr(UNKNOWN);
  const blacks = /Defen[cs]e|Countergambit|^Indian Game/.test(name);
  return blacks === (color === 'w') ? tr(msg`vs. ${possessive(name)}`) : possessive(name);
}

/** "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense" -> "Italian Game Two Knights Defense" */
export function openingFromEco(eco?: string): { full: string; family: string } {
  const slug = eco?.split('/openings/')[1];
  if (!slug) return { full: UNKNOWN, family: UNKNOWN };
  const words = slug.replace(/\.{3}/g, '-').split('-'); // "Gambit...5.Bf4" -> "Gambit", "5.Bf4"
  const cut = words.findIndex((w) => /\d/.test(w)); // drop the move-list tail ("3.e5", "...Nf6")
  const full = (cut === -1 ? words : words.slice(0, Math.max(cut, 1))).join(' ');
  if (/London System/.test(full)) return { full, family: 'London System' }; // chess.com files it under Queen's Pawn
  const kw = words.findIndex((w) => /^(Opening|Defense|Game|Gambit|Attack|System|Variation)$/.test(w));
  const family = (kw !== -1 && kw < 4 ? words.slice(0, kw + 1) : words.slice(0, Math.min(3, words.length))).join(' ');
  return { full, family: family.replace(/ \d.*$/, '') };
}

/** Number of full moves, read straight from the PGN move numbers (fast, no chess.js). */
export function countMoves(pgn: string): number {
  let max = 0;
  for (const m of pgn.matchAll(/(?:^|\s)(\d+)\.\s/g)) max = Math.max(max, Number(m[1]));
  return max;
}

export function summarize(g: ApiGame, username: string): GameSummary | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  // an aborted game was not played (no rating change): not a loss, not a game, as Lichess's aborted ones (lichess.ts)
  if (g.white.result === 'aborted' || g.black.result === 'aborted') return null;
  const color = g.white.username.toLowerCase() === username.toLowerCase() ? 'w' : 'b';
  const me = color === 'w' ? g.white : g.black;
  const opp = color === 'w' ? g.black : g.white;
  const result: Result = me.result === 'win' ? 'win' : DRAW_CODES.has(me.result) ? 'draw' : 'loss';
  const { full, family } = openingFromEco(g.eco);
  return {
    url: g.url,
    endTime: g.end_time * 1000,
    timeClass: (['bullet', 'blitz', 'rapid', 'daily'].includes(g.time_class) ? g.time_class : 'blitz') as TimeClass,
    rated: g.rated,
    color,
    result,
    reason: result === 'win' ? opp.result : me.result,
    opponent: opp.username,
    opponentRating: opp.rating,
    myRating: me.rating,
    opening: family,
    openingFull: full,
    moveCount: countMoves(g.pgn),
    pgn: g.pgn,
    accuracy: g.accuracies ? (color === 'w' ? g.accuracies.white : g.accuracies.black) : undefined,
  };
}

/** The games of a month that can be read. One the app cannot read (a field missing) is left out: it stopped the whole load. */
export function summarizeAll(games: ApiGame[], username: string): GameSummary[] {
  const out: GameSummary[] = [];
  for (const g of games) {
    try {
      const s = summarize(g, username);
      if (s && Number.isFinite(s.endTime)) out.push(s);
    } catch {
      /* not a game as Chess.com describes one */
    }
  }
  return out;
}

// Past months never change, so their archives are kept in the browser's Cache Storage (not localStorage:
// they can be megabytes, and localStorage is synced to the cloud). A copy counts as final only if it was
// fetched after its month ended — a copy of the current month is refreshed every time, and once the month is
// over it is fetched one last time (so games from its last days are not lost).
const ARCHIVE_CACHE = 'chesscom-archives-v2';
const FETCHED_AT = 'x-fetched-at';
const DAY = 86_400_000;
let oldCacheGone = false;

/** When a month's archive (".../games/2026/11") can no longer change: a day after the month ends (UTC). */
function monthOver(url: string): number {
  const m = url.match(/\/(\d{4})\/(\d{2})$/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]), 1) + DAY : Infinity;
}

/** Loading from the kept copies only, and one of them is missing: load from Chess.com instead. */
class NotKept extends Error {}

async function getMonth(url: string, past: boolean, signal: AbortSignal, cacheOnly = false): Promise<{ games: ApiGame[]; stale?: boolean }> {
  if (!oldCacheGone && typeof caches !== 'undefined') {
    oldCacheGone = true;
    void caches.delete('chesscom-archives-v1').catch(() => {}); // its copies have no fetch time
  }
  const cache = typeof caches !== 'undefined' ? await caches.open(ARCHIVE_CACHE).catch(() => null) : null;
  const cached = async (final: boolean) => {
    try {
      const res = await cache?.match(url);
      if (!res || (final && Number(res.headers.get(FETCHED_AT)) < monthOver(url))) return null;
      return ((await res.json()) as { games: ApiGame[] } | undefined) ?? null;
    } catch {
      return null; // broken entry — fetch it again
    }
  };
  if (cacheOnly) {
    const hit = await cached(false);
    if (hit) return hit;
    throw new NotKept();
  }
  if (past) {
    const hit = await cached(true);
    if (hit) return hit;
  }
  let data: { games: ApiGame[] };
  try {
    data = await getJson<{ games: ApiGame[] }>(url, signal);
  } catch (e) {
    // offline, or Chess.com refusing for now: the last copy is better than nothing
    const hit = await cached(false);
    if (hit) return { ...hit, stale: true };
    // a month on the player's list that Chess.com says is not there (13 Dec 2026: hikaru's 2026/01): no games in it.
    // It said "No Chess.com user with this name" and stopped the whole load; the user's other months are there
    if (e instanceof NoSuchUser) return { games: [] };
    throw e;
  }
  const headers = { 'Content-Type': 'application/json', [FETCHED_AT]: String(Date.now()) };
  if (cache) void cache.put(url, new Response(JSON.stringify(data), { headers })).catch(() => {});
  return data;
}

/** Enough for every statistic; players with years of bullet would otherwise download hundreds of megabytes. */
export const MAX_GAMES = 5000;

/**
 * Load a player's standard-chess games, oldest first: every game, or the most recent MAX_GAMES (`partial`).
 * Months are fetched newest first, so a long history stops early.
 */
export async function fetchGames(
  username: string,
  onProgress: (fraction: number, games: number) => void,
  cancel?: AbortSignal,
  opts: { cacheOnly?: boolean } = {},
): Promise<{ games: GameSummary[]; partial: boolean; stale?: boolean; cached?: boolean }> {
  const user = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(user)) throw noSuchUser(); // asking would look like a connection error (no CORS on the answer)
  // fetched a few minutes ago: the kept copies, no request at all (anything missing: the usual load)
  if (opts.cacheOnly) {
    try {
      return { ...(await loadGames(user, username, onProgress, cancel, true)), cached: true };
    } catch (e) {
      if (!(e instanceof NotKept)) throw e;
    }
  }
  return loadGames(user, username, onProgress, cancel, false);
}

async function loadGames(
  user: string,
  username: string,
  onProgress: (fraction: number, games: number) => void,
  cancel: AbortSignal | undefined,
  cacheOnly: boolean,
): Promise<{ games: GameSummary[]; partial: boolean; stale?: boolean }> {
  // one request that fails stops the others too
  const stop = new AbortController();
  cancel?.addEventListener('abort', () => stop.abort());
  const { archives, stale: oldList } = await getArchives(user, stop.signal, cacheOnly);
  let stale = oldList;
  const perMonth: GameSummary[][] = new Array(archives.length);
  let next = archives.length - 1; // newest first
  let done = 0;
  let count = 0;
  onProgress(0, 0);
  // a few requests in parallel: fast, but polite enough to avoid 429s
  const worker = async () => {
    while (next >= 0 && count < MAX_GAMES && !stop.signal.aborted) {
      const i = next--;
      const month = await getMonth(archives[i], i < archives.length - 1, stop.signal, cacheOnly); // the last archive is this month
      // another month failed while this one was on its way: the load is over, nothing more is reported
      if (stop.signal.aborted) return;
      const games = month.games;
      if (month.stale) stale = true;
      perMonth[i] = summarizeAll(games, username);
      count += perMonth[i].length;
      onProgress(Math.min(1, Math.max(++done / archives.length, count / MAX_GAMES)), count);
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } catch (e) {
    stop.abort();
    throw e;
  }
  const all = perMonth.flat().sort((a, b) => a.endTime - b.endTime);
  const partial = next >= 0 || all.length > MAX_GAMES;
  return { games: all.slice(-MAX_GAMES), partial, stale };
}

/** This month's archive, as Chess.com names it: ".../games/2026/12" (UTC). */
const thisMonth = (now = Date.now()) => {
  const d = new Date(now);
  return `/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * The list of a player's months. Kept: it changes only when a month starts (its archive appears with the first game
 * of the month), so a kept list that already has this month is used without asking; with Chess.com unreachable the
 * months kept from before still load.
 */
async function getArchives(user: string, signal: AbortSignal, cacheOnly = false): Promise<{ archives: string[]; stale: boolean }> {
  const url = `${API}/${encodeURIComponent(user)}/games/archives`;
  const cache = typeof caches !== 'undefined' ? await caches.open(ARCHIVE_CACHE).catch(() => null) : null;
  const keptList = async () => (await cache?.match(url).then((r) => r?.json() as Promise<{ archives: string[] }> | undefined).catch(() => undefined))?.archives;
  const kept = await keptList();
  if (kept?.length && (cacheOnly || kept[kept.length - 1].endsWith(thisMonth()))) return { archives: kept, stale: false };
  if (cacheOnly) throw new NotKept();
  try {
    const data = await getJson<{ archives: string[] }>(url, signal);
    if (cache) void cache.put(url, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
    return { archives: data.archives, stale: false };
  } catch (e) {
    if (signal.aborted || e instanceof NoSuchUser) throw e; // a name that does not exist is still an error
    if (kept?.length) return { archives: kept, stale: true };
    throw e;
  }
}
