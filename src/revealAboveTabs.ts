/**
 * On a phone, scrolls the page, or the panel that scrolls by itself (the puzzles' under the board), so that an element
 * that just appeared (a "done" card, the next step's button) is not hidden under the tab bar. Waits for the board's
 * last move and the new layout to settle first; returns a cancel.
 */
export function revealAboveTabs(get: () => HTMLElement | null, delay = 350): () => void {
  if (!matchMedia('(max-width: 600px)').matches) return () => {};
  const id = window.setTimeout(() => {
    const el = get();
    if (!el) return;
    const bar = document.querySelector('.tabs')?.getBoundingClientRect().top ?? innerHeight;
    // the panel under the board may scroll by itself (the puzzles' on a phone): that is what moves, not the page
    let box: HTMLElement | null = el.parentElement;
    while (box && box !== document.body) {
      if (/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1) break;
      box = box.parentElement;
    }
    const inner = box && box !== document.body ? box : null;
    const r = el.getBoundingClientRect();
    const end = Math.min(bar - 12, inner ? inner.getBoundingClientRect().bottom : Infinity);
    const top = inner ? inner.getBoundingClientRect().top : 0;
    const over = Math.min(r.bottom - end, r.top - top); // all of it in view, its top not past the top
    if (over > 0) (inner ?? window).scrollBy({ top: over, behavior: 'smooth' });
  }, delay);
  return () => clearTimeout(id);
}
