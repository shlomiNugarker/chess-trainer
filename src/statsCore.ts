// The counting of stats.ts without storage or network: what an event adds to the queue, given what the device
// remembers, and the request that sends it (checked by scripts/check-stats.ts).

/** The counters of a day (stats/{YYYY-MM-DD}); firestore.rules lists the same ones. */
export const DAY_COUNTERS = [
  'visit', 'new', 'returned_w1', 'active_w1',
  // the first visit's question, "do you already know how to play?": seen, and what was answered
  'welcome_seen', 'welcome_beginner', 'welcome_rules', 'welcome_player',
  'openings_chosen', 'line_viewed', 'test_started', 'test_done', 'test_clean', 'refresh_done',
  'game_train', 'game_play', 'game_finished', 'correction',
  'puzzle_solved', 'puzzle_missed', 'mistake_reviewed',
  'games_chesscom', 'games_lichess', 'game_reviewed',
  'book_left_by_opponent', 'branch_added_in_play',
  'puzzle_theme', 'rush_done',
  // Basics: the first exercise, lessons done, the funnel (lessons 2, 6, 10, 14 done), the bot, the placement test
  'basics_started', 'basics_lesson_done', 'basics_done_a2', 'basics_done_a6', 'basics_done_a10', 'basics_done_a14',
  'basics_first_game', 'basics_first_win', 'bot_game_done', 'safety_nudge', 'placement_done',
  // Basics, track B: the funnel (lessons b1, b6, b12 done); "find it yourself" opened after a game; the plain sentence
  // said ("this loses about N pawns": no fact found for sure, a measure of the "why")
  'basics_done_b1', 'basics_done_b6', 'basics_done_b12', 'basics_moments_opened', 'explain_fallback',
  // My repertoire: an opening (or all of them) exported as PGN
  'pgn_exported',
  // a feedback sent (its text is not here: feedback.ts)
  'feedback_sent',
  'lang_he', 'lang_en', 'lang_es', 'phone', 'desktop', 'installed',
] as const;
/** The counters of the week of a first visit (cohorts/{YYYY-Www}). */
export const COHORT_COUNTERS = ['new', 'returned', 'active'] as const;

export type Counter = (typeof DAY_COUNTERS)[number];
export type Event = Exclude<Counter, 'visit' | 'new' | 'returned_w1' | 'active_w1' | `lang_${string}` | 'phone' | 'desktop' | 'installed'>;

/** What counts as coming back to learn (the main measure: back in the first week, and learning). */
const LEARNING = new Set<Counter>(['test_done', 'game_finished', 'puzzle_solved', 'mistake_reviewed', 'refresh_done', 'basics_lesson_done', 'bot_game_done']);
/** Counted once per device ever: the first steps of a new user. */
const ONCE = new Set<Counter>(['welcome_seen', 'welcome_beginner', 'welcome_rules', 'welcome_player', 'openings_chosen', 'line_viewed', 'basics_started', 'basics_done_a2', 'basics_done_a6', 'basics_done_a10', 'basics_done_a14', 'basics_done_b1', 'basics_done_b6', 'basics_done_b12', 'basics_first_game', 'basics_first_win', 'placement_done']);

/** `last`: when something was last counted on this device (kept on it, never sent). */
export type Device = { first?: string; last?: number; days?: string[]; once?: string[]; returned?: boolean; active?: boolean; described?: string };
export type Queue = { day: Record<string, Record<string, number>>; cohort: Record<string, Record<string, number>> };

const DAY = 24 * 3600 * 1000;
/** Less than this since the last thing counted: the same sitting, also past midnight, and not a coming back. */
const SITTING = 3 * 3600 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');
/** The local calendar day, YYYY-MM-DD. */
export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** The ISO week of a day (YYYY-Www): the week starts on Monday, and its year is the year of its Thursday. */
export function weekKey(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); // that week's Thursday
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / DAY + 1) / 7);
  return `${year}-W${pad(week)}`;
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / DAY);

function add(q: Queue, where: 'day' | 'cohort', key: string, counter: string) {
  const bucket = (q[where][key] ??= {});
  bucket[counter] = (bucket[counter] ?? 0) + 1;
}

/**
 * The counting itself, without storage or network (scripts/check-stats.ts): what one event adds to the queue, given what
 * the device remembers. `event` null: the app opened.
 */
export function record(device: Device, q: Queue, event: Counter | null, now: number, extra: Counter[] = []): Device {
  const today = dayKey(now);
  const dev: Device = { ...device, days: [...(device.days ?? [])], once: [...(device.once ?? [])] };
  if (!dev.first) {
    dev.first = today;
    add(q, 'day', today, 'new');
    add(q, 'cohort', weekKey(today), 'new');
  }
  if (!dev.days!.includes(today)) {
    dev.days = [...dev.days!, today].slice(-8); // a visit a day (the last few days are enough to know)
    add(q, 'day', today, 'visit');
  }
  // the visit's language, device and install: once a day, also when something was counted before they were known
  if (extra.length && dev.described !== today) {
    dev.described = today;
    for (const c of extra) add(q, 'day', today, c);
  }
  const since = daysBetween(dev.first, today);
  const firstWeek = since >= 1 && since <= 7;
  const sameSitting = !!dev.last && now - dev.last < SITTING;
  dev.last = now;
  // a first evening that goes on past midnight is a new day, but nobody came back (found 10 Dec 2026)
  if (firstWeek && !dev.returned && !sameSitting) {
    dev.returned = true;
    add(q, 'day', today, 'returned_w1');
    add(q, 'cohort', weekKey(dev.first), 'returned');
  }
  if (event) {
    if (ONCE.has(event)) {
      if (dev.once!.includes(event)) return dev;
      dev.once = [...dev.once!, event];
    }
    add(q, 'day', today, event);
    if (firstWeek && dev.returned && LEARNING.has(event) && !dev.active) {
      dev.active = true;
      add(q, 'day', today, 'active_w1');
      add(q, 'cohort', weekKey(dev.first), 'active');
    }
  }
  return dev;
}

/** The most one request adds to a counter (firestore.rules allows no more): a very busy day is counted up to it. */
export const MAX_STEP = 100;

/**
 * The request that sends a queue: one increment per counter, each counter a small document of its own
 * (stats/{day}/n/{counter}, cohorts/{week}/n/{counter}) with one field, n. One document per counter keeps what the
 * rules check per write small: with all the counters of a day in one document, the rules had to check every counter
 * already there at each write, and past about ten of them Firestore's limit (1000 expressions a request) refused the
 * write (found 4 Dec 2026, scripts/qa/rules.py "every counter").
 */
export function commitBody(projectId: string, q: Queue) {
  const doc = (path: string) => `projects/${projectId}/databases/(default)/documents/${path}`;
  const writes = [
    ...Object.entries(q.day).map(([k, v]) => ['stats/' + k, v] as const),
    ...Object.entries(q.cohort).map(([k, v]) => ['cohorts/' + k, v] as const),
  ].flatMap(([path, counts]) =>
    Object.entries(counts).map(([counter, n]) => ({
      transform: {
        document: doc(`${path}/n/${counter}`),
        fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: String(Math.min(n, MAX_STEP)) } }],
      },
    })),
  );
  return { writes };
}

