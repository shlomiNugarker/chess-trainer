// What leaves the device, and what comes to it, when something fails: the counts and the feedback (no network, App
// Check's token missing, a page closed in the middle), and the sync on a device with no room. The app's own modules, with
// the network, App Check and Firebase as stand-ins (app-modules.ts).
//   node --experimental-strip-types scripts/check-sending.ts
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { Storage, local, session } from './app-modules.ts';

globalThis.APP_ENV = { VITE_FIREBASE_API_KEY: 'k', VITE_FIREBASE_PROJECT_ID: 'demo-chess', VITE_FIREBASE_APP_ID: 'a', VITE_RECAPTCHA_SITE_KEY: 's', VITE_ON_VERCEL: '1', PROD: '1' };
const world = globalThis as unknown as { token: string | null; cloud: unknown; onUser: (u: unknown) => void };
world.token = null;
globalThis.APP_STUBS = {
  '/src/appCheck.ts': "export const appCheckHeaders = async () => (globalThis.token ? { 'X-Firebase-AppCheck': globalThis.token } : {}); export const startAppCheck = async () => null;",
  '/@vercel/analytics/dist/index.mjs': 'export const inject = (o) => (globalThis.views = o);',
  '/src/earlyChanges.ts': 'export const takeEarlyChanges = () => globalThis.early ?? [];', // (the real one: at the end)
  // the account's document, as the merge function leaves it
  '/src/firebase.ts': `export const watchUser = (cb) => (globalThis.onUser = cb); export const signOut = async () => {};
    export const mergeDoc = async (uid, merge) => { const next = merge(globalThis.cloud); if (next) globalThis.cloud = next; };`,
};
mock.timers.enable({ apis: ['setTimeout'] });
const plainSet = Storage.prototype.setItem; // before cloud.ts wraps it
const turns = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
/** The requests that went out, and the answer they get: a status, or no network. */
type Sent = { url: string; token: boolean; body: string };
let sent: Sent[] = [];
let answer: (s: Sent) => number | 'offline' = () => 200;
globalThis.fetch = (async (url: string, init: RequestInit) => {
  const s = { url, token: 'X-Firebase-AppCheck' in (init.headers as object), body: String(init.body) };
  sent.push(s);
  const a = answer(s);
  if (a === 'offline') throw new TypeError('Failed to fetch');
  return new Response('{}', { status: a });
}) as typeof fetch;
/** App Check enforced: a request without the token is refused. */
const enforced = (s: Sent) => (s.token ? 200 : 403);
const P = 'chess-trainer:';
const read = (k: string) => JSON.parse(local.getItem(P + k) ?? 'null');

