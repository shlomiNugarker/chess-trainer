// The anonymous counts (src/stats.ts) as a weekly report: visits, new devices, how many came back in their first week,
// and how many of those came back to learn (the main measure), the first steps, and what was done.
//
//   node --experimental-strip-types scripts/stats-report.ts <firebase-project-id> [--days [--since YYYY-MM-DD]]
//
// The counters cannot be read under firestore.rules: the report uses an admin token, which the rules do not apply to.
// It is taken from STATS_TOKEN, or from `gcloud auth print-access-token` (Google Cloud CLI, signed in as the project's
// owner). Against the emulator (no token needed): STATS_EMULATOR=127.0.0.1:8080.

import { execSync } from 'node:child_process';
import { COHORT_COUNTERS, DAY_COUNTERS, weekKey } from '../src/statsCore.ts';

const project = process.argv[2] ?? process.env.VITE_FIREBASE_PROJECT_ID;
if (!project) {
  console.error('usage: node --experimental-strip-types scripts/stats-report.ts <firebase-project-id>');
  process.exit(2);
}
const emulator = process.env.STATS_EMULATOR;
const base = emulator
  ? `http://${emulator}/v1/projects/${project}/databases/(default)/documents`
  : `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;

function token(): string {
  if (emulator) return 'owner'; // the emulator's "admin" token
  if (process.env.STATS_TOKEN) return process.env.STATS_TOKEN;
  try {
    return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
  } catch {
    console.error('No token: set STATS_TOKEN, or sign in to the Google Cloud CLI (gcloud auth login) as the project owner.');
    process.exit(2);
  }
}

type Counts = Record<string, number>;
async function list(collection: string): Promise<Map<string, Counts>> {
  const out = new Map<string, Counts>();
  const auth = { Authorization: `Bearer ${token()}` };
  let page = '';
  do {
    const res = await fetch(`${base}/${collection}?pageSize=300${page ? `&pageToken=${page}` : ''}`, { headers: auth });
    if (!res.ok) throw new Error(`${collection}: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { documents?: { name: string; fields?: Record<string, { integerValue?: string }> }[]; nextPageToken?: string };
    for (const d of body.documents ?? []) {
      const counts: Counts = {};
      for (const [k, v] of Object.entries(d.fields ?? {})) counts[k] = Number(v.integerValue ?? 0);
      out.set(d.name.split('/').pop()!, counts);
    }
    page = body.nextPageToken ?? '';
  } while (page);
  return out;
}

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—');
const sum = (rows: Counts[], k: string) => rows.reduce((n, r) => n + (r[k] ?? 0), 0);

/** The counts of a collection: the old documents (all counters in one) plus the counters' own documents. */
async function counts(collection: string): Promise<Map<string, Counts>> {
  const out = await list(collection);
  // the parents of the counters' documents are not documents themselves: listed with showMissing
  const auth = { Authorization: `Bearer ${token()}` };
  const res = await fetch(`${base}/${collection}?pageSize=1000&showMissing=true&mask.fieldPaths=n`, { headers: auth });
  if (!res.ok) throw new Error(`${collection}: ${res.status} ${await res.text()}`);
  const ids = ((await res.json()) as { documents?: { name: string }[] }).documents?.map((d) => d.name.split('/').pop()!) ?? [];
  for (const id of ids) {
    const n = await list(`${collection}/${id}/n`);
    if (!n.size) continue;
    const c = out.get(id) ?? {};
    for (const [counter, fields] of n) c[counter] = (c[counter] ?? 0) + (fields.n ?? 0);
    out.set(id, c);
  }
  return out;
}

const days = await counts('stats');
const cohorts = await counts('cohorts');
if (!days.size) {
  console.log('No counts yet.');
  process.exit(0);
}

// by week of the day the things were done
const weeks = new Map<string, Counts[]>();
for (const [day, c] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
  const w = weekKey(day);
  weeks.set(w, [...(weeks.get(w) ?? []), c]);
}

