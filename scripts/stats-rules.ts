// The blocks of firestore.rules for the anonymous counters, made from the lists in src/statsCore.ts, so the two never
// part: `node --experimental-strip-types scripts/stats-rules.ts --write` rewrites them in firestore.rules (then
// publish the rules, docs/google-login-setup.md); without --write it fails when they differ (scripts/check-stats.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { COHORT_COUNTERS, DAY_COUNTERS } from '../src/statsCore.ts';

const block = (collection: string, id: string, pattern: string, fields: readonly string[]) =>
  `    match /${collection}/{${id}} {\n` +
  `      allow create, update: if ${id}.matches('${pattern}')\n` +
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
  `      allow create, update: if ${id}.matches('${pattern}')\n` +
  `        && counter in [${fields.map((f) => `'${f}'`).join(', ')}]\n` +
  `        && request.resource.data.keys().hasOnly(['n'])\n` +
  `        && request.resource.data.n is int\n` +
  `        && request.resource.data.n >= (resource == null ? 0 : resource.data.n)\n` +
  `        && request.resource.data.n <= (resource == null ? 0 : resource.data.n) + 100;\n` +
  `      allow read, delete: if false;\n` +
  `    }\n`;

export function statsRules(rules: string): string {
  const start = rules.indexOf('    match /stats/{day} {');
  const end = rules.indexOf('    // everything else is closed');
  if (start < 0 || end < 0) throw new Error('firestore.rules: the counters blocks are not where expected');
  const made =
    block('stats', 'day', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', DAY_COUNTERS) +
    block('cohorts', 'week', '^[0-9]{4}-W[0-9]{2}$', COHORT_COUNTERS) +
    counterBlock('stats', 'day', '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', DAY_COUNTERS) +
    counterBlock('cohorts', 'week', '^[0-9]{4}-W[0-9]{2}$', COHORT_COUNTERS);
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
