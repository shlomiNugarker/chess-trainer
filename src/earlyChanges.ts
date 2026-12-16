// The settings changed while the modules load, before cloud.ts notices changes (startCloud): a link with a language
// (i18n.ts), a link to a line of a hidden opening, which shows it again (sharedLine.ts). Without the time of the change two
// devices had two values of the same time, and each kept its own. Imported before them in main.tsx; cloud.ts takes the
// list as it starts.

const early = new Map<string, number>();
let native: Storage['setItem'] | null = null;

if (typeof Storage !== 'undefined') {
  native = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    const changed = this === localStorage && this.getItem(key) !== value;
    native!.call(this, key, value);
    if (changed) early.set(key, Date.now());
  };
}

/** The keys changed so far, each with its time; nothing more is noted after it. */
export function takeEarlyChanges(): [string, number][] {
  if (native) Storage.prototype.setItem = native;
  native = null;
  return [...early];
}
