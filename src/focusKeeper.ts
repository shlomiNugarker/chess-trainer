// The keyboard's place when the button it pressed goes away, or is disabled for a moment ("Try again", "Show solution", "Next puzzle": the screen
// changes and the button with it). Without this the focus falls to the top of the page, and a keyboard or screen-reader
// user starts over from the tabs. Instead it goes to the first button left where that one was, or, when that part of
// the screen is gone too, to the line that says what to do now (the status of the panel shown).

const AREA = '.buttons, .actions, .stepper, .panel-buttons, .card, aside';

function keep(pressed: HTMLElement) {
  const label = pressed.textContent;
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
    const status = [...document.querySelectorAll<HTMLElement>('.status-text')].find(visible);
    const target = inArea ?? status;
    if (!target) return;
    if (!target.hasAttribute('tabindex') && target.tagName !== 'BUTTON') target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };
  // the screen may change in steps (a new puzzle: its first move comes a moment later): looked at again for a second
  for (const ms of [0, 50, 150, 400, 900]) setTimeout(() => requestAnimationFrame(place), ms);
}

export function startFocusKeeper() {
  // only what the keyboard pressed: a mouse or a finger has no place on the page to lose
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target as HTMLElement | null;
    if (t?.tagName === 'BUTTON') keep(t);
  });
}