// ---- the counts ----
const stats = await import('../src/stats.ts');
const queued = () => Object.values((read('stats-queue')?.day ?? {}) as Record<string, Record<string, number>>).reduce((n, d) => n + (d.puzzle_solved ?? 0), 0);
for (const status of [403, 401]) {
  local.items.clear();
  sent = [];
  world.token = null;
  answer = (s) => (s.token ? 200 : status);
  stats.count('puzzle_solved');
  await stats.flush();
  assert.equal(queued(), 1, `${status} without a token: the counts wait`);
  if (status === 403) {
    assert.equal(sent.length, 1);
    await stats.flush(); // the page hidden: another without a token would be refused too, and be lost if the page closes
    assert.equal(sent.length, 1, 'no second request without a token in this page');
    world.token = 't';
    mock.timers.tick(65_000); // the token came: tried again by itself
    await turns();
    assert.deepEqual([sent.length, queued()], [2, 0], 'sent with the token, once');
  } else {
    world.token = 't';
    await stats.flush();
    assert.equal(queued(), 0);
  }
}
// with a token, a refusal is for good; a server that fails is not
answer = () => 403;
stats.count('puzzle_solved');
await stats.flush();
assert.equal(queued(), 0, 'refused with a token: dropped');
answer = () => 503;
stats.count('puzzle_solved');
await stats.flush();
assert.equal(queued(), 1, 'the server failing: they wait');
// a page reloaded or left while the request is out: keepalive delivers it, but the page's fetch is rejected too; put
// back, the next page would send the same counts again. A reload: the rejection after pagehide.
answer = () => { window.dispatchEvent(new Event('pagehide')); return 'offline'; };
stats.count('puzzle_solved');
await stats.flush();
mock.timers.tick(0);
assert.equal(queued(), 0, 'reloaded while out: not put back');
// another site: the rejection in the middle of pagehide's listeners, so its catch runs before a listener added after an
// earlier one (Firebase's, an extension's)
{
  const plain = globalThis.fetch;
  let reject = () => {};
  globalThis.fetch = (() => new Promise((_, no) => (reject = () => no(new TypeError('Failed to fetch'))))) as typeof fetch;
  stats.count('puzzle_solved');
  const out = stats.flush();
  await turns();
  reject();
  await turns(); // the catch, between two listeners
  window.dispatchEvent(new Event('pagehide'));
  await out;
  assert.equal(queued(), 0, 'left for another site while out: not put back');
  mock.timers.tick(0); // the page back from the back-forward cache runs what was waiting
  assert.equal(queued(), 0, 'nor once it is back from the back-forward cache');
  globalThis.fetch = plain;
}
// that page, now open and offline: a new request's counts wait
answer = () => 'offline';
stats.count('puzzle_solved');
await stats.flush();
mock.timers.tick(0);
assert.equal(queued(), 1, 'offline in an open page, after a page that came back: they wait');
// the cap holds, also for what comes back
local.setItem(P + 'stats-queue', JSON.stringify({ day: { [new Date().toISOString().slice(0, 10)]: { puzzle_solved: 150 } }, cohort: {} }));
for (let i = 0; i < 40; i++) stats.count('puzzle_solved');
await stats.flush();
assert.ok(queued() <= 200);
// a day the rules refuse (months old, a clock that was wrong) does not take today's counts with it
answer = () => 200;
sent = [];
local.items.clear();
stats.count('puzzle_solved');
const q = read('stats-queue');
local.setItem(P + 'stats-queue', JSON.stringify({ day: { ...q.day, '2020-01-01': { visit: 1 }, '2099-01-01': { visit: 1 } }, cohort: { ...q.cohort, '2020-W01': { new: 1 } } }));
await stats.flush();
assert.equal(sent.length, 1);
assert.ok(sent[0].body.includes('puzzle_solved') && !/2020-|2099-/.test(sent[0].body), 'only the days that can be taken');
assert.equal(read('stats-queue') && Object.keys(read('stats-queue').day).length, 0);

// ---- the page views (Vercel's script: it knows nothing of the app's switch) ----
const views = globalThis as unknown as { views?: { beforeSend: (e: unknown) => unknown } };
const { startPageViews } = await import('../src/pageViews.ts');
const view = { type: 'pageview', url: 'https://app.example/' };
local.items.clear();
stats.setStatsOff(true);
await startPageViews();
assert.equal(views.views, undefined, 'turned off: not loaded');
stats.setStatsOff(false);
Object.assign(navigator, { globalPrivacyControl: true });
await startPageViews();
assert.equal(views.views, undefined, 'the browser asks not to be tracked: not loaded');
Object.assign(navigator, { globalPrivacyControl: false });
const loading = startPageViews();
stats.setStatsOff(true);
await loading;
assert.equal(views.views, undefined, 'turned off while it was on its way');
stats.setStatsOff(false);
await startPageViews();
assert.equal(views.views!.beforeSend(view), view);
stats.setStatsOff(true);
assert.equal(views.views!.beforeSend(view), null, 'turned off in an open page: nothing more goes');

