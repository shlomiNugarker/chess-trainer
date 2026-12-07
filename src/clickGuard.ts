// A double click (or a double tap) on a button that changes under it: the first click shows the answer and its button
// turns into "Next" (or "Show solution" into "Next puzzle"), and the second click, meant for the first button, presses
// the new one: the answer is skipped before it was seen. A click that comes right after another one at the same place,
// on a button that is not the one clicked then (another one, or the same one with another label), is dropped.
// Quick clicks on the same button (stepping through a game) go through.

const SOON = 450; // ms: a double click, not a second decision
const NEAR = 12; // px

let last: { el: Element; label: string | null; at: number; x: number; y: number } | null = null;

export function startClickGuard() {
  document.addEventListener(
    'click',
    (e) => {
      const button = (e.target as Element | null)?.closest?.('button');
      if (!button) return;
      const now = performance.now();
      const prev = last;
      last = { el: button, label: button.textContent, at: now, x: e.clientX, y: e.clientY };
      if (!prev || now - prev.at > SOON || e.detail === 0) return; // e.detail 0: the keyboard (Enter), not a pointer
      if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > NEAR) return;
      if (prev.el === button && prev.label === button.textContent) return;
      e.preventDefault();
      e.stopPropagation();
      last = { ...last, el: prev.el, label: prev.label }; // a triple click stays dropped too
    },
    true,
  );
}
