// Anonymous counts of how the app is used (the privacy page says exactly what): "add 1 to counter X on day Y",
// nothing else. No id, no cookie, nothing that ties two requests of one device together. Whether a device came back
// in the week after its first visit is known on the device itself (the date of its first visit is kept there), and it
// sends one +1 to that week's counter. Off when the user turns it off (the account panel), when the browser asks not to
// be tracked (Global Privacy Control, Do Not Track), and wherever the app is not served by Vercel (a local build).
//
// The counts go to the project's own Firestore (firestore.rules: only these counters, a small step up at a time),
// with one plain request (no Firebase SDK). The report: scripts/stats-report.ts.

import { firebaseConfig } from './cloudConfig';
import { getLang } from './i18n';
import { readSession, readStored, writeSession, writeStored } from './storage';
import { TRY_AGAIN_AFTER, fateOf, tokenOf } from './requestFate';
import { DAY_COUNTERS, MAX_STEP, addUse, commitBody, record, sendable, type Counter, type Device, type Event, type Queue } from './statsCore';
import { arrivalPost, arrivalSource } from './arrival';
import { ENGINE_STATUS } from './engine';

/** Where the counts may go: the app as served by Vercel, with Firebase configured (QA sets a stand-in project). */
function project(): string | null {
  const qa = readStored<string | null>('stats-qa', null);
  if (qa) return qa;
  if (import.meta.env.VITE_ON_VERCEL !== '1' || !firebaseConfig.projectId) return null;
  return firebaseConfig.projectId;
}

/** The browser asks sites not to track it (Global Privacy Control, Do Not Track): nothing is counted. */
export const statsOffByBrowser = () =>
  typeof navigator !== 'undefined' && ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true || navigator.doNotTrack === '1');
/** The user's choice (the account panel), and the browser's request. */
export const statsOff = () => readStored('stats-off', false) || statsOffByBrowser();
/** Counting is possible here at all (the app as served by Vercel with Firebase, or QA): the switch is shown. */
export const statsPossible = () => !!project();

const enabled = () => !!project() && !statsOff();

const MAX_QUEUED = 200; // events waiting offline: beyond it the oldest days are dropped
const emptyQueue = (): Queue => ({ day: {}, cohort: {} });
// the queue as this app writes it: a damaged one (from another version, or cut) threw at every count, and the device
// stopped counting; its numbers only, anything else is left out
const counts = (o: unknown): Record<string, Record<string, number>> =>
  !o || typeof o !== 'object' || Array.isArray(o)
    ? {}
    : Object.fromEntries(
        Object.entries(o)
          .filter(([, c]) => c && typeof c === 'object' && !Array.isArray(c))
          .map(([k, c]) => [k, Object.fromEntries(Object.entries(c as object).filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n > 0))]),
      );
const readQueue = (): Queue => {
  const q = readStored<{ day?: unknown; cohort?: unknown } | null>('stats-queue', null);
  return q && typeof q === 'object' ? { day: counts(q.day), cohort: counts(q.cohort) } : emptyQueue();
};
const size = (q: Queue) => [...Object.values(q.day), ...Object.values(q.cohort)].reduce((n, c) => n + Object.values(c).reduce((a, b) => a + b, 0), 0);

function update(event: Counter | null, extra: Counter[] = [], used = 0) {
  if (!enabled()) return;
  const q = readQueue();
  const was = readStored<Device>('stats-device', {});
  const dev = used ? addUse(was, q, used, Date.now()) : record(was, q, event, Date.now(), extra);
  writeStored('stats-device', dev);
  writeStored('stats-queue', capped(q));
}

/** Offline for long: the oldest days go first (a count is an estimate, the app must not grow its storage for it). */
function capped(q: Queue): Queue {
  while (size(q) > MAX_QUEUED) {
    const oldest = Object.keys(q.day).sort()[0];
    if (!oldest) break;
    delete q.day[oldest];
  }
  return q;
}

/** One thing done (a test finished, a puzzle solved…). */
export const count = (event: Event) => update(event);

/** The app opened: a visit a day, with its language, the kind of device and whether the app is installed. */
export function countVisit(lang: string) {
  const phone = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 600px)').matches;
  const installed = typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches;
  const extra: Counter[] = [`lang_${lang}` as Counter, phone ? 'phone' : 'desktop', ...(installed ? (['installed'] as Counter[]) : [])];
  update(null, extra.filter((c) => (DAY_COUNTERS as readonly string[]).includes(c)));
}