console.log(`\nAnonymous counts, ${project} (${[...days.keys()].sort()[0]} to ${[...days.keys()].sort().at(-1)})\n`);
console.log('Week       visits  new   came back in 1st week   and learned (main measure)');
for (const [w, rows] of weeks) {
  const c = cohorts.get(w) ?? {};
  const n = c.new ?? 0;
  console.log(
    `${w}  ${String(sum(rows, 'visit')).padStart(6)}  ${String(n).padStart(4)}   ${`${c.returned ?? 0} (${pct(c.returned ?? 0, n)})`.padEnd(22)}  ${c.active ?? 0} (${pct(c.active ?? 0, n)})`,
  );
}
console.log('(a week\'s new devices, and how many of them came back: the last week is not over yet)');

const all = [...days.values()];
const n = (k: string) => sum(all, k);
const news = n('new');
const row = (label: string, k: string, of?: number, ofLabel = '') =>
  console.log(`  ${label.padEnd(34)} ${String(n(k)).padStart(6)}${of !== undefined ? `  ${pct(n(k), of)}${ofLabel ? ` ${ofLabel}` : ''}` : ''}`);
const section = (title: string) => console.log(`\n${title}`);

section('Arrivals: devices, and where they came from (each arrival from a link; the posts by their utm_source)');
row('visits (a device a day)', 'visit');
row('new devices', 'new');
row('visits back (first came another day)', 'visit_back', n('visit'), 'of visits');
for (const [label, k] of [['Chess Israel post', 'from_fb_chess'], ['second chess group post', 'from_fb_chess2'], ['parents (homeschool) post', 'from_fb_homeschool'], ['teachers post', 'from_fb_teachers'], ['posts in English', 'from_fb_en'], ['our page: Italian', 'from_page_italian'], ['our page: London', 'from_page_london'], ['our page: Caro-Kann', 'from_page_caro'], ['our page: Queen’s Gambit', 'from_page_qg'], ['our page: Sicilian', 'from_page_sicilian'], ['another link with utm', 'from_link_other'], ['a shared line', 'from_shared_line']])
  row(label, k);
row('phone / desktop', 'phone'); console.log(`  ${''.padEnd(34)} ${String(n('desktop')).padStart(6)}  desktop`);
row('opened from the installed app', 'installed');
row('installed now (Android, computers)', 'app_installed');
row('signed in with Google', 'signed_in');

section('Time in use (devices a day that kept the app in sight at least...)');
for (const m of [2, 5, 15, 30]) row(`${m} minutes`, `used_${m}m`, n('visit'), 'of visits');

section('First visit (of new devices)');
row('saw "Do you already know how to play?"', 'welcome_seen', news);
row('  answered: just starting', 'welcome_beginner', n('welcome_seen'), 'of those who saw it');
row('  answered: I know the rules', 'welcome_rules', n('welcome_seen'), 'of those who saw it');
row('  answered: I already play', 'welcome_player', n('welcome_seen'), 'of those who saw it');
row('  opened the puzzle instead', 'welcome_puzzle', n('welcome_seen'), 'of those who saw it');
row('  left by another tab', 'welcome_tab', n('welcome_seen'), 'of those who saw it');
row('chose openings', 'openings_chosen', news);
row('  the three recommended', 'openings_recommended', n('openings_chosen'), 'of those who chose');
row('  their own', 'openings_own', n('openings_chosen'), 'of those who chose');
row('  all of them', 'openings_all', n('openings_chosen'), 'of those who chose');

section('Openings: lines and tests');
row('looked at a line (devices)', 'line_viewed', news, 'of new');
row('tests started', 'test_started');
row('  finished', 'test_done', n('test_started'), 'of started');
row('  finished clean', 'test_clean', n('test_started'), 'of started');
row('  left before the end', 'test_left', n('test_started'), 'of started');
row('  wrong moves in tests', 'test_wrong');
row('devices that passed a first line', 'line_first_mastered');
row('lines refreshed', 'refresh_done');

section('Basics (devices, once each: how far they got)');
row('started', 'basics_started');
for (const [id, label] of [['a1', 'the goal and the board'], ['a2', 'the rook'], ['a4', 'the queen'], ['a6', 'all the pieces'], ['a8', 'capture and protect'], ['a10', 'out of check'], ['a12', 'stalemate'], ['a14', 'mate with two rooks'], ['a17', 'mate with the queen'], ['b1', 'B1 is it safe?'], ['b6', 'B6 defending'], ['b12', 'B12 the last lesson']])
  row(`  lesson ${id}: ${label}`, `basics_done_${id}`, n('basics_started'), 'of started');
