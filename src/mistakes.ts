// Mistakes are saved locally and drilled later with spaced repetition (Leitner boxes).

import type { Rule } from './basics/lessons.ts';
import { useEffect, useState } from 'react';
import { HIDDEN_CHANGED, hiddenIds } from './hiddenReps.ts';
import { dueToday } from './days.ts';
import { validateFen } from 'chess.js';
import { posKey } from './repertoire.ts';
import { isObject, readJson } from './storage.ts';

export type Mistake = {
  fen: string; // position before the mistake (user to move)
  played: string; // SAN
  correct: string; // SAN
  source: 'book' | 'engine' | 'puzzle' | 'basics';
  lesson?: string; // the lesson of Basics that teaches it (a moment of a game against the bot): a link after the answer
  rule?: Rule; // a Basics exercise answered by a rule (any mate, any way out of check): any move that meets it is right
  repertoire: string; // repertoire id, 'chesscom' for mistakes found in the user's own games, 'puzzle' for puzzles
  puzzleId?: string; // Lichess puzzle id (source 'puzzle')
  drop?: number; // win% lost (engine mistakes)
  gameUrl?: string; // chess.com game the mistake came from (the last one)
  games?: string[]; // all of them, the last GAMES_KEPT: a game analyzed again is not counted again
  at: number; // timestamp
  box: number; // Leitner box, 0 = new / failed
  due: number; // next review time
  reviewed?: number; // last review time (lets sync between devices keep the newest state)
  misses?: number; // how many times this position was played wrong (training, tests, games)
  deleted?: true; // removed by the user: kept as a mark, so that sync removes it on the other devices too
};

const KEY = 'chess-trainer:mistakes';
const DAY = 24 * 60 * 60 * 1000;
/** Days until the next review after a correct answer, by the box the mistake moves into. */
const INTERVALS = [1, 3, 7, 14, 30];
export const MAX_BOX = INTERVALS.length;
const GAMES_KEPT = 10;

/**
 * An engine mistake's other right answers: a move that loses less than this (win%). 10, but less than half of what the
 * mistake itself lost when that is known: a mistake of 12% is saved too, and a move nearly as bad was "good too". Not
 * under 4: the engine's short search is that far off, and refused moves as good as its own.
 */
export const altTolerance = (drop?: number) => (drop === undefined ? 10 : Math.min(10, Math.max(4, drop / 2)));

/** Fired on window whenever the store changes, so counters elsewhere can refresh. */
export const MISTAKES_CHANGED = 'chess-trainer:mistakes-changed';
// a change made in another tab of the app (the browser tells this one with 'storage'): the counters follow it too
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) window.dispatchEvent(new Event(MISTAKES_CHANGED));
  });

// a position the board can draw, checked once per FEN (the list is read often; ~3.5ms for 1000 checks on a computer)
const drawable = new Map<string, boolean>();
const fenOk = (fen: string) => {
  let ok = drawable.get(fen);
  if (ok === undefined) drawable.set(fen, (ok = validateFen(fen).ok));
  return ok;
};

/** Everything stored, the removed positions too. */
function loadAll(): Mistake[] {
  // a list of positions; anything else (an entry without a position, or one the board cannot draw: a FEN with a letter
  // that is no piece broke the whole Practice screen) is left out rather than breaking every screen
  return readJson<unknown[]>(KEY, []).filter((m): m is Mistake => isObject(m) && typeof m.fen === 'string' && fenOk(m.fen));
}

/** The saved positions (not the removed ones). */
export function loadMistakes(): Mistake[] {
  return loadAll().filter((m) => !m.deleted);
}

function store(all: Mistake[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    window.dispatchEvent(new Event(MISTAKES_CHANGED));
  } catch {
    /* storage unavailable — ignore */
  }
}

/** The move kept for a puzzle's position whose solution was asked for (no move was tried there). */
export const SOLUTION_SHOWN = '?';

type Found = Pick<Mistake, 'fen' | 'repertoire' | 'source' | 'played'>;
/** The same position, however it was reached (the move counters of the FEN differ by the order of the moves). */
const samePosition = (a: string, b: string) => a === b || (b.startsWith(a.slice(0, a.indexOf(' ') + 1)) && posKey(a) === posKey(b)); // the board first: cheap, and nearly always different

