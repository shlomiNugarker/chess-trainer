import { readStored, writeStored } from './storage';

/**
 * The app's last errors, kept on this device only (never sent anywhere, never synced: see LOCAL_ONLY in syncMerge.ts),
 * so that someone reporting a problem can copy them from the settings.
 */
export type ErrorEntry = { at: number; where: string; message: string; stack?: string };

const KEY = 'error-log';
const MAX = 20;
export const ERROR_LOG_CHANGED = 'chess-trainer:error-log';

export const readErrorLog = (): ErrorEntry[] => readStored<ErrorEntry[]>(KEY, []);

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
 * Errors nothing else caught go to the log. And a page left open while a new version was deployed asks for a file of
 * its old version that is gone: it reloads, once (a second failure within a minute is a real error, not a loop).
 */
export function installErrorHandlers() {
  window.addEventListener('error', (e) => logError('window', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));
  window.addEventListener('vite:preloadError', (e) => {
    try {
      const last = Number(sessionStorage.getItem(RELOADED)) || 0;
      if (Date.now() - last < 60_000) return; // already reloaded for this: let the error show
      sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch {
      return; // no session storage: nothing would stop a reload loop
    }
    e.preventDefault();
    location.reload();
  });
}
