# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Report them privately through GitHub:
**Security → Report a vulnerability** on https://github.com/shlomiNugarker/chess-trainer/security/advisories/new

Include what you found, how to reproduce it, and its impact. You'll get a reply as soon as possible, and credit in the fix if you want it.

## Scope

- The web app and its service worker (`src/`, `public/sw.js`).
- The optional sign-in and sync: Firestore security rules (`firestore.rules`) and how user data is stored.
- The anonymous usage counters (`src/stats.ts`, the `stats` and `cohorts` collections in `firestore.rules`): anyone may add to a known counter, by at most 100 a request, and no one may read, lower or delete them. A way around that, or anything that ties a count to a person or a device, is a bug.

The Firebase web configuration (API key, project id) is public by design; access to data is enforced by the Firestore rules. Reports showing that one user can read or write another user's data are especially welcome.

## Supported versions

Only the latest version on `main` (deployed at https://chess.shlomi.dev) is supported.
