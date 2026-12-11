// The anonymous counts (src/stats.ts) as a weekly report: visits, new devices, how many came back in their first week,
// and how many of those came back to learn (the main measure), the first steps, and what was done.
//
//   node --experimental-strip-types scripts/stats-report.ts <firebase-project-id>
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
console.log('(a week\'s new devices, and how many of them came back: the last week is not over yet)\n');

const all = [...days.values()];
const news = sum(all, 'new');
console.log('First steps of a new device');
for (const k of ['welcome_seen', 'welcome_beginner', 'welcome_rules', 'welcome_player', 'openings_chosen', 'line_viewed'] as const) console.log(`  ${k.padEnd(18)} ${String(sum(all, k)).padStart(6)}  ${pct(sum(all, k), news)} of new`);
console.log('\nWhat was done (all days)');
for (const k of DAY_COUNTERS.filter((k) => !['visit', 'new', 'returned_w1', 'active_w1', 'openings_chosen', 'line_viewed'].includes(k) && !k.startsWith('welcome_')))
  console.log(`  ${k.padEnd(18)} ${String(sum(all, k)).padStart(6)}`);
const unknown = [...days.values(), ...cohorts.values()].flatMap((c) => Object.keys(c)).filter((k) => !(DAY_COUNTERS as readonly string[]).includes(k) && !(COHORT_COUNTERS as readonly string[]).includes(k));
if (unknown.length) console.log('\nUnknown counters (from an older version?):', [...new Set(unknown)].join(', '));
console.log('\nA device that clears its storage counts as new again: these are estimates.');
