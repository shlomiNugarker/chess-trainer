// Offline support: the app (and the Stockfish engine) keep working without internet.
// - pages: network first, so a new version arrives as soon as you are online; the cached copy offline
// - /openings (the pages about openings): the network only; offline, the app
// - /assets (hashed names, all of them kept: see cacheIndex — the Heebo font files too), /engine, icons: cache first —
//   their content never changes under the same name
// - anything on another site (the Chess.com API, Google sign-in, Firestore) and Web Analytics is left alone
// a new name drops everything cached before: needed when a file changes under the same name (the icons, v3), or to
// drop entries no longer used (v4: the Google Fonts files of returning users)
const CACHE = 'chess-trainer-v5';
const NAV_TIMEOUT = 4000; // ms a page waits for the network before the kept copy opens
// the engine (1.8MB) is not here: the page asks for it a while after the first visit has loaded (see 'keep' below)
const CORE = ['/', '/manifest.webmanifest', '/manifest.he.webmanifest', '/icon-192.png', '/favicon.svg']; // the logo in the top bar too: offline as well
const KEPT_LATER = /^\/(puzzles-v\d+\.json|human-moves-v\d+\.json|engine\/stockfish-19-lite-single\.(js|wasm))$/; // the opponent's data too (humanMoves.ts)

// the hashed js/css that a given index.html points at
const assetsOf = (html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);

// every file of the build, also the chunks loaded later with import() (e.g. Firebase), which index.html does
// not name; written by Vite (build.manifest in vite.config.ts). null if it cannot be read.
async function buildFiles() {
  try {
    const res = await fetch('/asset-manifest.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const files = [];
    for (const e of Object.values(await res.json())) files.push(e.file, ...(e.css ?? []), ...(e.assets ?? []));
    return files.map((f) => '/' + f);
  } catch {
    return null;
  }
}

let newest = 0; // the last version on its way: an older one whose files took longer does not take its place

/**
 * Keeps a page of the app, with all the files of its version. The files first, and the page only when they are all here:
 * until then the page kept before it, with its own files, is what opens offline (the new one was put first, and a
 * connection lost before its files came left a page with no code). A file that does not come ends it here; what did come
 * stays, and the next visit brings the rest.
 */
async function cacheIndex(cache, res) {
  const linked = assetsOf(await res.clone().text());
  if (!linked.length) return; // not the app's page (a Wi-Fi's sign-in page)
  const all = await buildFiles();
  // the manifest belongs to this version only if it names everything the page links to
  const complete = all !== null && linked.every((a) => all.includes(a));
  // its list is not known (a deploy at this very moment, the connection): the version kept whole is the better one
  // offline; with none kept yet, the page and what it links to
  if (!complete && (await cache.match('/'))) return;
  const turn = ++newest;
  const keep = new Set(complete ? [...linked, ...all] : linked);
  await Promise.all([...keep].map((a) => cache.match(a).then((hit) => hit || cache.add(a))));
  if (turn !== newest) return;
  await cache.put('/', res);
  // drop the old versions' files (only when the full list is known: never a chunk the page may still load)
  if (!complete) return;
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/') && !keep.has(path)) await cache.delete(req);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE.slice(1));
      const page = await fetch('/', { cache: 'no-store' });
      if (!page.ok) throw new Error(`install: ${page.status}`); // the server's error page is not the app: the browser tries again
      await cacheIndex(cache, page);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // only this app's old versions; other caches (e.g. Chess.com archives) belong to the page
      for (const k of await caches.keys()) if (k.startsWith('chess-trainer-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

// the page asks for the engine and the puzzle file to be kept, a while after the first visit has loaded (src/main.tsx),
// so Play and the puzzles work offline even before they were opened — not while the first page loads, and not with
// the browser's "save data" (then each is kept when it is first used, by the fetch handler below)
self.addEventListener('message', (event) => {
  const url = event.data?.type === 'keep' && typeof event.data.url === 'string' ? new URL(event.data.url, location.origin) : null;
  if (!url || url.origin !== location.origin || !KEPT_LATER.test(url.pathname)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      if (!(await cache.match(url.pathname))) await cache.add(url.pathname).catch(() => {});
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Google sign-in pages (proxied to Firebase by vercel.json) must always come from the network
  if (url.origin === location.origin && url.pathname.startsWith('/__/')) return;
  // Web Analytics (its script and its counts): never from the cache, and never cached
  if (url.origin === location.origin && url.pathname.startsWith('/_vercel/')) return;

  // a file opened by its address (a picture, sitemap.xml) is not the app: it was kept as the app's page, and opened
  // in its place offline
  if (req.mode === 'navigate' && /\.\w+$/.test(url.pathname)) return;

  // the pages about openings (/openings, scripts/build-pages.ts) are not the app: always the server's answer, however slow
  // (after NAV_TIMEOUT the app opened in their place), and never kept as the app's page. Without a connection: the app, at
  // its own address
  if (req.mode === 'navigate' && url.origin === location.origin && /^\/openings(\/|$)/.test(url.pathname)) {
    event.respondWith(
      fetch(req).catch(async () => ((await (await caches.open(CACHE)).match('/')) ? Response.redirect(`${location.origin}/`, 302) : Response.error())),
    );
    return;
  }

  if (req.mode === 'navigate' && url.origin === location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match('/');
        // no network at all (airplane mode): the kept copy at once, without waiting for the request to fail
        if (cached && self.navigator.onLine === false) return cached;
        const fresh = fetch(req, { cache: 'no-store' }).then((res) => {
          if (res.ok) event.waitUntil(cacheIndex(cache, res.clone()));
          return res;
        });
        event.waitUntil(fresh.catch(() => {}));
        if (!cached) return fresh.catch(() => Response.error());
        // a network that answers nothing (weak signal, a Wi-Fi that wants a sign-in): the kept copy after a few
        // seconds, and the new version, when it comes, is kept for the next time
        const slow = new Promise((resolve) => setTimeout(() => resolve(cached), NAV_TIMEOUT));
        return Promise.race([fresh.catch(() => cached), slow]);
      })(),
    );
    return;
  }

  if (url.origin !== location.origin) return;
  if (url.pathname === '/sw.js') return;
  // the page asks whether a new version is out (src/newVersion.ts): the server's answer, never the kept one (marked by a
  // header: Chrome does not pass the request's cache mode on to here)
  if (req.headers.get('x-version-check')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })(),
  );
});
