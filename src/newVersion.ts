import { useEffect, useState } from 'react';

/**
 * An installed app (or a tab left open) that comes back after a while: the phone kept the page alive, so no page was
 * loaded and the version is the old one, perhaps for days. When it comes back to the screen after AWAY, the app asks
 * the server for its page (not from the cache) and compares the script it names with its own: a new one is offered
 * as a refresh (App.tsx). Opening the app anew needs none of this: the service worker serves the page from the
 * network first (public/sw.js).
 */
const AWAY = 30 * 60_000;

/** The app's script, as the page names it: /assets/index-<hash>.js. */
const scriptOf = (html: string) => html.match(/<script[^>]+src="(\/assets\/index-[^"]+\.js)"/)?.[1] ?? null;

export function useNewVersion(): [boolean, () => void] {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const mine = document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/index-"]')?.getAttribute('src') ?? null;
    if (!mine) return;
    let hiddenAt = document.hidden ? Date.now() : 0;
    let asking = false;
    const on = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt && Date.now() - hiddenAt >= AWAY;
      hiddenAt = 0;
      if (!away || asking || navigator.onLine === false) return;
      asking = true;
      fetch('/', { cache: 'no-store', headers: { 'x-version-check': '1' } })
        .then((res) => (res.ok ? res.text() : null))
        .then((html) => {
          const theirs = html && scriptOf(html);
          if (theirs && theirs !== mine) setReady(true);
        })
        .catch(() => {})
        .finally(() => (asking = false));
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return [ready, () => setReady(false)];
}
