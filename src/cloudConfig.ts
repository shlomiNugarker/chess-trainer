// Firebase web config. These values are public by design (security is in firestore.rules);
// they come from env vars so the code works before the Firebase project exists:
// without them the sign-in button is simply not shown. See docs/google-login-setup.md.

const env = import.meta.env;

// The app has more than one address (chess.shlomi.dev, and the older opening-trainer-app.vercel.app and
// chess-trainer-seven-pink.vercel.app), and each one proxies /__/auth/ to Firebase (vercel.json). Sign-in must run on the address the page was opened
// from: a redirect sign-in through another domain fails in browsers that block third-party storage (Safari/iOS).
// Each address must also be authorized in Firebase Auth, the API key and the OAuth client (docs/google-login-setup.md).
const OWN_HOSTS = ['chess.shlomi.dev'];
const ownHost = typeof location !== 'undefined' && (location.hostname.endsWith('.vercel.app') || OWN_HOSTS.includes(location.hostname)) ? location.host : undefined;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  // the app's own domain (proxied to Firebase by vercel.json) so redirect sign-in works in Safari/iOS too
  authDomain: ownHost || (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** Sign-in is offered only when the Firebase project is configured. */
export const cloudEnabled = !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

/** App Check's reCAPTCHA Enterprise key (src/appCheck.ts); none: App Check is off. */
export const recaptchaSiteKey = env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
/** App Check is set up here (a site key, the real Firebase project, not the emulators). */
export const appCheckEnabled = !!recaptchaSiteKey && cloudEnabled && env.VITE_USE_EMULATORS !== '1';
