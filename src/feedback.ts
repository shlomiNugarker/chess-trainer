// Feedback from inside the app (the privacy page says exactly what): a vote and a short text, sent only when the user
// presses "Send", with where it was written (a lesson, a line, the end of a game), the language, the kind of device and
// the app's version. No id of any kind: not of the user (even when signed in), not of the device. Kept in the project's
// Firestore (feedback/{a random id}), which nobody can read from outside (firestore.rules); deleted after a year (past
// its expireAt, by scripts/feedback-report.ts, which reads it: a TTL policy would need billing on the project). Like the counts: one plain request, no Firebase SDK; what
// could not be sent waits on the device and goes the next time the app is open.

import { firebaseConfig } from './cloudConfig';
import { readStored, writeStored } from './storage';
import { storageLost } from './memoryStorage';
import { TRY_AGAIN_AFTER, fateOf, tokenOf } from './requestFate';
import { errorReport, readErrorLog } from './errorLog';

export const MAX_TEXT = 500;
const MAX_ERRORS = 2000;
const KEEP_DAYS = 365;
/** Opens the feedback window (App listens): `detail` is where it was asked from. */
export const FEEDBACK_OPEN = 'chess-trainer:feedback-open';
export const openFeedback = (where: string) => window.dispatchEvent(new CustomEvent(FEEDBACK_OPEN, { detail: where.slice(0, 60) }));

/** Where feedback can go: the app as served by Vercel with Firebase (QA: the stand-in project of the counts). */
function project(): string | null {
  const qa = readStored<string | null>('stats-qa', null);
  if (qa) return qa;
  if (import.meta.env.VITE_ON_VERCEL !== '1' || !firebaseConfig.projectId) return null;
  return firebaseConfig.projectId;
}
/** Can feedback be sent from here at all (the links are shown)? */
export const feedbackPossible = () => !!project();

export type Feedback = { text: string; vote?: 'up' | 'down'; where: string; lang: string; device: 'phone' | 'desktop'; version?: string; day: string; errors?: string; expireAt: string };

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The feedback to send, with its context (and the last errors, only when the user ticked it). */
export function makeFeedback(input: { text: string; vote?: 'up' | 'down'; where: string; lang: string; withErrors: boolean }, now = new Date()): Feedback {
  const phone = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 600px)').matches;
  const errors = input.withErrors && readErrorLog().length ? errorReport().slice(0, MAX_ERRORS) : undefined;
  return {
    text: input.text.trim().slice(0, MAX_TEXT),
    ...(input.vote ? { vote: input.vote } : {}),
    where: input.where.slice(0, 60),
    lang: input.lang,
    device: phone ? 'phone' : 'desktop',
    ...(import.meta.env.VITE_COMMIT ? { version: String(import.meta.env.VITE_COMMIT).slice(0, 12) } : {}),
    day: dayKey(now),
    ...(errors ? { errors } : {}),
    expireAt: new Date(now.getTime() + KEEP_DAYS * 86_400_000).toISOString(),
  };
}

/** The document of a feedback, in Firestore's REST shape. */
export function feedbackDoc(f: Feedback) {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) if (v !== undefined) fields[k] = k === 'expireAt' ? { timestampValue: v } : { stringValue: v };
  return { fields };
}

/** The feedback waiting on the device, each as this app writes it: a damaged one (null) threw when the app came up, and
 *  what waited after it was not sent. */
const readQueue = (): Feedback[] =>
  readStored<unknown[]>('feedback-queue', []).filter((f): f is Feedback => {
    const x = f as Record<string, unknown> | null;
    return !!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((v) => v === undefined || typeof v === 'string');
  });

/** One feedback is the same one wherever it is read: its text, with the moment it was written (expireAt). */
const keyOf = (f: Feedback) => JSON.stringify(Object.entries(f).sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * The name of its document: made of the feedback itself, nothing of the user or the device. One that is sent again (the
 * page closed before the answer came, or two tabs sent it) is the same document, which cannot be written twice.
 */
export function docId(f: Feedback): string {
  const text = keyOf(f);
  return [1, 2, 3].map((seed) => {
    let h = seed * 0x9e3779b1;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x5bd1e995) ^ (h >>> 13);
    return ((h ^ (h >>> 15)) >>> 0).toString(16).padStart(8, '0');
  }).join('');
}

/** Being sent by this page now: what comes up to send the queue leaves them alone. */
const inFlight = new Set<string>();

async function post(f: Feedback): Promise<'sent' | 'refused' | 'later'> {
  const id = project();
  if (!id) return 'refused';
  const key = firebaseConfig.apiKey ? `&key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
  const mine = keyOf(f);
  inFlight.add(mine);
  try {
    const headers = await (await import('./appCheck')).appCheckHeaders().catch(() => ({}));
    const res = await fetch(`https://firestore.googleapis.com/v1/projects/${id}/databases/(default)/documents/feedback?documentId=${docId(f)}${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(feedbackDoc(f)),
      credentials: 'omit',
    });
    return res.status === 409 ? 'sent' : fateOf(res.status, tokenOf(headers)); // 409: it is there already
  } catch {
    return 'later'; // offline
  } finally {
    inFlight.delete(mine);
  }
}

const MAX_WAITING = 10;
/** Kept on the device (true), or not: a browser that keeps nothing, or a full one. */
function enqueue(f: Feedback): boolean {
  writeStored('feedback-queue', [...readQueue(), f].slice(-MAX_WAITING));
  return !storageLost && readQueue().some((x) => keyOf(x) === keyOf(f));
}
const dequeue = (f: Feedback) => {
  const left = readQueue().filter((x) => keyOf(x) !== keyOf(f)); // read again: another one may have come meanwhile
  if (left.length !== readQueue().length) writeStored('feedback-queue', left);
};

let againSoon = false;
/** Another try in this visit, once: App Check's token may be there by then. */
function tryAgainSoon() {
  if (againSoon) return;
  againSoon = true;
  setTimeout(() => void flushFeedback(), TRY_AGAIN_AFTER);
}

/**
 * Sends a feedback: sent now, or (offline, the server busy, no token of App Check) kept on the device for another try. It
 * is kept before it is sent, as the answer may take a while and the page may be closed. What cannot be kept was not sent.
 */
export async function sendFeedback(f: Feedback): Promise<'sent' | 'queued' | 'refused'> {
  const kept = enqueue(f);
  const r = await post(f);
  if (r === 'later' && kept) {
    tryAgainSoon();
    return 'queued';
  }
  dequeue(f);
  return r === 'sent' ? 'sent' : 'refused';
}

/** What waits on the device, sent (once the app is up); each one leaves the queue when it is sent, or refused for good. */
export async function flushFeedback() {
  if (!project()) return;
  for (const f of readQueue()) {
    if (inFlight.has(keyOf(f)) || !readQueue().some((x) => keyOf(x) === keyOf(f))) continue; // being sent, or sent meanwhile
    if ((await post(f)) === 'later') tryAgainSoon();
    else dequeue(f);
  }
}