row('placement test done', 'placement_done');
row('lessons finished (all)', 'basics_lesson_done');
row('read aloud (🔊 pressed)', 'speak_used');

section('The bot of Basics (games; the aim at 200-400: the learner wins half or more)');
const low = n('bot_low_win') + n('bot_low_loss') + n('bot_low_draw');
row('games at 200-400', 'bot_low_win', low, 'won'); console.log(`  ${''.padEnd(34)} ${String(low).padStart(6)}  games (lost ${n('bot_low_loss')}, drawn ${n('bot_low_draw')})`);
const high = n('bot_high_win') + n('bot_high_loss');
row('games at 600+', 'bot_high_win', high, 'won');
row('resigned', 'bot_resign');
row('first game / first win (devices)', 'basics_first_game'); console.log(`  ${''.padEnd(34)} ${String(n('basics_first_win')).padStart(6)}  first win`);
row('"find it yourself" opened', 'basics_moments_opened');
row('"I know this" pressed / passed', 'basics_skip_tried'); console.log(`  ${''.padEnd(34)} ${String(n('basics_skip_passed')).padStart(6)}  passed the quick check`);
row('"sure?" before a bad move', 'safety_nudge');

section('Play');
row('beginner offered the bot', 'playchoice_shown');
row('  chose the bot', 'playchoice_bot', n('playchoice_shown'), 'of shown');
row('  chose the training', 'playchoice_training', n('playchoice_shown'), 'of shown');
row('training games / regular games', 'game_train'); console.log(`  ${''.padEnd(34)} ${String(n('game_play')).padStart(6)}  regular`);
row('coach corrections', 'correction');
row('games ended (mate or draw)', 'game_finished');
row('branch added in Play', 'branch_added_in_play');

section('Practice');
const tried = n('puzzle_solved') + n('puzzle_missed');
row('puzzles solved', 'puzzle_solved', tried, 'of tried');
row('puzzles with a hint', 'puzzle_hint', tried, 'of tried');
row('solutions shown', 'puzzle_solution', tried, 'of tried');
row('rushes / themes chosen', 'rush_done'); console.log(`  ${''.padEnd(34)} ${String(n('puzzle_theme')).padStart(6)}  themes`);
row('positions practised (My mistakes)', 'mistake_reviewed');

section('My games');
row('loads from Chess.com', 'games_chesscom');
row('loads from Lichess', 'games_lichess');
row('loads that failed', 'games_load_failed');
row('games reviewed', 'game_reviewed');
row('PGN exported', 'pgn_exported');

section('Trouble, language, feedback');
row('a screen fell ("something went wrong")', 'screen_error');
row('the engine did not load', 'engine_failed');
row('the page was translated by the browser', 'page_translated');
row('language changed', 'lang_changed');
row('visits in he / en / es', 'lang_he'); console.log(`  ${''.padEnd(34)} ${String(n('lang_en')).padStart(6)} en, ${n('lang_es')} es`);
row('feedback sent', 'feedback_sent');

const unknown = [...days.values(), ...cohorts.values()].flatMap((c) => Object.keys(c)).filter((k) => !(DAY_COUNTERS as readonly string[]).includes(k) && !(COHORT_COUNTERS as readonly string[]).includes(k));
if (unknown.length) console.log('\nUnknown counters (from an older version?):', [...new Set(unknown)].join(', '));

// --days: every counter, a column a day (from --since, default the last 14 days)
if (process.argv.includes('--days')) {
  const since = process.argv[process.argv.indexOf('--since') + 1] ?? new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
  const ds = [...days.keys()].filter((d) => d >= (process.argv.includes('--since') ? since : new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10))).sort();
  console.log(`\nBy day ${ds.map((d) => d.slice(5)).join(' ').padStart(30)}`);
  for (const k of DAY_COUNTERS) {
    const r = ds.map((d) => days.get(d)?.[k] ?? 0);
    if (r.some(Boolean)) console.log(`  ${k.padEnd(22)} ${r.map((x) => String(x).padStart(5)).join(' ')}   = ${r.reduce((a, b) => a + b, 0)}`);
  }
}
console.log('\nA device that clears its storage counts as new again: these are estimates. Counters added on 12 Dec 2026 start at 0 then.');
