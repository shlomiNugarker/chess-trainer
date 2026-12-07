// Firebase App Check: a request to Firestore says it comes from this app in a real browser (reCAPTCHA Enterprise),
// so a script that writes to the open collections (the counts, the feedback; see firestore.rules) without the app can
// be told apart, and refused once Firestore's App Check is enforced in the Firebase console.
//
// Off until VITE_RECAPTCHA_SITE_KEY is set, and always with the emulators: then nothing is loaded and every request
// goes as before. When on, it is loaded only at the moment something is sent (the counts a few seconds after the
// app opens, a feedback, the sync of a signed-in user), never with the app itself: the reCAPTCHA script of Google
// comes with it then (the privacy page says so). A request goes without its token when App Check cannot give one
// (blocked, offline): while it is not enforced it still counts, and once it is, it is refused like any other.

import type { AppCheck } from 'firebase/app-check';
import { appCheckEnabled, firebaseConfig, recaptchaSiteKey } from './cloudConfig';

let started: Promise<AppCheck | null> | null = null;
// reCAPTCHA ready (its two scripts): then the whole first token, which also asks Google and Firebase. A request waits
// for it without harm: the counts leave their queue only once it is sent
const READY_WAIT = 6000;
const TOKEN_WAIT = 10_000;
const RETRY_AFTER = 60_000;

/**
 * Starts App Check once, on the page's one Firebase app (the one the sign-in and the sync use too: Firestore takes
 * its tokens from it). firebase.ts calls it before each request to Firestore (the first one starts it).
 */
export function startAppCheck(): Promise<AppCheck | null> {
  if (!appCheckEnabled) return Promise.resolve(null);
  started ??= (async () => {
    // reCAPTCHA's script is loaded here first: when it cannot come (an ad blocker, a network that blocks Google),
    // App Check is not started at all. Firebase's own loader only waits for it to load, never for it to fail, and
    // Firestore waits for App Check's token before each request: a blocked script would hold the sync forever.
    if (!(await recaptchaLoaded())) return null;
    const [{ getApps, initializeApp }, { initializeAppCheck, ReCaptchaEnterpriseProvider }] = await Promise.all([
      import('firebase/app'),
      import('firebase/app-check'),
    ]);
    const app = getApps()[0] ?? initializeApp(firebaseConfig);
    // a token lasts as long as the console sets (a day): no refresh in the background, one when a request needs it
    return initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey!), isTokenAutoRefreshEnabled: false });
  })().catch(() => null);
  // not started (reCAPTCHA did not come in time, a slow network): tried again a minute later, not left off for the
  // whole visit (once App Check is enforced, every request to Firestore without it would be refused)
  void started.then((a) => {
    if (!a) setTimeout(() => (started = null), RETRY_AFTER);
  });
  return started;
}

type Enterprise = { ready: (f: () => void) => void };
const enterprise = () => (window as { grecaptcha?: { enterprise?: Enterprise } }).grecaptcha?.enterprise;

/**
 * reCAPTCHA Enterprise, ready (true), or not coming (an error, or not ready in a few seconds). Ready, not only
 * loaded: enterprise.js is a small loader, and the script that does the work comes after it from www.gstatic.com,
 * which a network may block on its own.
 */
function recaptchaLoaded(): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), READY_WAIT);
    const whenReady = () => {
      const e = enterprise();
      if (!e) return resolve(false);
      e.ready(() => {
        clearTimeout(timer);
        resolve(true);
      });
    };
    if (enterprise()) return whenReady();
    const script = document.createElement('script');
    // the address Firebase would load (render=explicit: App Check draws its own invisible widget); it finds it here
    script.src = 'https://www.google.com/recaptcha/enterprise.js?render=explicit';
    script.async = true;
    script.onload = whenReady;
    script.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

/** The header that carries the token, for the plain requests of src/stats.ts and src/feedback.ts ({} without one). */
export async function appCheckHeaders(): Promise<Record<string, string>> {
  const headers = (async (): Promise<Record<string, string>> => {
    const appCheck = await startAppCheck();
    if (!appCheck) return {};
    try {
      const { getToken } = await import('firebase/app-check');
      const { token } = await getToken(appCheck);
      return token ? { 'X-Firebase-AppCheck': token } : {};
    } catch {
      return {};
    }
  })();
  // reCAPTCHA that does not answer (blocked by an extension, a wrong key, a slow network) never holds the request:
  // it goes without a token after a few seconds
  const late = new Promise<Record<string, string>>((resolve) => setTimeout(() => resolve({}), TOKEN_WAIT));
  return Promise.race([headers, late]);
}
