/**
 * On a phone, scrolls the page so that an element that just appeared (a "done" card, the next step's button) is not
 * hidden under the tab bar. Waits for the board's last move and the new layout to settle first; returns a cancel.
 */
export function revealAboveTabs(get: () => HTMLElement | null, delay = 350): () => void {
  if (!matchMedia('(max-width: 600px)').matches) return () => {};
  const id = window.setTimeout(() => {
    const el = get();
    const bar = document.querySelector('.tabs')?.getBoundingClientRect().top ?? innerHeight;
    const over = el ? el.getBoundingClientRect().bottom - (bar - 12) : 0;
    if (over > 0) window.scrollBy({ top: over, behavior: 'smooth' });
  }, delay);
  return () => clearTimeout(id);
}
