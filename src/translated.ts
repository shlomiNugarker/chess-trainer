// The page translated by the browser (Chrome's "Translate", Google Translate): it takes each text out of the page and
// puts its own <font> there. React still holds the text it made: changing it changed nothing on the screen (an old
// "Next: 1.d4" stayed), and removing it threw ("removeChild: not a child of this node") and took the whole screen down
// ("Test me" in a translated Learn, found 11 Dec 2026). Here each text taken out is tied to the <font> in its place:
// when React changes the text it comes back (and is translated anew), and when React removes or moves it the <font> goes.
// Nothing is touched on a page that is not translated.

const stands = new Map<Node, Element>(); // a text taken out -> the <font> in its place
const isFont = (n: Node | null | undefined): n is Element => n?.nodeName === 'FONT';

/** The text is no longer translated here: its <font> leaves the map; returns it. */
function forget(text: Node): Element | undefined {
  const font = stands.get(text);
  stands.delete(text);
  return font;
}

let patched = false;
/** React's own calls, about a text that is not where React left it: done to the <font> in its place. */
function patch() {
  if (patched) return;
  patched = true;
  const { removeChild, insertBefore, appendChild } = Node.prototype;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode === this || !stands.has(child)) return removeChild.call(this, child) as T;
    forget(child)?.remove();
    return child;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (stands.has(node)) forget(node)?.remove();
    const font = ref && ref.parentNode !== this ? stands.get(ref) : undefined;
    return insertBefore.call(this, node, font ? (font.parentNode === this ? font : null) : ref) as T;
  };
  Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
    if (stands.has(node)) forget(node)?.remove();
    return appendChild.call(this, node) as T;
  };
}

export function startTranslated() {
  // a text React changed while it is out of the page: back in its place
  const changed = new MutationObserver((records) => {
    for (const { target } of records) {
      const font = forget(target);
      if (font?.parentNode) font.replaceWith(target);
    }
  });
  new MutationObserver((records) => {
    let used: Set<Element> | undefined;
    for (const r of records)
      for (const text of r.removedNodes) {
        if (text.nodeType !== Node.TEXT_NODE || text.isConnected || stands.has(text)) continue;
        // replaced in one step, or the <font> put before the text and the text then removed
        const font = [...r.addedNodes].find(isFont) ?? (isFont(r.previousSibling) ? r.previousSibling : undefined);
        if (!font?.isConnected) continue;
        used ??= new Set(stands.values());
        if (used.has(font)) continue; // another text's
        used.add(font);
        stands.set(text, font);
        changed.observe(text, { characterData: true });
        patch();
      }
    // what left the page with its screen is not kept
    if (stands.size > 500) for (const [text, font] of stands) if (!font.isConnected) stands.delete(text);
  }).observe(document.getElementById('root')!, { childList: true, subtree: true });
}
