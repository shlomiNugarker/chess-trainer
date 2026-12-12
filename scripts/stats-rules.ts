// The blocks of firestore.rules for the anonymous counters, made from the lists in src/statsCore.ts, so the two never
// part: `node --experimental-strip-types scripts/stats-rules.ts --write` rewrites them in firestore.rules (then
// publish the rules, docs/google-login-setup.md); without --write it fails when they differ (scripts/check-stats.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { COHORT_COUNTERS, DAY_COUNTERS, LEGACY_DAY_COUNTERS } from '../src/statsCore.ts';

// Only days and weeks around now (recentDay, recentWeek): any date would let a script make documents without end
const recent = (id: string) => (id === 'day' ? `recentDay(day)` : `recentWeek(week)`);
const DATES = `    // A day from 90 days ago (a device that was offline) to 2 days ahead (a time zone, a clock a little fast). A date
    // that does not exist is an error, which refuses the write.
    function recentDay(day) {
      let p = day.split('-');
      let at = timestamp.date(int(p[0]), int(p[1]), int(p[2]));
      return at > request.time - duration.value(90, 'd') && at < request.time + duration.value(2, 'd');
    }
    function recentWeek(week) {
      let year = int(week.split('-W')[0]);
      return year >= request.time.year() - 1 && year <= request.time.year() + 1;
    }
`;

const block = (collection: string, id: string, pattern: string, fields: readonly string[]) =>
  `    match /${collection}/{${id}} {\n` +
  `      allow create, update: if ${id}.matches('${pattern}') && ${recent(id)}\n` +
  `        && request.resource.data.keys().hasOnly([${fields.map((f) => `'${f}'`).join(', ')}])\n` +
  // an update keeps every counter already there: a write may not remove one (grew() alone lets a missing field pass)
  `        && (resource == null || request.resource.data.keys().hasAll(resource.data.keys()))\n` +
  `        && ${fields.map((f) => `grew('${f}')`).join('\n        && ')};\n` +
  `      allow read, delete: if false;\n` +
  `    }\n`;

// One document per counter (stats/{day}/n/{counter}, statsCore.ts): the rule checks one number, whatever the
// number of counters. The old blocks (all the counters of a day in one document) stay for the versions of the app
// still cached on devices; they accept the few counters such a version sends at once.
const counterBlock = (collection: string, id: string, pattern: string, fields: readonly string[]) =>
  `    match /${collection}/{${id}}/n/{counter} {\n` +
  `      allow create, update: if ${id}.matches('${pattern}') && ${recent(id)}\n` +
  `        && counter in [${fields.map((f) => `'${f}'`).join(', ')}]\n` +
  `        && request.resource.data.keys().hasOnly(['n'])\n` +
  `        && request.resource.data.n is int\n` +
  `        && request.resource.data.n >= (resource == null ? 0 : resource.data.n)\n` +
  `        && request.resource.data.n <= (resource == null ? 0 : resource.data.n) + 100;\n` +
  `      allow read, delete: if false;\n` +
  `    }\n`;

export function statsRules(rules: string): string {
  const dates = rules.indexOf('    // A day from 90 days ago');
  const start = dates >= 0 ? dates : rules.indexOf('    match /stats/{day} {');
  const end = rules.indexOf('    // everything else is closed');
  if (start < 0 || end < 0) throw new Error('firestore.rules: the counters blocks are not where expected');
  const made =
    DATES +
    block('stats', 'day', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', LEGACY_DAY_COUNTERS) + // the old layout: its counters as they were
    block('cohorts', 'week', '^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$', COHORT_COUNTERS) +
    counterBlock('stats', 'day', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', DAY_COUNTERS) +
    counterBlock('cohorts', 'week', '^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$', COHORT_COUNTERS);
  return rules.slice(0, start) + made + rules.slice(end);
}

if (process.argv[1]?.endsWith('stats-rules.ts')) {
  const now = readFileSync('firestore.rules', 'utf8').replace(/\r\n/g, '\n');
  const made = statsRules(now);
  if (process.argv.includes('--write')) {
    writeFileSync('firestore.rules', made);
    console.log(made === now ? 'firestore.rules: already up to date' : 'firestore.rules: rewritten — publish it (docs/google-login-setup.md)');
  } else if (made !== now) {
    console.error('firestore.rules does not match src/statsCore.ts: node --experimental-strip-types scripts/stats-rules.ts --write');
    process.exit(1);
  }
}
