/**
 * The browser inside another app (Facebook, Instagram, Messenger, TikTok, LinkedIn, Snapchat, LINE): no "Add to Home
 * Screen", Google refuses to sign in there ("disallowed_useragent"), and Chess.com may refuse its requests. No imports:
 * chesscom.ts uses it, and scripts/ load that under Node.
 */
export const inAppBrowser = () =>
  typeof navigator !== 'undefined' && /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\/|LinkedInApp|musical_ly|TikTok|Snapchat/.test(navigator.userAgent);
