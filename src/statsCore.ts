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
  // 12 Dec 2026, to see what people do and where they stop:
  // a visit from a device that first came on another day; the time the app was in sight in a day (each step once a day)
  'visit_back', 'used_2m', 'used_5m', 'used_15m', 'used_30m',
  // where an arrival came from (utm_source of the posts' links, a shared line): each arrival
  'from_fb_chess', 'from_fb_chess2', 'from_fb_homeschool', 'from_fb_teachers', 'from_fb_en', 'from_link_other', 'from_shared_line',
  // the first choice of openings: the three recommended, own ones, or all
  'openings_recommended', 'openings_own', 'openings_all',
  // a test of a line: a wrong move, left before its end; a line passed clean for the first time
  'test_wrong', 'test_left', 'line_first_mastered',
  // Basics: more steps of the funnel, read aloud, the bot's games by level (200-400 low, 600+ high), resigned
  'basics_done_a1', 'basics_done_a4', 'basics_done_a8', 'basics_done_a12', 'basics_done_a17', 'speak_used',
  'bot_low_win', 'bot_low_loss', 'bot_low_draw', 'bot_high_win', 'bot_high_loss', 'bot_resign',
  // Play for a beginner of Basics (PlayChoice.tsx): shown, and what was picked
  'playchoice_shown', 'playchoice_bot', 'playchoice_training',
  // help in a puzzle; games that would not load; installed; signed in
  'puzzle_hint', 'puzzle_solution', 'games_load_failed', 'app_installed', 'signed_in',
  // trouble: a screen that fell, the engine that did not load, a page translated by the browser; the language changed
  'screen_error', 'engine_failed', 'page_translated', 'lang_changed',
  // "I know this" / "Already know this?" pressed, and its quick check passed (the lesson counted as done)
  'basics_skip_tried', 'basics_skip_passed',
  // 17 Dec 2026: the first visit's question left without an answer, by the puzzle under it or by another tab (FIRST_WAY)
  'welcome_puzzle', 'welcome_tab',
  // 2 Jan 2027: an arrival from one of our pages about openings (/openings, pages/he): each arrival
  'from_page_italian', 'from_page_london', 'from_page_caro', 'from_page_qg', 'from_page_sicilian',
] as const;
/**
 * The counters of the old layout (all of a day in one document): versions of the app still cached on devices send
 * these only. Kept as they were on 12 Dec 2026: the rules check each one at every write, and a longer list would come
 * near Firestore's limit of expressions for nothing (scripts/stats-rules.ts).
 */
export const LEGACY_DAY_COUNTERS = DAY_COUNTERS.slice(0, DAY_COUNTERS.indexOf('visit_back'));
/** The counters of the week of a first visit (cohorts/{YYYY-Www}). */
export const COHORT_COUNTERS = ['new', 'returned', 'active'] as const;

export type Counter = (typeof DAY_COUNTERS)[number];
export type Event = Exclude<Counter, 'visit' | 'new' | 'returned_w1' | 'active_w1' | 'visit_back' | `used_${string}` | 'lang_he' | 'lang_en' | 'lang_es' | 'phone' | 'desktop' | 'installed'>;

/** What counts as coming back to learn (the main measure: back in the first week, and learning). */
const LEARNING = new Set<Counter>(['test_done', 'game_finished', 'puzzle_solved', 'mistake_reviewed', 'refresh_done', 'basics_lesson_done', 'bot_game_done']);
/** Counted once per device ever: the first steps of a new user. */
const ONCE = new Set<Counter>(['openings_recommended', 'openings_own', 'openings_all', 'line_first_mastered', 'basics_done_a1', 'basics_done_a4', 'basics_done_a8', 'basics_done_a12', 'basics_done_a17', 'welcome_seen', 'welcome_beginner', 'welcome_rules', 'welcome_player', 'welcome_puzzle', 'welcome_tab', 'openings_chosen', 'line_viewed', 'basics_started', 'basics_done_a2', 'basics_done_a6', 'basics_done_a10', 'basics_done_a14', 'basics_done_b1', 'basics_done_b6', 'basics_done_b12', 'basics_first_game', 'basics_first_win', 'placement_done']);
/**
 * How a device first left the first visit's question: one of these, once, so together they are never more than those who
 * saw it. (Someone who went to another tab, came back and answered left it by the tab.)
 */
const FIRST_WAY: Counter[] = ['welcome_beginner', 'welcome_rules', 'welcome_player', 'welcome_puzzle', 'welcome_tab'];

/** `last`: when something was last counted on this device (kept on it, never sent). */
export type Device = { first?: string; last?: number; days?: string[]; once?: string[]; returned?: boolean; active?: boolean; described?: string; used?: { day: string; ms: number } };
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
    if (dev.first !== today) add(q, 'day', today, 'visit_back');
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
      if (dev.once!.includes(event) || (FIRST_WAY.includes(event) && FIRST_WAY.some((w) => dev.once!.includes(w)))) return dev;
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

/**
 * What firestore.rules can take of a queue at `now`: known counters, of a day from 90 days ago to 2 ahead (an hour less
 * on each side, for a clock that is a little off) and of a week of last year to next. One request sends them all, and one
 * that cannot be taken (a device back after months, a clock that was wrong) had the whole of it refused, today's too.
 */
export function sendable(q: Queue, now: number): Queue {
  const hour = 3600 * 1000;
  const dayOk = (k: string) => {
    const at = /^\d{4}-\d{2}-\d{2}$/.test(k) ? Date.parse(`${k}T00:00:00Z`) : NaN;
    return at > now - 90 * DAY + hour && at < now + 2 * DAY - hour;
  };
  const year = new Date(now).getUTCFullYear();
  const weekOk = (k: string) => /^\d{4}-W\d{2}$/.test(k) && Math.abs(Number(k.slice(0, 4)) - year) <= 1;
  const take = (from: Queue['day'], ok: (k: string) => boolean, known: readonly string[]) =>
    Object.fromEntries(
      Object.entries(from)
        .filter(([k]) => ok(k))
        .map(([k, c]) => [k, Object.fromEntries(Object.entries(c).filter(([name]) => known.includes(name)))]),
    );
  return { day: take(q.day, dayOk, DAY_COUNTERS), cohort: take(q.cohort, weekOk, COHORT_COUNTERS) };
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

/** The time the app was in sight in a day, in steps: each one counted once a day (the steps, in minutes). */
export const USE_STEPS = [2, 5, 15, 30] as const;

/**
 * `ms` more of the app in sight at `now`: what it adds to the queue (a step passed today), given what the device
 * remembers. Pure, for scripts/check-stats.ts.
 */
export function addUse(device: Device, q: Queue, ms: number, now: number): Device {
  const today = dayKey(now);
  const was = device.used?.day === today ? device.used.ms : 0;
  const is = was + Math.max(0, Math.min(ms, 60_000)); // one tick at most: a device asleep does not count as in use
  for (const m of USE_STEPS) if (was < m * 60_000 && is >= m * 60_000) add(q, 'day', today, `used_${m}m`);
  return { ...device, used: { day: today, ms: is } };
}
