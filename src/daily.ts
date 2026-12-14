// A small daily habit: a goal of a few puzzles a day, and a streak of days in a row the goal was met.

import { useEffect, useState } from 'react';
import { readStored } from './storage';
import { msg, tr } from './i18n';
import { streakOf } from './streak';

export const DAILY_GOAL = 5;
/** Sent when a puzzle is counted for today: the tab bar's dot (puzzles left today) follows it. */
export const DAILY_CHANGED = 'chess-trainer:daily-changed';
const KEY = 'chess-trainer:daily';
const KEEP_DAYS = 400;

type Days = Record<string, number>; // local date "YYYY-MM-DD" -> puzzles played that day

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The days stored, each a count from 0 (a sync or a restore can bring another value: "Today NaN/5", "Today -3/5"). */
function load(): Days {
  const days = readStored<unknown>('daily', {});
  if (!days || typeof days !== 'object' || Array.isArray(days)) return {};
  return Object.fromEntries(Object.entries(days).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] >= 0));
}

/** Counts one puzzle for today. Returns today's count after it. */
export function recordPuzzleDay(now = new Date()): number {
  const days = load();
  const k = dayKey(now);
  days[k] = (days[k] ?? 0) + 1;
  const keep = Object.keys(days).sort().slice(-KEEP_DAYS);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((d) => [d, days[d]]))));
  } catch {
    /* storage unavailable — ignore */
  }
  window.dispatchEvent(new Event(DAILY_CHANGED));
  return days[k];
}

/** Puzzles solved today, kept current: after each puzzle, at midnight (checked each minute) and after a sync. */
export function usePuzzlesToday(): number {
  const [n, setN] = useState(() => todayCount());
  useEffect(() => {
    const refresh = () => setN(todayCount());
    window.addEventListener(DAILY_CHANGED, refresh);
    window.addEventListener('storage', refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(DAILY_CHANGED, refresh);
      window.removeEventListener('storage', refresh);
      clearInterval(timer);
    };
  }, []);
  return n;
}

/** Puzzles solved today. */
export function todayCount(now = new Date()): number {
  return load()[dayKey(now)] ?? 0;
}

/** The days of Basics stored: dates only (a sync or a restore can bring another list; `[...x]` of a string spreads it). */
function activeDays(): string[] {
  const days = readStored<unknown>('active-days', []);
  return Array.isArray(days) ? days.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
}

/** On how many days puzzles were solved. */
export const daysPlayed = () => Object.keys(load()).length;
/** Days the app was really used: with puzzles or with a lesson of Basics (for the suggestion to install it). */
export const daysUsed = () => new Set([...Object.keys(load()), ...activeDays()]).size;

/**
 * A day of Basics: a lesson finished or a game against the bot played. It keeps the streak like the day's puzzles do
 * (one streak for the whole app). Kept as a list of dates, synced as the union of the devices' lists.
 */
export function recordActiveDay(now = new Date()) {
  const days = activeDays();
  const k = dayKey(now);
  if (days.includes(k)) return;
  try {
    localStorage.setItem('chess-trainer:active-days', JSON.stringify([...days, k].sort().slice(-KEEP_DAYS)));
  } catch {
    /* storage unavailable — ignore */
  }
}

/**
 * Days in a row the goal was met (the day's puzzles, or a day of Basics), up to today; one missed day a week is
 * passed over (streak.ts).
 */
export function dayStreak(now = new Date()): number {
  const days = load();
  const active = new Set(activeDays());
  return streakOf((d) => (days[dayKey(d)] ?? 0) >= DAILY_GOAL || active.has(dayKey(d)), now);
}

/** "1 day", "3 days". */
export const daysLabel = (n: number) => (n === 1 ? tr('1 day') : tr(msg`${n} days`));
