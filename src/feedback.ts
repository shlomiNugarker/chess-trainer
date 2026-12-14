// Feedback from inside the app (the privacy page says exactly what): a vote and a short text, sent only when the user
// presses "Send", with where it was written (a lesson, a line, the end of a game), the language, the kind of device and
// the app's version. No id of any kind: not of the user (even when signed in), not of the device. Kept in the project's
// Firestore (feedback/{a random id}), which nobody can read from outside (firestore.rules); deleted after a year (past
// its expireAt, by scripts/feedback-report.ts, which reads it: a TTL policy would need billing on the project). Like the counts: one plain request, no Firebase SDK; what
// could not be sent waits on the device and goes the next time the app is open.

import { firebaseConfig } from './cloudConfig';
import { readStored, writeStored } from './storage';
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

async function post(f: Feedback): Promise<'sent' | 'refused' | 'later'> {
  const id = project();
  if (!id) return 'refused';
  const key = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/projects/${id}/databases/(default)/documents/feedback${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await (await import('./appCheck')).appCheckHeaders()) },
      body: JSON.stringify(feedbackDoc(f)),
      credentials: 'omit',
    });
    return res.ok ? 'sent' : res.status === 400 || res.status === 403 ? 'refused' : 'later';
  } catch {
    return 'later'; // offline
  }
}

/** Sends a feedback: sent now, or (offline, the server busy) kept on the device to go the next time. */
export async function sendFeedback(f: Feedback): Promise<'sent' | 'queued' | 'refused'> {
  const r = await post(f);
  if (r === 'later') {
    writeStored('feedback-queue', [...readQueue(), f].slice(-10));
    return 'queued';
  }
  return r;
}

/** What waits on the device, sent (once the app is up). */
export async function flushFeedback() {
  const waiting = readQueue();
  if (!waiting.length || !project()) return;
  writeStored('feedback-queue', []);
  const left: Feedback[] = [];
  for (const f of waiting) if ((await post(f)) === 'later') left.push(f);
  if (left.length) writeStored('feedback-queue', [...left, ...readQueue()].slice(-10));
}
