// A browser that keeps nothing (all cookies blocked: localStorage throws; or storage full): the app would forget every
// answer at once (the puzzle rating stuck at 1200, no mistake counted). Then what is stored is kept in memory instead,
// for this visit, starting from what could still be read, and `storageLost` tells the user it goes when the page closes.
// Imported first in main.tsx: other modules read the storage as they load.

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  constructor(from?: Storage) {
    try {
      for (let i = 0; from && i < from.length; i++) {
        const k = from.key(i);
        if (k !== null) this.items.set(k, from.getItem(k) ?? '');
      }
    } catch {
      /* nothing readable: an empty start */
    }
  }
  get length() {
    return this.items.size;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.items.set(k, String(v));
  }
  removeItem(k: string) {
    this.items.delete(k);
  }
  clear() {
    this.items.clear();
  }
}

function replaced(name: 'localStorage' | 'sessionStorage'): boolean {
  let store: Storage | undefined;
  try {
    store = window[name];
    store.setItem('__probe', '1');
    store.removeItem('__probe');
    return false;
  } catch {
    try {
      Object.defineProperty(window, name, { value: new MemoryStorage(store), configurable: true });
    } catch {
      /* cannot be replaced: each write fails quietly, as before */
    }
    return true;
  }
}

/** Nothing is saved on this device: progress lasts until the page closes. */
export const storageLost = typeof window !== 'undefined' && replaced('localStorage');
/** sessionStorage is the copy in memory: it does not survive a reload (nothing kept in it can stop a reload loop). */
export const sessionLost = typeof window !== 'undefined' && replaced('sessionStorage');