/**
 * Is `x`, already kept, the entry for this mistake? The same position in the same set; or a position of one's own games
 * ('chesscom': found by the review) kept by what came before it, the bot's moments or an opening's training. One entry for
 * one question: what a line plays here is a question of its opening, and stays there (it never joins a game's mistake,
 * which asks for the engine's move, nor another opening's). A puzzle is its own. Not one out of practice with its hidden
 * opening, nor a line's answer that is the very move the engine calls the mistake.
 */
function isFor(x: Mistake, m: Found, hidden: string[]): boolean {
  if (!samePosition(x.fen, m.fen)) return false;
  if (x.repertoire === m.repertoire) return true;
  if (m.source === 'book' || (x.repertoire !== 'chesscom' && m.repertoire !== 'chesscom')) return false;
  if (x.source === 'puzzle' || m.source === 'puzzle' || hidden.includes(x.repertoire)) return false;
  return !(x.source === 'book' && x.correct === m.played);
}

/** The entry a mistake belongs to, of several (older versions kept one for each way in): one in practice, the exact one first. */
function entryFor(all: Mistake[], m: Found): Mistake | undefined {
  const hidden = hiddenIds();
  const rank = (x: Mistake) => (x.deleted ? 4 : 0) + (x.repertoire === m.repertoire ? (x.fen === m.fen ? 0 : 1) : 2);
  return all.filter((x) => isFor(x, m, hidden)).sort((a, b) => rank(a) - rank(b))[0];
}

/** The entry in practice for this mistake, if there is one ("Added"). */
export const savedMistake = (m: Found, all = loadMistakes()) => entryFor(all, m);

/**
 * Saves a mistake: a new entry, or its position's own starts over. An entry keeps its position and its set, whoever finds
 * it again: they are its name for the other devices (syncMerge.ts), and another name would be a second entry there.
 */
export function saveMistake(m: Omit<Mistake, 'at' | 'box' | 'due'>) {
  const all = loadAll();
  const now = Date.now();
  const existing = entryFor(all, m);
  if (existing) {
    // the line's answer stays the answer: the engine's may be another move as good
    const line = existing.source === 'book' && m.source !== 'book' && existing.correct !== m.played;
    const games = [...new Set([...(existing.games ?? [existing.gameUrl]), m.gameUrl])].filter((u): u is string => !!u).slice(-GAMES_KEPT);
    if (games.length > 1) m = { ...m, games };
    m = { ...m, fen: existing.fen, repertoire: existing.repertoire, ...(line ? { correct: existing.correct, source: existing.source } : {}) };
  }
  if (existing?.deleted) Object.assign(existing, m, { at: now, box: 0, due: now, misses: 1, deleted: undefined }); // a new mistake there
  else if (existing) Object.assign(existing, m, { at: now, box: 0, due: now, misses: (existing.misses ?? 1) + 1 });
  else all.push({ ...m, at: now, box: 0, due: now, misses: 1 });
  store(all);
}

/**
 * A mistake found in a game played at `playedAt`: nothing to save? Yes when it is kept already from that game, or when its
 * position was practiced or removed after the game (an old game analyzed again, or on another device, would start the
 * practice over, and bring back what was removed).
 */
export function knownMistake(m: Found & Pick<Mistake, 'gameUrl'>, playedAt: number): boolean {
  const hidden = hiddenIds();
  const same = loadAll().filter((x) => isFor(x, m, hidden));
  return same.some((x) => (!!m.gameUrl && (x.gameUrl === m.gameUrl || !!x.games?.includes?.(m.gameUrl))) || (x.reviewed ?? 0) >= playedAt);
}

/** The mistakes to practice: all but those of hidden openings (they stay saved, and come back with the opening). */
export function practiceMistakes(): Mistake[] {
  const hidden = hiddenIds();
  return loadMistakes().filter((m) => !hidden.includes(m.repertoire));
}

/** Mistakes due for review today (from the morning of the day they are due), oldest due first. */
export function dueMistakes(now = Date.now()): Mistake[] {
  return practiceMistakes()
    .filter((m) => dueToday(m.due, now))
    .sort((a, b) => a.due - b.due);
}

/** A day's practice: more than this at once is too much to keep coming back to. The rest waits, oldest due first. */
export const DAILY_REVIEWS = 20;

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);

/**
 * What the practice starts with: a game's URL, a position's FEN or 'basics'; or, from a game's review, that game and the
 * FENs of its mistakes (one found by the bot's moments or by an opening's training does not name the game), with the
 * position asked for (`fen`) before them.
 */
