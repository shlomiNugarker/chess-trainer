// The anonymous counts (src/statsCore.ts): a visit a day, the week of a first visit, coming back in the first week,
// the first steps counted once, and a request that holds counters and numbers only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COHORT_COUNTERS, DAY_COUNTERS, LEGACY_DAY_COUNTERS, MAX_STEP, addUse, commitBody, dayKey, record, weekKey, type Queue } from '../src/statsCore.ts';
import { arrivalSource, fromPage } from '../src/arrival.ts';
import { statsRules } from './stats-rules.ts';

const q = (): Queue => ({ day: {}, cohort: {} });
const at = (s: string) => Date.parse(s + 'T10:00:00');

// ISO weeks, also across a new year
assert.equal(weekKey('2026-12-02'), '2026-W49');
assert.equal(weekKey('2026-12-28'), '2026-W53');
assert.equal(weekKey('2027-01-03'), '2026-W53'); // a Sunday: still the week of 31 Dec
assert.equal(weekKey('2027-01-04'), '2027-W01');
assert.equal(weekKey('2025-12-29'), '2026-W01'); // a Monday whose Thursday is in 2026
assert.equal(dayKey(at('2026-12-02')), '2026-12-02');

// a first visit: new (that day and its week) and a visit; the same day again adds nothing
let queue = q();
let dev = record({}, queue, null, at('2026-12-02'), ['lang_he', 'phone']);
assert.deepEqual(queue.day['2026-12-02'], { new: 1, visit: 1, lang_he: 1, phone: 1 });
assert.deepEqual(queue.cohort['2026-W49'], { new: 1 });
dev = record(dev, queue, null, at('2026-12-02'), ['lang_he', 'phone']);
assert.deepEqual(queue.day['2026-12-02'], { new: 1, visit: 1, lang_he: 1, phone: 1 });

// something counted before the visit's language and device are known: they are still counted, once that day
queue = q();
let early = record({}, queue, 'line_viewed', at('2026-12-10'));
early = record(early, queue, null, at('2026-12-10'), ['lang_es', 'desktop']);
record(early, queue, null, at('2026-12-10'), ['lang_es', 'desktop']);
assert.deepEqual(queue.day['2026-12-10'], { new: 1, visit: 1, line_viewed: 1, lang_es: 1, desktop: 1 });

// learning on day 0 is not "coming back"
dev = record(dev, queue, 'test_done', at('2026-12-02'));
assert.equal(queue.day['2026-12-02'].active_w1, undefined);
assert.equal(queue.day['2026-12-02'].test_done, 1);

// back on day 3: returned (that day, and the week of the first visit), once; learning: active, once
queue = q();
dev = record(dev, queue, null, at('2026-12-05'));
assert.equal(queue.day['2026-12-05'].returned_w1, 1);
assert.deepEqual(queue.cohort, { '2026-W49': { returned: 1 } });
dev = record(dev, queue, 'line_viewed', at('2026-12-05'));
assert.equal(queue.day['2026-12-05'].active_w1, undefined); // looking at a line is not learning
dev = record(dev, queue, 'puzzle_solved', at('2026-12-05'));
dev = record(dev, queue, 'puzzle_solved', at('2026-12-06'));
assert.equal(queue.day['2026-12-05'].active_w1, 1);
assert.deepEqual(queue.cohort['2026-W49'], { returned: 1, active: 1 });
assert.equal(queue.day['2026-12-06'].active_w1, undefined);

