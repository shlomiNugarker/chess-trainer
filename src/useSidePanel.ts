import { useLayoutEffect, useState } from 'react';

/**
 * For the side panel next to the board (`<aside>`). On wide screens it scrolls inside (App.css), so a
 * feedback card that appears while it is scrolled down ("you left the line", "not that move", a notice)
 * could be out of sight. This scrolls the panel — only the panel, never the page — to show it.
 * When the panel does not scroll (phones and tablets, where it sits under the board) it does nothing.
 * The text slot at the top of the panel (`.panel-info`, of a fixed height) scrolls inside too: new text shows from its
 * top, and a card that appears in it is scrolled to (under the status line, which stays on top).
 * `step`: what the text is about (Learn: the line and the move). On a phone the panel scrolls under its buttons: when the
 * step changes while the text's start is hidden behind them (scrolled down to read the guide, then "Next"), it goes back
 * to the top, at once.
 * Returns a callback ref for the `<aside>`.
 */
export function useSidePanel<T extends HTMLElement>(step?: string) {
  const [el, setEl] = useState<T | null>(null);

  useLayoutEffect(() => {
    if (!el) return;
    const reveal = (card: Element) => {
      if (el.scrollHeight <= el.clientHeight) return; // not scrolling inside
      const box = el.getBoundingClientRect();
      // on a phone the buttons stay on top of the panel while it scrolls (sticky): the card shows under them
      const pinned = el.querySelector<HTMLElement>(':scope > .panel-buttons');
      const top = pinned && getComputedStyle(pinned).position === 'sticky' ? pinned.getBoundingClientRect().bottom : box.top;
      const r = card.getBoundingClientRect();
      const pad = 8;
      if (r.top < top) el.scrollTop -= top - r.top + pad;
      else if (r.bottom > box.bottom) el.scrollTop += Math.min(r.bottom - box.bottom + pad, r.top - top - pad);
    };
    const infoOf = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>('.panel-info') ?? null;
    const showIn = (info: HTMLElement, card: Element | null) => {
      if (info.scrollHeight <= info.clientHeight) return;
      const head = info.querySelector(':scope > .status')?.getBoundingClientRect().height ?? 0;
      info.scrollTop = card ? card.getBoundingClientRect().top - info.getBoundingClientRect().top + info.scrollTop - head - 8 : 0;
    };
    const mo = new MutationObserver((records) => {
      let info: HTMLElement | null = null;
      for (const rec of records) {
        info ??= infoOf(rec.target);
        for (const n of rec.addedNodes)
          if (n instanceof Element && n.matches('.feedback, .notice')) {
            const slot = infoOf(n);
            if (slot) return showIn(slot, n), reveal(slot);
            return reveal(n);
          }
      }
      if (info) showIn(info, null); // the text changed (the next move's note): from its top
    });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [el]);

  useLayoutEffect(() => {
    if (!el || step === undefined) return;
    const pinned = el.querySelector<HTMLElement>(':scope > .panel-buttons');
    const info = el.querySelector<HTMLElement>(':scope > .panel-info');
    if (!pinned || !info || getComputedStyle(pinned).position !== 'sticky') return;
    if (info.getBoundingClientRect().top < pinned.getBoundingClientRect().bottom) el.scrollTop = 0;
  }, [el, step]);

  return setEl;
}