// ---- a feedback ----
const fb = await import('../src/feedback.ts');
const write = (text: string) => fb.makeFeedback({ text, where: 'qa', lang: 'en', withErrors: false });
const waiting = () => ((read('feedback-queue') ?? []) as { text: string }[]).map((x) => x.text);
const start = (a: typeof answer, token: string | null = 't') => { local.items.clear(); sent = []; answer = a; world.token = token; };
start(() => 200);
assert.equal(await fb.sendFeedback(write('one')), 'sent');
assert.deepEqual(waiting(), []);
// on the device before the request: a page closed while it is out loses nothing, and the same one sent again is the same
// document (the server has it already: 409)
let during: string[] = [];
start(() => { during = waiting(); return 200; });
const two = write('two');
await fb.sendFeedback(two);
assert.deepEqual(during, ['two']);
local.setItem(P + 'feedback-queue', JSON.stringify([two])); // closed before the answer: it is still there
answer = () => 409;
await fb.flushFeedback();
assert.equal(new Set(sent.map((s) => s.url)).size, 1, 'the same document');
assert.match(sent[0].url, /documentId=[0-9a-f]{24}&/);
assert.deepEqual(waiting(), []);
assert.notEqual(fb.docId(two), fb.docId({ ...two, text: 'three' }));
assert.equal(fb.docId(two), fb.docId(JSON.parse(JSON.stringify(two))));
// no token, and App Check enforced: it waits, and goes by itself when the token is there
start(enforced, null);
assert.equal(await fb.sendFeedback(write('four')), 'queued');
assert.deepEqual(waiting(), ['four']);
world.token = 't';
mock.timers.tick(65_000);
await turns();
assert.deepEqual([waiting(), sent.length], [[], 2]);
// refused with a token: said, and not sent again behind the user's back
start(() => 403);
assert.equal(await fb.sendFeedback(write('five')), 'refused');
assert.deepEqual(waiting(), []);
// offline on a device with no room: it is not kept, so it is not "kept on this device"
start(() => 'offline');
local.room = 10;
assert.equal(await fb.sendFeedback(write('six')), 'refused');
local.room = Infinity;
// the app comes up while one is being sent: it is not sent twice, and one written during the sending stays
start(() => 200);
const seven = write('seven');
await Promise.all([fb.sendFeedback(seven), fb.flushFeedback()]);
assert.equal(sent.length, 1, 'in one request');
start(() => 'offline');
for (let i = 0; i < 12; i++) await fb.sendFeedback(write(`f${i}`));
assert.equal(waiting().length, 10, 'ten at most, the latest');
let later: Promise<unknown> | null = null;
answer = () => { later ??= fb.sendFeedback(write('meanwhile')); return 200; };
await fb.flushFeedback();
await later;
assert.deepEqual(waiting(), []);
assert.equal(new Set(sent.filter((s) => s.body.includes('meanwhile')).map((s) => s.url)).size, 1);
// one refused in the middle of the queue does not stop the others
start(() => 200);
local.setItem(P + 'feedback-queue', JSON.stringify([write('a'), write('bad'), write('c')]));
answer = (s) => (s.body.includes('bad') ? 400 : s.body.includes('"c"') ? 503 : 200);
await fb.flushFeedback();
assert.deepEqual(waiting(), ['c']);

// ---- the sync, on a device whose storage is full ----
local.items.clear();
session.items.clear();
let reloads = 0;
Object.assign(globalThis.location, { reload: () => void reloads++ });
const when = (k: string, t: number) => ({ [k]: t });
world.cloud = { data: { 'chesscom-user': '"the-new-name"', mistakes: JSON.stringify([{ fen: 'x'.repeat(4000), repertoire: 'r', at: 5, due: 5 }]) }, stamps: { ...when('chesscom-user', 200), ...when('mistakes', 200) }, updatedAt: 1 };
local.setItem(P + 'cloud-signed-in', '1');
local.setItem(P + 'cloud-owner', 'me');
local.setItem(P + 'cloud-last-sync', '1');
local.setItem(P + 'chesscom-user', '"old"');
local.setItem(P + 'sync-stamps', JSON.stringify({ [P + 'chesscom-user']: 100 }));
const cloud = await import('../src/cloud.ts');
cloud.startCloud();
await turns();
const size = () => [...local.items].reduce((n, [k, v]) => n + k.length + v.length, 0);
local.room = size() + 200; // room for the name, not for the positions
world.onUser({ uid: 'me', name: '', email: '', photo: '' });
await turns();
assert.equal(reloads, 1, 'what did fit is shown: one reload');
for (let page = 0; page < 5; page++) await cloud.sync(true);
assert.equal(reloads, 1, 'and no more of them');
assert.equal(local.getItem(P + 'mistakes'), null);
assert.equal(read('sync-stamps')[P + 'mistakes'], undefined, 'what was not kept has no new stamp');
// no room for anything: the newer name of the cloud stays the newer one
local.setItem(P + 'chesscom-user', '"old"');
local.setItem(P + 'sync-stamps', JSON.stringify({ [P + 'chesscom-user']: 100 }));
local.room = size() - 1;
for (let page = 0; page < 5; page++) await cloud.sync(true);
assert.equal(reloads, 1);
assert.equal((world.cloud as { data: Record<string, string> }).data['chesscom-user'], '"the-new-name"');
assert.equal(read('cloud-last-sync'), 1, 'not called a sync');
// room again: all of it comes
local.room = Infinity;
await cloud.sync(true);
assert.equal(reloads, 2);
assert.deepEqual([read('chesscom-user'), read('mistakes').length], ['the-new-name', 1]);