// a first evening that goes on past midnight: a visit on the new day, but not a coming back, and learning in it is not
// either; the next morning is
const nq = q();
let night = record({}, nq, 'puzzle_solved', Date.parse('2026-12-09T23:50:00'));
night = record(night, nq, 'puzzle_solved', Date.parse('2026-12-10T00:10:00'));
assert.equal(nq.day['2026-12-10'].visit, 1);
assert.equal(nq.day['2026-12-10'].returned_w1, undefined);
assert.equal(nq.day['2026-12-10'].active_w1, undefined);
night = record(night, nq, null, Date.parse('2026-12-10T09:00:00'));
assert.equal(nq.day['2026-12-10'].returned_w1, 1);
record(night, nq, 'puzzle_solved', Date.parse('2026-12-10T09:05:00'));
assert.equal(nq.day['2026-12-10'].active_w1, 1);
assert.deepEqual(nq.cohort['2026-W50'], { new: 1, returned: 1, active: 1 });

// a first step is counted once per device
dev = record(dev, queue, 'line_viewed', at('2026-12-06'));
assert.equal(queue.day['2026-12-06'].line_viewed, undefined);

// the first visit's question: how it was left, once and one way only, so the ways are never more than those who saw it
{
  const wq = q();
  let d = record({}, wq, 'welcome_seen', at('2026-12-17'));
  for (const way of ['welcome_tab', 'welcome_beginner', 'welcome_puzzle', 'welcome_tab'] as const) {
    d = record(d, wq, 'welcome_seen', at('2026-12-17'));
    d = record(d, wq, way, at('2026-12-17'));
  }
  assert.deepEqual(wq.day['2026-12-17'], { new: 1, visit: 1, welcome_seen: 1, welcome_tab: 1 });
  for (const way of ['welcome_beginner', 'welcome_rules', 'welcome_player', 'welcome_puzzle', 'welcome_tab'] as const) {
    const one = q();
    record(record({}, one, way, at('2026-12-17')), one, way, at('2026-12-18'));
    assert.equal(one.day['2026-12-17'][way], 1, way);
    assert.equal(one.day['2026-12-18'][way], undefined, way);
  }
}

// back only on day 8: not "in the first week"
queue = q();
let late = record({}, queue, null, at('2026-12-01'));
late = record(late, queue, null, at('2026-12-09'));
record(late, queue, 'test_done', at('2026-12-09'));
assert.equal(queue.day['2026-12-09'].returned_w1, undefined);
assert.equal(queue.day['2026-12-09'].active_w1, undefined);
assert.equal(queue.cohort['2026-W49'].returned, undefined);

