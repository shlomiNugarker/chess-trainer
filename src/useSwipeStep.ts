import { useEffect, useRef, type RefObject } from 'react';

const MIN = 50; // px sideways
const MAX_MS = 600;

/**
 * A sideways swipe on a card under the board steps through the moves (phones: the card has `touch-action: pan-y`,
 * so scrolling up and down stays the page's). The direction follows reading: in Hebrew a swipe to the right is the
 * next move, in English and Spanish a swipe to the left. Not on the board (that drags pieces) nor on the move strip
 * (it scrolls sideways itself).
 */
export function useSwipeStep(ref: RefObject<HTMLElement | null>, onPrev: () => void, onNext: () => void, enabled = true) {
  const handlers = useRef({ onPrev, onNext });
  useEffect(() => {
    handlers.current = { onPrev, onNext };
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let start: { x: number; y: number; t: number } | null = null;
    const onStart = (e: TouchEvent) => {
      start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const quick = e.timeStamp - start.t < MAX_MS;
      start = null;
      if (!quick || Math.abs(dx) < MIN || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      const rtl = document.documentElement.dir === 'rtl';
      if (rtl ? dx > 0 : dx < 0) handlers.current.onNext();
      else handlers.current.onPrev();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchend', onEnd);
    };
  }, [ref, enabled]);
}
