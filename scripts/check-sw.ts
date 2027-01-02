// The service worker (public/sw.js) against stand-ins of the browser's cache and of a server that deploys new versions:
// offline, the app that opens always has its files, whatever was cut in the middle; an update arrives; nothing piles up.
//   node --experimental-strip-types scripts/check-sw.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'https://app.example';
type Version = { page: string; files: string[] };
/** A version of the app: its page names one script, the manifest also a chunk loaded later and a style. */
const version = (v: string): Version => ({ page: `<script type="module" src="/assets/index-${v}.js"></script>`, files: [`assets/index-${v}.js`, `assets/Learn-${v}.js`, `assets/style-${v}.css`, 'assets/font.woff2'] });

type Handler = (e: unknown) => void;
function world() {
  const kept = new Map<string, Response>();
  const path = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
  const server = { now: version('A'), online: true, status: 200, blocked: (_: string) => false, manifest: true, portal: false, hold: null as Promise<void> | null, article: '<h1>An opening</h1>' };
  const fetched = async (r: string | { url: string }) => {
    const p = path(r);
    const { now } = server;
    if (!server.online) throw new TypeError('Failed to fetch');
    if (server.portal) return new Response('<h1>Sign in to the Wi-Fi</h1>');
    if (p === '/') return server.status === 200 ? new Response(now.page) : new Response('Service Unavailable', { status: server.status });
    if (/^\/openings(\/|$)/.test(p)) {
      if (server.hold) await server.hold;
      return p === '/openings/none' ? new Response('not found', { status: 404 }) : new Response(server.article);
    }
    if (p === '/asset-manifest.json') return server.manifest ? Response.json({ a: { file: now.files[0], css: [now.files[2]] }, b: { file: now.files[1], assets: [now.files[3]] } }) : new Response('', { status: 404 });
    if (p.startsWith('/assets/')) {
      if (server.blocked(p)) throw new TypeError('Failed to fetch');
      if (server.hold && p.includes('-B')) await server.hold;
      return now.files.includes(p.slice(1)) || server.hold ? new Response(p) : new Response('', { status: 404 });
    }
    return new Response(p);
  };
  const cache = {
    match: async (r: string) => kept.get(path(r))?.clone(),
    put: async (r: string, res: Response) => void kept.set(path(r), res.clone()),
    add: async (r: string) => {
      const res = await fetched(r);
      if (!res.ok) throw new TypeError('bad response');
      kept.set(path(r), res);
    },
    addAll: async (l: string[]) => void (await Promise.all(l.map((r) => cache.add(r)))),
    keys: async () => [...kept.keys()].map((p) => ({ url: ORIGIN + p })),
    delete: async (r: { url: string }) => kept.delete(path(r)),
  };
  const handlers: Record<string, Handler> = {};
  const self = { addEventListener: (t: string, h: Handler) => (handlers[t] = h), skipWaiting: async () => {}, clients: { claim: async () => {} }, navigator: { get onLine() { return server.online; } } };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, caches: { open: async () => cache, keys: async () => ['chess-trainer-v5'], delete: async () => true }, fetch: fetched, location: { origin: ORIGIN }, URL, Response, Set, Promise, setTimeout: (f: () => void) => setTimeout(f, 30), Error }); // the worker's 4 seconds are 30ms here
  /** An event of the worker, with everything it waits for. The answer, and whether the work ended well. */
  const event = async (type: string, props: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    handlers[type]({ ...props, waitUntil: (p: Promise<unknown>) => void waits.push(p.catch((e) => { throw e; })), respondWith: (p: Promise<Response>) => (answer = p) });
    const res = await answer?.catch(() => null);
    let ok = true;
    for (let i = 0; i < waits.length; i++) await waits[i].catch(() => (ok = false));
    return { res, ok };
  };
  const open = (p = '/') => event('fetch', { request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}${p}`, headers: new Headers() } });
  const file = (p: string) => event('fetch', { request: { method: 'GET', mode: 'no-cors', url: ORIGIN + p, headers: new Headers() } });
  /** Opened with no network: the version that opens, with every one of its files. */
  const offline = async () => {
    server.online = false;
    const page = await (await open()).res?.text();
    const v = page?.match(/index-(\w+)\.js/)?.[1] ?? null;
    if (v) for (const f of version(v).files) assert.ok((await file(`/${f}`)).res, `version ${v} opens offline without ${f}`);
    server.online = true;
    return v;
  };
  const assets = () => [...kept.keys()].filter((p) => p.startsWith('/assets/')).sort();
  return { server, event, open, offline, assets, kept };
}

// the first visit, then offline
let w = world();
assert.ok((await w.event('install')).ok);
assert.equal(await w.offline(), 'A');

// a new version: the page comes from the network at once, and is what opens offline afterwards; A's files are gone
w.server.now = version('B');
assert.match(await (await w.open()).res!.text(), /index-B/);
assert.equal(await w.offline(), 'B');
assert.deepEqual(w.assets(), ['/assets/Learn-B.js', '/assets/font.woff2', '/assets/index-B.js', '/assets/style-B.css']);

// the connection lost before the new version's files came (each of them in turn): the version before it opens, whole
for (const lost of ['index-C', 'Learn-C', 'style-C', '-C']) {
  w = world();
  await w.event('install');
  w.server.now = version('C');
  w.server.blocked = (p) => p.includes(lost);
  assert.match(await (await w.open()).res!.text(), /index-C/, 'online, the new version opens all the same');
  assert.equal(await w.offline(), 'A', `${lost} did not come`);
  // the next visit brings the rest
  w.server.blocked = () => false;
  await w.open();
  assert.equal(await w.offline(), 'C');
  assert.equal(w.assets().length, 4);
}

// many deploys, half of them cut in the middle: what is kept does not grow with them
w = world();
await w.event('install');
for (let i = 0; i < 20; i++) {
  w.server.now = version(`v${i}`);
  w.server.blocked = i % 2 ? () => false : (p) => p.includes('Learn');
  await w.open();
}
assert.equal(await w.offline(), 'v19');
assert.equal(w.assets().length, 4);

// the list of the files is not to be had, or is another version's: the version kept whole stays
w = world();
await w.event('install');
w.server.now = version('B');
w.server.manifest = false;
assert.match(await (await w.open()).res!.text(), /index-B/);
assert.equal(await w.offline(), 'A');
w.server.manifest = true;
await w.open();
assert.equal(await w.offline(), 'B');

// a Wi-Fi that wants a sign-in answers with its own page: it does not become the app
w.server.portal = true;
await w.open();
w.server.portal = false;
assert.equal(await w.offline(), 'B');

// two versions on their way at once, the older one slower: the newer one stays
w = world();
await w.event('install');
let release = () => {};
w.server.hold = new Promise<void>((done) => (release = done));
w.server.now = version('B');
const slow = w.open();
await new Promise((done) => setTimeout(done, 20));
w.server.now = version('C');
await w.open();
release();
await slow;
assert.equal(await w.offline(), 'C');
assert.equal(w.assets().some((p) => p.includes('-A')), false);

// the first install met by the server's error page: not kept as the app; the browser installs again later
w = world();
w.server.status = 503;
assert.equal((await w.event('install')).ok, false);
assert.equal(w.kept.has('/'), false);
w.server.status = 200;
assert.ok((await w.event('install')).ok);
assert.equal(await w.offline(), 'A');

// the pages about openings: the article, however slow the network is; the app's own page in no case takes its place while
// there is a connection, and the article never takes the app's, whatever it links to
w = world();
await w.event('install');
for (const article of ['<h1>An opening</h1>', '<link rel="stylesheet" href="/assets/index-A.js"><h1>An opening</h1>']) {
  w.server.article = article;
  for (const p of ['/openings', '/openings/', '/openings/italian-game', '/openings/italian-game?utm_source=x']) assert.equal(await (await w.open(p)).res!.text(), article, p);
  assert.equal(await w.offline(), 'A', 'the app is still what opens offline');
}
assert.equal([...w.kept.keys()].some((p) => p.startsWith('/openings')), false);
assert.equal((await w.open('/openings/none')).res!.status, 404);
let arrive = () => {};
w.server.hold = new Promise<void>((done) => (arrive = done));
setTimeout(() => arrive(), 120); // four times what the app's own page waits
assert.match(await (await w.open('/openings/italian-game')).res!.text(), /An opening/, 'a slow network: still the article');
w.server.hold = null;
// offline: the app, at its own address (the page that opens there is the kept one)
w.server.online = false;
const away = (await w.open('/openings/italian-game')).res!;
assert.equal(away.status, 302);
assert.equal(away.headers.get('location'), `${ORIGIN}/`);
assert.match(await (await w.open()).res!.text(), /index-A/);
w.server.online = true;
// an address that only begins alike is the app's, as before
assert.match(await (await w.open('/openingsx')).res!.text(), /openingsx/);

console.log('check-sw: all good');
