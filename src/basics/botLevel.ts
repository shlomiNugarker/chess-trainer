// The level of the beginner bot, and what it learns from the games: kept and synced ('basics-bot'). It goes up after
// two wins in a row and down after two losses, at most once in three games (a level that jumps feels unfair); the
// learner may also choose one. The safety question ("sure? that piece is not protected") is on at the low levels until
// three games in a row went without it.

import { createStore } from '../createStore.ts';
import { readStored, writeStored } from '../storage.ts';
import { LEVELS, type Level } from './bot.ts';

export type BotRecord = {
  level: Level;
  streak: number; // wins in a row (> 0) or losses in a row (< 0)
  sinceChange: number; // games since the level last changed
  calm: number; // games in a row without the safety question
  games: number;
};

const KEY = 'basics-bot';
const START: BotRecord = { level: 200, streak: 0, sinceChange: 3, calm: 0, games: 0 };
const count = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback);
/**
 * The record kept, each field as this app writes it: a level that is not one of the bot's (a damaged copy, another
 * version, a sync) was not found among them, and the game after it saved no level at all; the bot broke on it.
 */
export function readRecord(stored: unknown): BotRecord {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  return {
    level: (LEVELS as readonly unknown[]).includes(s.level) ? (s.level as Level) : START.level,
    streak: count(s.streak, START.streak),
    sinceChange: Math.max(0, count(s.sinceChange, START.sinceChange)),
    calm: Math.max(0, count(s.calm, START.calm)),
    games: Math.max(0, count(s.games, START.games)),
  };
}
const store = createStore<BotRecord>(readRecord(readStored<object>(KEY, {})));
export const useBotRecord = store.use;

const save = (r: BotRecord) => {
  writeStored(KEY, r);
  store.set(r);
};

/** The next record after a game (pure): the result, and whether the safety question came up in it. */
export function afterGame(r: BotRecord, result: 'win' | 'loss' | 'draw', asked: boolean): { record: BotRecord; change: -1 | 0 | 1 } {
  const streak = result === 'win' ? Math.max(0, r.streak) + 1 : result === 'loss' ? Math.min(0, r.streak) - 1 : 0;
  const i = LEVELS.indexOf(r.level);
  let change: -1 | 0 | 1 = 0;
  if (r.sinceChange + 1 >= 3) {
    if (streak >= 2 && i < LEVELS.length - 1) change = 1;
    else if (streak <= -2 && i > 0) change = -1;
  }
  return {
    change,
    record: {
      level: LEVELS[i + change],
      streak: change ? 0 : streak,
      sinceChange: change ? 0 : r.sinceChange + 1,
      calm: asked ? 0 : r.calm + 1,
      games: r.games + 1,
    },
  };
}

export function recordGame(result: 'win' | 'loss' | 'draw', asked: boolean): -1 | 0 | 1 {
  const { record, change } = afterGame(store.get(), result, asked);
  save(record);
  return change;
}

export function chooseLevel(level: Level) {
  save({ ...store.get(), level, streak: 0, sinceChange: 0 });
}

/** Is the safety question on: at the levels for beginners, until three games went without it. */
export const safetyOn = (r: BotRecord) => r.level <= 400 && r.calm < 3;
