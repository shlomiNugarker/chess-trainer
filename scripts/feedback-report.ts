// The feedback sent from the app (src/feedback.ts), newest first, with where it was written; and how many votes each
// place got. Read with an admin token (the rules let nobody read feedback): STATS_TOKEN, or `gcloud auth
// print-access-token` signed in as the project's owner. Against the emulator: STATS_EMULATOR=127.0.0.1:8080.
//
//   node --experimental-strip-types scripts/feedback-report.ts <firebase-project-id> [--since YYYY-MM-DD] [--delete <id>]
//
// --delete removes one (a feedback someone asked to delete, or a test one).
// Each run also deletes the feedback past its expireAt (a year after it was sent): the privacy page promises it, and a
// TTL policy would need billing on the project (the free plan has none), so the report does it.

import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const project = args.find((a) => !a.startsWith('--') && !/^\d{4}-/.test(a) && args[args.indexOf(a) - 1] !== '--delete') ?? process.env.VITE_FIREBASE_PROJECT_ID;
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (!project) {
  console.error('usage: node --experimental-strip-types scripts/feedback-report.ts <firebase-project-id> [--since YYYY-MM-DD] [--delete <id>]');
  process.exit(2);
}
const emulator = process.env.STATS_EMULATOR;
const base = emulator
  ? `http://${emulator}/v1/projects/${project}/databases/(default)/documents`
  : `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;

function token(): string {
  if (emulator) return 'owner';
  if (process.env.STATS_TOKEN) return process.env.STATS_TOKEN;
  try {
    return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
  } catch {
    console.error('No token: set STATS_TOKEN, or sign in to the Google Cloud CLI (gcloud auth login) as the project owner.');
    process.exit(2);
  }
}
const auth = { Authorization: `Bearer ${token()}` };

const del = flag('--delete');
if (del) {
  const res = await fetch(`${base}/feedback/${del}`, { method: 'DELETE', headers: auth });
  console.log(res.ok ? `deleted ${del}` : `could not delete ${del}: ${res.status}`);
  process.exit(res.ok ? 0 : 1);
}

type Row = { id: string; expireAt?: string; text: string; vote?: string; where: string; lang: string; device: string; version?: string; day: string; errors?: string };
const rows: Row[] = [];
let page = '';
do {
  const res = await fetch(`${base}/feedback?pageSize=300${page ? `&pageToken=${page}` : ''}`, { headers: auth });
  if (!res.ok) throw new Error(`feedback: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { documents?: { name: string; fields?: Record<string, { stringValue?: string; timestampValue?: string }> }[]; nextPageToken?: string };
  for (const d of body.documents ?? []) {
    const f = Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]) => [k, (v as { stringValue?: string; timestampValue?: string }).stringValue ?? (v as { timestampValue?: string }).timestampValue ?? ''])) as Omit<Row, 'id'>;
    rows.push({ id: d.name.split('/').pop()!, ...f });
  }
  page = body.nextPageToken ?? '';
} while (page);

// a year old: deleted (the privacy page says so)
const now = new Date().toISOString();
const expired = rows.filter((r) => r.expireAt && r.expireAt < now);
for (const r of expired) {
  const res = await fetch(`${base}/feedback/${r.id}`, { method: 'DELETE', headers: auth });
  if (!res.ok) console.error(`could not delete the expired ${r.id}: ${res.status}`);
}
if (expired.length) console.log(`Deleted ${expired.length} feedback older than a year.
`);
rows.splice(0, rows.length, ...rows.filter((r) => !expired.includes(r)));

const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
const since = flag('--since') ?? weekAgo;
// what anyone could write is printed in a terminal: its control characters (colours, cursor moves, a fake line) go
const plain = (t: string) => t.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '?');
const clean = (r: Row): Row => ({ ...r, text: plain(r.text ?? ''), where: plain(r.where ?? ''), day: plain(r.day ?? ''), errors: r.errors && plain(r.errors), version: r.version && plain(r.version) });
const shown = rows.filter((r) => r.day >= since).sort((a, b) => b.day.localeCompare(a.day)).map(clean);
console.log(`Feedback since ${since}: ${shown.length} (${rows.length} kept in all)\n`);
for (const r of shown) {
  const vote = r.vote === 'up' ? '👍' : r.vote === 'down' ? '👎' : '  ';
  console.log(`${r.day} ${vote} ${r.where}  [${r.lang}, ${r.device}${r.version ? `, ${r.version}` : ''}]  (${r.id})`);
  if (r.text) console.log(`    ${r.text.replace(/\n/g, '\n    ')}`);
  if (r.errors) console.log(`    errors: ${r.errors.split('\n').slice(3, 6).join(' | ')}`);
}
// where the votes went: a place with several 👎 is the one to look at
const by = new Map<string, { up: number; down: number; texts: number }>();
for (const r of shown) {
  const place = r.where.replace(/\/.*$/, '');
  const x = by.get(place) ?? { up: 0, down: 0, texts: 0 };
  if (r.vote === 'up') x.up++;
  if (r.vote === 'down') x.down++;
  if (r.text) x.texts++;
  by.set(place, x);
}
if (by.size) {
  console.log('\nBy place (👍 / 👎 / texts):');
  for (const [place, x] of [...by].sort((a, b) => b[1].down - a[1].down)) console.log(`  ${place.padEnd(24)} ${x.up} / ${x.down} / ${x.texts}`);
}
