import { readStored, writeStored } from './storage';
import { sessionLost } from './memoryStorage';

/**
 * The app's last errors, kept on this device only (never synced: see LOCAL_ONLY in syncMerge.ts; sent only with a feedback whose writer ticked it),
 * so that someone reporting a problem can copy them from the settings.
 */
export type ErrorEntry = { at: number; where: string; message: string; stack?: string };

const KEY = 'error-log';
const MAX = 20;
export const ERROR_LOG_CHANGED = 'chess-trainer:error-log';

const entryOk = (e: unknown): e is ErrorEntry => {
  const x = e as ErrorEntry | null;
  return !!x && typeof x === 'object' && typeof x.at === 'number' && Number.isFinite(new Date(x.at).getTime()) &&
    typeof x.where === 'string' && typeof x.message === 'string' && (x.stack === undefined || typeof x.stack === 'string');
};
/** The errors kept, each as this app writes it: one without a time made the report throw ("Invalid time value"), and
 *  copying the errors in the settings, or sending them with feedback, failed. */
export const readErrorLog = (): ErrorEntry[] => readStored<unknown[]>(KEY, []).filter(entryOk);

export function logError(where: string, error: unknown) {
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error) ?? String(error));
  const entry: ErrorEntry = { at: Date.now(), where, message: e.message.slice(0, 500), stack: e.stack?.split('\n').slice(0, 8).join('\n') };
  const log = readErrorLog();
  const last = log[log.length - 1];
  // the same error again and again (a loop, a timer): once is enough
  if (last && last.message === entry.message && last.where === where && entry.at - last.at < 5000) return;
  writeStored(KEY, [...log, entry].slice(-MAX));
  window.dispatchEvent(new Event(ERROR_LOG_CHANGED));
}

export function clearErrorLog() {
  writeStored(KEY, []);
  window.dispatchEvent(new Event(ERROR_LOG_CHANGED));
}

/** The log as text to paste into a bug report: the app's page, the browser, and the errors (no data of the user's). */
export function errorReport(entries: ErrorEntry[] = readErrorLog()): string {
  const head = [`${location.origin}${location.pathname}`, navigator.userAgent, new Date().toISOString()];
  const body = entries.map((e) => [`[${new Date(e.at).toISOString()}] ${e.where}: ${e.message}`, e.stack ?? ''].filter(Boolean).join('\n'));
  return [...head, '', ...body].join('\n');
}

const RELOADED = 'chess-trainer:reloaded-for-update';
/**
 * Not errors of the app: the browser's harmless note that a resize was handled in the next frame (the board resizing
 * with the page does that), and "Script error." from another site's script, which carries no details at all.
 */
const NOISE = /^(ResizeObserver loop|Script error\.?$)/;
/** What a request that failed for lack of a network says (Chrome, Safari, Firefox, Firebase). */
const OFFLINE_FAILURE = /failed to fetch|load failed|networkerror|network[- ]request[- ]failed|internet[_ ]disconnected|unavailable|offline/i;

/** Reloads the page, once a minute at most (a second time within it would be a loop, not a new version). */
function reloadOnce() {
  if (sessionLost) return; // kept in memory only: the reload would forget it, and could loop
  try {
    const last = Number(sessionStorage.getItem(RELOADED)) || 0;
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return; // no session storage: nothing would stop a reload loop
  }
  location.reload();
}

/**
 * Errors nothing else caught go to the log. And a page left open while a new version was deployed asks for a file of
 * its old version, which the server no longer has (404): it reloads, to the new version. A file that did not come for
 * another reason (offline, a network error) is no reason to reload: the code that asked for it handles the failure
 * (the error goes on to it either way).
 */
export function installErrorHandlers() {
  window.addEventListener('error', (e) => {
    if (NOISE.test(e.message ?? '')) return;
    logError('window', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    // without a network, a request that fails (a sign-in token refresh, a library's own fetch) is not a bug of the app
    const message = String((e.reason as Error)?.message ?? e.reason);
    if (!navigator.onLine && OFFLINE_FAILURE.test(message)) return;
    // Firestore's own assertion when the sign-in token could not be refreshed for lack of a network (also on a weak
    // signal the browser still calls online): the sync's timeout handles it, and it is not the app's bug
    if (/auth\/network-request-failed/.test(message)) return;
    logError('promise', e.reason);
  });
  window.addEventListener('vite:preloadError', (e) => {
    const error = (e as Event & { payload?: unknown }).payload;
    const url = String(error instanceof Error ? error.message : error ?? '').match(/https?:\/\/[^\s'"]+/)?.[0];
    if (!url || !navigator.onLine) return;
    void fetch(url, { method: 'HEAD', cache: 'no-store' }).then(
      (r) => r.status === 404 && reloadOnce(),
      () => {},
    );
  });
}