// the request: counters of the lists only, whole numbers, at most MAX_STEP, no id of any kind
queue = q();
let d = record({}, queue, null, at('2026-12-02'), ['lang_en', 'desktop']);
for (let i = 0; i < 150; i++) d = record(d, queue, 'puzzle_solved', at('2026-12-02'));
const body = commitBody('demo-chess', queue);
const json = JSON.stringify(body);
// one small document per counter (stats/{day}/n/{counter}): a write adds to its one field, n
for (const w of body.writes) {
  const path = w.transform.document.split('/documents/')[1];
  const m = path.match(/^(stats\/\d{4}-\d{2}-\d{2}|cohorts\/\d{4}-W\d{2})\/n\/([a-z0-9_]+)$/);
  assert.ok(m, path);
  const allowed: readonly string[] = path.startsWith('stats/') ? DAY_COUNTERS : COHORT_COUNTERS;
  assert.ok(allowed.includes(m![2]), m![2]);
  assert.equal(w.transform.fieldTransforms.length, 1);
  assert.equal(w.transform.fieldTransforms[0].fieldPath, 'n');
  const n = Number(w.transform.fieldTransforms[0].increment.integerValue);
  assert.ok(Number.isInteger(n) && n >= 1 && n <= MAX_STEP, `${path}: ${n}`);
}
const solved = body.writes.find((w) => w.transform.document.endsWith('/stats/2026-12-02/n/puzzle_solved'))!;
assert.equal(solved.transform.fieldTransforms[0].increment.integerValue, String(MAX_STEP));
assert.ok(!/uid|user|id"|name|url|fen/i.test(json.replace(/"(transform|document|fieldTransforms|fieldPath|increment|integerValue|writes)"/g, '')), json);

// a visit on another day than the first: "back", on the first day: not
{
  const vq = q();
  let d = record({}, vq, null, at('2026-12-02'));
  d = record(d, vq, null, at('2026-12-02'));
  assert.equal(vq.day['2026-12-02'].visit_back, undefined);
  d = record(d, vq, null, at('2026-12-20'));
  record(d, vq, null, at('2026-12-20'));
  assert.equal(vq.day['2026-12-20'].visit_back, 1, 'back on another day, once that day');
}
// the time in sight: each step once a day, a long gap (asleep) is not use, a new day starts from 0
{
  const uq = q();
  let d = {};
  const t0 = Date.parse('2026-12-02T10:00:00');
  for (let i = 0; i < 8; i++) d = addUse(d, uq, 15_000, t0 + i * 15_000); // 2 minutes
  assert.deepEqual(uq.day['2026-12-02'], { used_2m: 1 });
  d = addUse(d, uq, 3_600_000, t0 + 3_600_000); // a gap of an hour counts as one tick at most
  assert.equal((uq.day['2026-12-02'] as Record<string, number>).used_5m, undefined);
  for (let i = 0; i < 120; i++) d = addUse(d, uq, 15_000, t0 + 4_000_000 + i * 15_000);
  assert.deepEqual(uq.day['2026-12-02'], { used_2m: 1, used_5m: 1, used_15m: 1, used_30m: 1 });
  addUse(d, uq, 15_000, Date.parse('2026-12-03T10:00:00'));
  assert.equal(uq.day['2026-12-03'], undefined, 'a new day starts again');
}
// where an arrival came from: the posts' links, anything else, a shared line, nothing
assert.equal(arrivalSource('?lang=he&basics=1&utm_source=fb-homeschool'), 'from_fb_homeschool');
assert.equal(arrivalSource('?utm_source=fb-chess-group2&tab=drill'), 'from_fb_chess2');
assert.equal(arrivalSource('?utm_source=fb-en-group'), 'from_fb_en');
assert.equal(arrivalSource('?utm_source=reddit'), 'from_link_other');
assert.equal(arrivalSource('?line=london%2Fmain'), 'from_shared_line');
assert.equal(arrivalSource(''), null);
// our pages about openings: a counter each, also with a line in the link; one that is not known counts as another link
for (const p of ['italian', 'london', 'caro', 'qg', 'sicilian']) {
  assert.equal(arrivalSource(`?lang=he&line=x%2Fy&utm_source=page-${p}`), `from_page_${p}`);
  assert.ok((DAY_COUNTERS as readonly string[]).includes(`from_page_${p}`), p);
  assert.ok(!(LEGACY_DAY_COUNTERS as readonly string[]).includes(`from_page_${p}`), p);
}
assert.equal(arrivalSource('?utm_source=page-other'), 'from_link_other');
assert.ok(fromPage('?utm_source=page-other') && !fromPage('?utm_source=fb-en') && !fromPage('?line=london'));
for (const c of ['from_fb_chess', 'from_fb_chess2', 'from_fb_homeschool', 'from_fb_teachers', 'from_fb_en', 'from_link_other', 'from_shared_line'])
  assert.ok((DAY_COUNTERS as readonly string[]).includes(c), c);
// the old layout keeps the counters it had: a version cached on a device sends no other
assert.equal(LEGACY_DAY_COUNTERS.length, 52);
assert.equal(LEGACY_DAY_COUNTERS.at(-1), 'installed');

// firestore.rules lists exactly these counters (scripts/stats-rules.ts --write makes them so)
const rules = readFileSync('firestore.rules', 'utf8').split(String.fromCharCode(13)).join(''); // CRLF on Windows checkouts
assert.equal(statsRules(rules), rules, 'firestore.rules does not match src/statsCore.ts: node --experimental-strip-types scripts/stats-rules.ts --write');

console.log('check-stats: all good');
