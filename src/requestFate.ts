// What became of a plain request to Firestore (the counts, a feedback): sent, refused for good, or to be tried again.
// Once App Check is enforced, a request that went without its token is refused, whatever is in it: that is the token
// that did not come (a slow phone, a blocked script), not the request, so it waits for another try.

import { appCheckEnabled } from './cloudConfig';

/** Did the request carry App Check's token? 'off': App Check is not set up here, no request has one. */
export type Token = 'sent' | 'missing' | 'off';
export const tokenOf = (headers: Record<string, string>): Token => (!appCheckEnabled ? 'off' : 'X-Firebase-AppCheck' in headers ? 'sent' : 'missing');

export function fateOf(status: number, token: Token): 'sent' | 'refused' | 'later' {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 401 || status === 403) return token === 'missing' ? 'later' : 'refused';
  return status === 400 ? 'refused' : 'later'; // the server is busy or failing: next time
}

/** A little after App Check may be started again (appCheck.ts, RETRY_AFTER): what was refused without a token is tried once more. */
export const TRY_AGAIN_AFTER = 65_000;