/** The times this page was left (pagehide), also into the back-forward cache: a request out at one is not put back. */
let pagehides = 0;
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => void pagehides++);
let sending = false;
/** A request without App Check's token was refused in this page: App Check is enforced, and another without one is not sent. */
let refusedBare = false;
/** Sends what is waiting, in one request; on failure it stays for the next time (the app never waits for it). */
export async function flush() {
  const id = project();
  if (!id || statsOff() || sending) return;
  if (!size(readQueue())) return;
  sending = true;
  // App Check's token first (it may take a few seconds): a page closed meanwhile still has its counts, for next time
  let appCheck: Record<string, string> = {};
  try {
    appCheck = await (await import('./appCheck')).appCheckHeaders();
  } catch {
    /* the file did not come: the request goes without it */
  }
  const token = tokenOf(appCheck);
  // it would be refused, and a page closed while it is out (hidden, on a phone) loses what it carried
  if (token === 'missing' && refusedBare) {
    sending = false;
    return;
  }
  const q = sendable(readQueue(), Date.now());
  if (!size(q)) {
    writeStored('stats-queue', emptyQueue()); // nothing that can ever be taken
    sending = false;
    return;
  }
  // taken out of the queue in the same moment the request goes: a page closed while it is out (keepalive still
  // delivers it) never runs the code after it, and the same counts would go again on the next visit. A failure puts
  // them back.
  writeStored('stats-queue', emptyQueue());
  const hidesBefore = pagehides;
  try {
    const key = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const res = await fetch(`https://firestore.googleapis.com/v1/projects/${id}/databases/(default)/documents:commit${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...appCheck },
      body: JSON.stringify(commitBody(id, q)),
      keepalive: true, // also when the page is being hidden or closed
      credentials: 'omit',
    });
    // sent (or refused for good: rules not published, an old counter): only what is above one request's step waits
    if (fateOf(res.status, token) !== 'later') putBack(beyondStep(q));
    else {
      putBack(q); // the server is busy or failing, or the token did not come: next time
      if (token === 'missing' && (res.status === 401 || res.status === 403) && !refusedBare) {
        refusedBare = true;
        setTimeout(() => void flush(), TRY_AGAIN_AFTER); // the token may come by then
      }
    }
  } catch {
    // offline: next time. But a page left while it is out (a reload, another site, also into the back-forward cache)
    // has its fetch rejected too, though keepalive still delivers it: put back then, the next page sent the same counts
    // again. The rejection may come in the middle of pagehide's listeners (another site), so it is decided a task later:
    // a page being left never runs it, one back from the back-forward cache runs it with the pagehide counted, and an
    // open page that is offline runs it at once. (A failure at the moment of leaving is lost, as with a closed tab.)
    setTimeout(() => {
      if (pagehides === hidesBefore) putBack(q);
    }, 0);
  } finally {
    sending = false;
  }
}

/** What one request could not add (a counter above MAX_STEP): the rest goes in the next one. */
function beyondStep(q: Queue): Queue {
  const out = emptyQueue();
  for (const where of ['day', 'cohort'] as const)
    for (const [k, counts] of Object.entries(q[where]))
      for (const [c, n] of Object.entries(counts)) if (n > MAX_STEP) (out[where][k] ??= {})[c] = n - MAX_STEP;
  return out;
}

/** Back into the queue, beside what was counted meanwhile (unless the counting was turned off meanwhile). */
function putBack(q: Queue) {
  if (!size(q) || statsOff()) return;
  const now = readQueue();
  for (const where of ['day', 'cohort'] as const)
    for (const [k, counts] of Object.entries(q[where]))
      for (const [c, n] of Object.entries(counts)) {
        const at = (now[where][k] ??= {}) as Record<string, number>;
        at[c] = (at[c] ?? 0) + n;
      }
  writeStored('stats-queue', capped(now));
}

/** Turning the counting off also forgets what was waiting, and what the device remembered for it. */
export function setStatsOff(off: boolean) {
  writeStored('stats-off', off);
  if (off) {
    writeStored('stats-queue', emptyQueue());
    try {
      localStorage.removeItem('chess-trainer:stats-device');
    } catch {
      /* storage unavailable */
    }
  }
}

/**
 * Where this arrival came from (the address it was opened at), once: a post's name stays in the address, so a reload, or a
 * phone that brings back a tab it had closed, was one more arrival. (A shared line leaves the address as it is read.)
 */
export function countArrival() {
  const from = arrivalSource();
  if (!from) return;
  const post = arrivalPost();
  if (post && readSession('arrival-counted', '') === post) return;
  if (post) writeSession('arrival-counted', post);
  count(from);
}

/** Once the app is up: count the visit (in the language it ended up in, once its texts are here) and send it a few
 * seconds later, and send again whenever the page is hidden. */
export function startStats() {
  if (!project()) return;
  setTimeout(() => {
    countVisit(getLang());
    countArrival();
    void flush();
  }, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
  // the time the app is in sight: a tick every 15 seconds while the page is shown (steps of the day: statsCore.ts)
  const TICK = 15_000;
  setInterval(() => {
    if (document.visibilityState === 'visible') update(null, [], TICK);
  }, TICK);
  // trouble: the engine that did not load (engine.ts says so); a page the browser translated (its class on <html>)
  let engineSaid = false;
  window.addEventListener(ENGINE_STATUS, (e) => {
    if ((e as CustomEvent<boolean>).detail === false && !engineSaid) {
      engineSaid = true;
      count('engine_failed');
    }
  });
  const html = document.documentElement;
  const translated = () => /\btranslated-(ltr|rtl)\b/.test(html.className);
  const watch = new MutationObserver(() => {
    if (!translated()) return;
    watch.disconnect();
    count('page_translated');
  });
  watch.observe(html, { attributes: true, attributeFilter: ['class'] });
}