export type DrillFirst = string | { game: string; fens: string[]; fen?: string };

/**
 * Today's practice: positions answered wrong today come back, and new ones as long as fewer than DAILY_REVIEWS (plus
 * `extra`, after "Keep going") positions were practiced today.
 */
export function todaysMistakes(extra = 0, now = Date.now(), first?: DrillFirst): Mistake[] {
  const today = startOfDay(now);
  const doneToday = practiceMistakes().filter((m) => (m.reviewed ?? 0) >= today).length;
  const due = dueMistakes(now);
  const again = due.filter((m) => (m.reviewed ?? 0) >= today);
  const fresh = due.filter((m) => (m.reviewed ?? 0) < today).slice(0, Math.max(0, DAILY_REVIEWS + extra - doneToday));
  const day = [...again, ...fresh].sort((a, b) => a.due - b.due);
  if (!first) return day;
  // "Practice ›" from a game's review: that game's positions first (all of them, even past the day's limit), then the rest.
  // `first` can also be a position (FEN, from "Where your games leave your lines"): that one first, even if not due yet.
  // 'basics' ("Review N positions" in Basics): the day's positions of Basics first, then the openings'.
  if (first === 'basics') return [...day.filter((m) => m.repertoire === first), ...day.filter((m) => m.repertoire !== first)];
  const { game, fens, fen } = typeof first === 'string' ? { game: first, fens: [], fen: first } : first;
  const here = fen ? practiceMistakes().filter((m) => samePosition(m.fen, fen)) : [];
  // two questions of one position: the one asked for first, the line's ("Where your games leave your lines") or the game's
  const line = typeof first === 'string' ? -1 : 1;
  here.sort((a, b) => line * (Number(a.source === 'book') - Number(b.source === 'book')));
  const ofGame = due.filter((m) => m.gameUrl === game || fens.some((f) => samePosition(m.fen, f)));
  return [...new Map([...here, ...ofGame, ...day].map((m) => [`${m.fen}|${m.repertoire}`, m])).values()]; // each once, at its first place
}

/** Leitner step: correct -> next box and a longer wait; wrong -> back to box 0, due again now. */
export function recordReview(m: Pick<Mistake, 'fen' | 'repertoire'>, correct: boolean, now = Date.now()) {
  const all = loadAll();
  const x = all.find((y) => y.fen === m.fen && y.repertoire === m.repertoire);
  if (!x || x.deleted) return;
  if (correct) {
    x.box = Math.min(x.box + 1, MAX_BOX);
    x.due = now + INTERVALS[x.box - 1] * DAY;
  } else {
    x.box = 0;
    x.due = now;
  }
  x.reviewed = now;
  store(all);
}

/**
 * Removes a position from practice, on every device: what is left is a mark, newer than the position, which sync
 * keeps over it (the newest state of a position wins). Its `due` is far away, so an older version of the app does not
 * show it either.
 */
export function deleteMistake(m: Pick<Mistake, 'fen' | 'repertoire'>, now = Date.now()) {
  const all = loadAll();
  const i = all.findIndex((y) => y.fen === m.fen && y.repertoire === m.repertoire);
  if (i < 0) return;
  const x = all[i];
  all[i] = { fen: x.fen, repertoire: x.repertoire, played: x.played, correct: x.correct, source: x.source, at: x.at, box: x.box, due: now + 100 * 365 * DAY, reviewed: now, deleted: true };
  store(all);
}

/** Undoes deleteMistake: the position as it was, newer than the mark. */
export function restoreMistake(m: Mistake, now = Date.now()) {
  const all = loadAll();
  const i = all.findIndex((y) => y.fen === m.fen && y.repertoire === m.repertoire);
  const back = { ...m, reviewed: now, deleted: undefined };
  if (i < 0) all.push(back);
  else all[i] = back;
  store(all);
}

/** A count of mistakes that follows every change: new ones, reviews, hidden openings, cards becoming due. */
export function useMistakeCount(count: () => number): number {
  const [n, setN] = useState(count);
  useEffect(() => {
    const refresh = () => setN(count());
    window.addEventListener(MISTAKES_CHANGED, refresh);
    window.addEventListener(HIDDEN_CHANGED, refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(MISTAKES_CHANGED, refresh);
      window.removeEventListener(HIDDEN_CHANGED, refresh);
      clearInterval(timer);
    };
  }, [count]);
  return n;
}
