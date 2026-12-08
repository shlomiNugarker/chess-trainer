// The keyboard's place when the button it pressed goes away, or is disabled for a moment ("Try again", "Show solution", "Next puzzle": the screen
// changes and the button with it). Without this the focus falls to the top of the page, and a keyboard or screen-reader
// user starts over from the tabs. Instead it goes to the first button left where that one was, or, when that part of
// the screen is gone too, to the line that says what to do now (the status of the panel shown).

const AREA = '.buttons, .actions, .stepper, .panel-buttons, .card, aside';

/** The class of the tab list `el` is a tab of (it is found again by it when the screen is drawn anew), or null. */
const tabList = (el: HTMLElement) => (el.getAttribute('role') === 'tab' ? (el.closest('[role=tablist]')?.className ?? null) : null);

function keep(pressed: HTMLElement) {
  const label = pressed.textContent;
  const list = tabList(pressed);
  const area = pressed.parentElement?.closest<HTMLElement>(AREA) ?? null;
  const visible = (e: HTMLElement) => e.offsetParent !== null;
  const place = () => {
    if (document.activeElement && document.activeElement !== document.body) return;
    // the same button, still there and usable (React reused it; it was disabled for a moment): back to it
    const same = pressed.isConnected && pressed.textContent === label;
    if (same && !(pressed as HTMLButtonElement).disabled && visible(pressed)) return pressed.focus({ preventScroll: true });
    // a button that became another one ("Next puzzle" is now "Skip"): not there, or the next Enter would do something
    // else than what was pressed; then what the screen asks now
    const inArea = !pressed.isConnected && area?.isConnected ? [...area.querySelectorAll<HTMLElement>('button:not([disabled])')].find(visible) : undefined;
    // a tab whose screen came with its own tabs (Basics / Openings: each view draws the switch anew): the chosen one,
    // or the one shown (on a phone Openings shows only the other one)
    const tabs = list
      ? [...([...document.querySelectorAll<HTMLElement>('[role=tablist]')].find((l) => l.className === list && visible(l))?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])].filter(visible)
      : [];
    const sameTab = tabs.find((t) => t.getAttribute('aria-selected') === 'true') ?? tabs[0];
    const status = [...document.querySelectorAll<HTMLElement>('.status-text')].find(visible);
    // a whole new screen in its place (the welcome's "I already play" opens the choice of openings): its title
    const main = !status ? [...document.querySelectorAll<HTMLElement>('[role=main]')].find(visible) : undefined;
    const title = main?.querySelector<HTMLElement>('h1, h2, h3, :scope > strong') ?? main;
    const target = sameTab ?? inArea ?? status ?? title;
    if (!target) return;
    if (!target.hasAttribute('tabindex') && target.tagName !== 'BUTTON') target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };
  // the screen may change in steps (a new puzzle: its first move comes a moment later): looked at again for a second
  for (const ms of [0, 50, 150, 400, 900]) setTimeout(() => requestAnimationFrame(place), ms);
}

// Tabs (the app's tabs, Basics / Openings, Puzzles / My mistakes): the arrows go from one to the next, as a screen
// reader says they do ("tab, 2 of 5"); Home and End to the first and the last. Enter or Space opens the one reached.
function tabArrows(e: KeyboardEvent) {
  const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role=tab]');
  const list = tab?.closest('[role=tablist]');
  if (!tab || !list) return;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role=tab]')].filter((t) => t.offsetParent !== null && !(t as HTMLButtonElement).disabled);
  const i = tabs.indexOf(tab);
  const rtl = getComputedStyle(list).direction === 'rtl';
  const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step ? (i + step + tabs.length) % tabs.length : -1;
  if (to < 0 || i < 0) return;
  e.preventDefault();
  tabs[to].focus();
}

export function startFocusKeeper() {
  document.addEventListener('keydown', tabArrows);
  // only what the keyboard pressed: a mouse or a finger has no place on the page to lose
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target as HTMLElement | null;
    if (t?.tagName === 'BUTTON') keep(t);
  });
}
