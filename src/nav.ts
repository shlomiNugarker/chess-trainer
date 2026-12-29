// Where the user is: the tab, and what is open on top of it. Kept in the browser's history, so the Back button
// (or gesture) of a phone closes a panel, leaves a game review or returns to the tab before, instead of leaving
// the app. Closing something from the screen goes back to the entry before it when that is the same place, so
// the history does not grow from opening and closing.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { readStored } from './storage';

export type Screen = 'play' | 'learn' | 'review' | 'drill';

export type Nav = {
  screen: Screen;
  review: string | null; // the game under review (its url)
  account: boolean; // the account panel
  privacy: boolean; // the privacy page (also at /privacy)
  sheet: boolean; // the settings sheet of Play (phones)
  overlay: boolean; // a window on top (the opening and line lists, a theme, feedback…: <Sheet>), so Back closes it and stays
  lesson?: string | null; // a lesson of Basics (or its placement test) open in Learn, so Back returns to the map of the lessons
  pick?: 'three' | 'all' | null; // the first visit's choice of openings in Learn, after "I already play": the three, or the whole list; Back returns to the question
  bot?: boolean; // the game against the bot open in Play (from its choice), so Back returns to the choice
};
type Entry = { nav: Nav; prev: Nav | null };

const SCREENS: Screen[] = ['play', 'learn', 'review', 'drill'];
const isEntry = (x: unknown): x is Entry => SCREENS.includes((x as Entry | null)?.nav?.screen as Screen);
const same = (a: Nav, b: Nav) =>
  a.screen === b.screen && a.review === b.review && a.account === b.account && a.sheet === b.sheet && a.privacy === b.privacy && a.overlay === b.overlay && (a.lesson ?? null) === (b.lesson ?? null) && (a.pick ?? null) === (b.pick ?? null) && !!a.bot === !!b.bot;

const stored = readStored<Screen>('screen', 'learn'); // first visit starts at Learn; then the last tab
// a link to a tab: ?tab=drill (the app's shortcuts, manifest.webmanifest), or to Basics (?basics=1), which is in Learn;
// it opened the last tab used, with Basics behind it
const linked = (() => {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search);
  const tab = q.get('tab') as Screen | null;
  return tab && SCREENS.includes(tab) ? tab : q.get('basics') === '1' ? ('learn' as Screen) : null;
})();
// after a reload the browser gives back this tab's history entry: the same tab, game review or panel (and Back
// still goes to the one before); the settings sheet starts closed
const kept = isEntry(history.state) ? (history.state as Entry) : null;
let shown: Nav = kept
  ? { ...kept.nav, sheet: false, overlay: false }
  : { screen: linked ?? (SCREENS.includes(stored) ? stored : 'learn'), review: null, account: false, sheet: false, privacy: false, overlay: false };
let entry: Entry = { nav: shown, prev: kept?.prev ?? null }; // the current history entry
let sheets = 0; // windows open now (useBackCloses)
let backing = false; // history.back() was called and has not arrived yet
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

/** The openings were chosen from the whole list: the three before it is behind too, and is stepped over on the way back. */
const pickBehind = () => !!entry.nav.pick && !shown.pick && !!entry.prev?.pick && entry.prev.screen === entry.nav.screen;

/** Makes the history agree with what is shown. */
function settle() {
  if (backing || same(shown, entry.nav)) return;
  if (entry.prev && (same(entry.prev, shown) || pickBehind())) {
    backing = true;
    history.back();
  } else if (entry.nav.pick && same({ ...entry.nav, pick: null }, shown)) {
    // chosen after a look at other tabs (they are the entries behind): this step is over, so what comes next takes its place
    entry = { nav: shown, prev: entry.prev };
    history.replaceState(entry, '');
  } else {
    entry = { nav: shown, prev: entry.nav };
    history.pushState(entry, '');
  }
}

// /privacy (a link to the privacy page): the app at /, with the page open on top, so Back closes it
const atPrivacy = location.pathname === '/privacy';
history.replaceState(entry, '', atPrivacy ? `/${location.search}${location.hash}` : undefined);
window.addEventListener('popstate', (e) => {
  entry = isEntry(e.state) ? e.state : { nav: shown, prev: null };
  if (backing) {
    backing = false;
    settle(); // something else may have been opened meanwhile
    return;
  }
  // a window's entry whose window is gone (left through a button in it): nothing to close there, so on to the one before
  if (entry.nav.overlay && !sheets) {
    history.back();
    return;
  }
  shown = entry.nav;
  emit();
});

export function go(to: Partial<Nav>) {
  const next = { ...shown, ...to };
  if (same(next, shown)) return;
  shown = next;
  emit();
  settle();
}

/** Changes what is shown in place, without a new history entry (one lesson after another: Back still goes to the map). */
export function replace(to: Partial<Nav>) {
  const next = { ...shown, ...to };
  if (same(next, shown)) return;
  if (backing || !same(shown, entry.nav)) return go(to); // the history is moving: the usual way
  shown = next;
  entry = { nav: next, prev: entry.prev };
  history.replaceState(entry, '');
  emit();
}

export const goTo = (screen: Screen) => go({ screen, account: false, sheet: false, privacy: false, overlay: false });

if (atPrivacy) go({ privacy: true });

export function useNav(): Nav {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
  );
}

/**
 * A window on top (a <Sheet>) in the history: opening it adds an entry, so the Back button (or gesture) closes it and
 * stays on the tab; closing it from the screen takes that entry away again.
 */
export function useBackCloses(onClose: () => void) {
  const { overlay } = useNav();
  const close = useRef(onClose);
  close.current = onClose;
  const opened = useRef(false);
  useEffect(() => {
    sheets++;
    go({ overlay: true });
    return () => {
      sheets--;
      opened.current = false;
      if (!sheets) go({ overlay: false });
    };
  }, []);
  useEffect(() => {
    if (overlay) opened.current = true;
    else if (opened.current) {
      opened.current = false;
      close.current(); // Back
    }
  }, [overlay]);
}