// ---- the first sync of a device, with no room for all of the account's data ----
type Doc = { data: Record<string, string>; stamps: Record<string, number> } | null;
const doc = () => world.cloud as Doc;
/** A page opened on a device signing in for the first time, with `room` left after what it has. */
async function firstSignIn(page: string, room: number) {
  local.items.clear();
  local.room = Infinity;
  session.items.clear();
  Storage.prototype.setItem = plainSet;
  for (const [k, v] of [['skill', '3'], ['cloud-signed-in', '1'], ['cloud-owner', 'me']]) local.items.set(P + k, v);
  world.cloud = { data: { skill: '7', mistakes: JSON.stringify([{ fen: 'x'.repeat(4000), repertoire: 'r', at: 5, due: 5 }]) }, stamps: { skill: 200 }, updatedAt: 1 };
  const c = (await import(`../src/cloud.ts?${page}`)) as typeof cloud;
  c.startCloud();
  await turns();
  local.room = size() + room;
  world.onUser({ uid: 'me', name: '', email: '', photo: '' });
  await turns();
  return c;
}
// the account's setting wins once, at the first sync; changed here after it, it stays changed, here and in the cloud
let c = await firstSignIn('small', 400);
assert.deepEqual([read('skill'), read('mistakes'), read('cloud-last-sync')], [7, null, null], 'the setting fitted, the positions did not');
local.setItem(P + 'skill', '5');
await c.sync(true);
assert.deepEqual([read('skill'), doc()!.data.skill], [5, '5'], 'changed here after the first sync: not put back');
// the account deleted on another device: this one, which never had room for all of it, does not write it again
world.cloud = null;
await c.sync(true);
await turns();
assert.equal(doc(), null, 'deleted data does not come back');
assert.equal(read('cloud-signed-in'), null);
assert.equal(read('skill'), 5, 'the progress here stays');
// a setting that did not fit: the cloud's stays the one that counts, also when neither has a time
c = await firstSignIn('setting', 400);
world.cloud = { data: { 'chesscom-user': JSON.stringify('n'.repeat(900)) }, stamps: {}, updatedAt: 1 };
local.items.set(P + 'chesscom-user', '"old"');
for (const k of ['cloud-joined', 'cloud-last-sync', 'sync-stamps']) local.items.delete(P + k);
for (let i = 0; i < 3; i++) await c.sync(true);
assert.equal(doc()!.data['chesscom-user'].length, 902, 'the old value here does not replace it');
// not a byte of room: nothing is uploaded that could not be remembered
c = await firstSignIn('none', 0);
assert.equal(doc()!.data.skill, '7');
assert.equal(local.getItem(P + 'cloud-joined'), null);
world.cloud = null;
await c.sync(true);
assert.equal(doc(), null);

// a setting changed by a link while the modules load (its language, a hidden opening shown): it has the time of its change
{
  Storage.prototype.setItem = plainSet;
  local.items.clear();
  local.room = Infinity;
  local.items.set(P + 'lang', '"en"');
  local.items.set(P + 'sync-stamps', JSON.stringify({ [P + 'lang']: 100, [P + 'sound']: 100 }));
  const early = (await import('../src/earlyChanges.ts?real' as string)) as typeof import('../src/earlyChanges.ts');
  const before = Date.now();
  local.setItem(P + 'lang', '"he"');
  local.setItem(P + 'sound', 'true');
  local.setItem(P + 'screen', '"learn"'); // this device's own
  local.setItem(P + 'lang', '"he"'); // the same again: no change
  const changes = early.takeEarlyChanges();
  assert.deepEqual(changes.map(([k]) => k), ['lang', 'sound', 'screen'].map((k) => P + k));
  assert.equal(Storage.prototype.setItem, plainSet, 'the storage is as it was');
  (globalThis as { early?: unknown }).early = changes;
  const c = (await import('../src/cloud.ts?early' as string)) as typeof cloud;
  c.startCloud();
  const stamps = read('sync-stamps');
  assert.ok(stamps[P + 'lang'] >= before && stamps[P + 'sound'] >= before && !(P + 'screen' in stamps));
}

mock.timers.reset();
console.log('check-sending: all good');
process.exit(0);
