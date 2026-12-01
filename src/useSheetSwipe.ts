import { useEffect, useRef, type RefObject } from 'react';

/** A bottom sheet (phones): the layout where a window slides up from the bottom; on a desktop it is a popover. */
const SHEET_LAYOUT = '(max-width: 600px) and (pointer: coarse)';
const START = 8; // px of movement before the gesture is ours (a tap, or a scroll, stays as it is)
const CLOSE_AT = 0.3; // of the sheet's height
const CLOSE_MAX = 140; // px: a tall sheet does not need a longer drag
const FLICK = 0.5; // px/ms downward: a quick flick closes from any distance

const scrollerOf = (target: Element, panel: HTMLElement): HTMLElement | null => {
  for (let e: Element | null = target; e && e !== panel.parentElement; e = e.parentElement) {
    const el = e as HTMLElement;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    if (el === panel) break;
  }
  return null;
};

/**
 * Swipe a bottom sheet down to close it, as on iOS and Android: from its handle or head at any time, or from anywhere
 * in it when what is under the finger is scrolled to its top (so a long list still scrolls, and pulling past its top
 * closes). The sheet follows the finger and the backdrop fades; let go past ~30% of its height, or flick, and it
 * slides out and closes, otherwise it springs back. Phones only: elsewhere the window is not a sheet.
 */
export function useSheetSwipe(ref: RefObject<HTMLElement | null>, onClose: () => void, enabled = true) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const layout = matchMedia(SHEET_LAYOUT);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const backdrop = () => {
      const prev = el.previousElementSibling as HTMLElement | null;
      return prev?.className.includes('backdrop') ? prev : document.querySelector<HTMLElement>('.settings-backdrop');
    };
    let start: { x: number; y: number; grab: boolean; scroller: HTMLElement | null } | null = null;
    let dragging = false;
    let dy = 0;
    let last = { y: 0, t: 0 };
    let speed = 0;

    const reset = (animate: boolean) => {
      el.classList.remove('sheet-dragging');
      el.style.transition = animate ? 'transform 0.2s ease-out' : '';
      el.style.transform = '';
      const b = backdrop();
      if (b) b.style.opacity = '';
      if (animate) setTimeout(() => (el.style.transition = ''), 220);
    };

    const onStart = (e: TouchEvent) => {
      start = null;
      dragging = false;
      if (!layout.matches || e.touches.length !== 1) return;
      const target = e.target as Element;
      if (target.closest('input, select, textarea')) return; // a slider or a field keeps its own gesture
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, grab: !!target.closest('.sheet-handle, .account-head'), scroller: scrollerOf(target, el) };
      last = { y: t.clientY, t: e.timeStamp };
      speed = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const down = t.clientY - start.y;
      if (!dragging) {
        if (Math.abs(down) < START && Math.abs(dx) < START) return;
        // upward, sideways, or a list that can still scroll up: not ours
        if (down <= 0 || Math.abs(dx) > Math.abs(down) || (!start.grab && start.scroller && start.scroller.scrollTop > 0)) {
          start = null;
          return;
        }
        dragging = true;
        el.classList.add('sheet-dragging');
        // the sheet is already open: its entry animation must not play again when the drag ends (dropping the
        // class above would restart it, and the sheet would seem to open once more)
        el.style.animation = 'none';
      }
      e.preventDefault(); // the page and the list stay still while the sheet moves
      dy = Math.max(0, down);
      const dt = e.timeStamp - last.t;
      if (dt > 0) speed = (t.clientY - last.y) / dt;
      last = { y: t.clientY, t: e.timeStamp };
      el.style.transform = `translateY(${dy}px)`;
      const b = backdrop();
      if (b) b.style.opacity = String(Math.max(0.2, 1 - dy / el.offsetHeight));
    };
    const onEnd = () => {
      if (!start || !dragging) {
        start = null;
        return;
      }
      start = null;
      dragging = false;
      const far = dy > Math.min(CLOSE_MAX, el.offsetHeight * CLOSE_AT);
      if (!far && speed < FLICK) return reset(true);
      if (reduced.matches) {
        reset(false);
        return close.current();
      }
      el.classList.remove('sheet-dragging');
      el.style.transition = 'transform 0.18s ease-in';
      el.style.transform = 'translateY(100%)';
      const b = backdrop();
      if (b) {
        b.style.transition = 'opacity 0.18s ease-in';
        b.style.opacity = '0';
      }
      setTimeout(() => {
        close.current();
        // a sheet that stays in the page (Play's settings fold back into the header): no leftover drag
        reset(false);
        if (b) b.style.transition = '';
      }, 180);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      reset(false);
      el.style.animation = ''; // closed: a sheet that stays in the page (Play's settings) opens with its animation next time
    };
  }, [ref, enabled]);
}
