// For the checks that run the app's own modules in Node, network and all (check-sending.ts): import it first. Imports
// without an extension find their .ts file, `import.meta.env` holds `globalThis.APP_ENV`, `globalThis.APP_STUBS` gives a file ("/src/appCheck.ts") another source, and the browser's storages are
// small stand-ins (a Storage class with a prototype, as cloud.ts wraps it), each as large as `room` characters.
declare global {
  // eslint-disable-next-line no-var
  var APP_ENV: Record<string, string> | undefined;
  // eslint-disable-next-line no-var
  var APP_STUBS: Record<string, string> | undefined;
}

import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith('.') && context.parentURL?.includes('/src/') ? new URL(specifier, context.parentURL) : null;
    if (local && !existsSync(local)) for (const ext of ['.ts', '.tsx']) if (existsSync(new URL(local.href + ext))) return next(local.href + ext, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    const stub = Object.entries(globalThis.APP_STUBS ?? {}).find(([file]) => url.endsWith(file));
    if (stub) return { format: url.endsWith('.ts') ? 'module-typescript' : 'module', shortCircuit: true, source: stub[1] };
    if (!url.includes('/src/') || !url.split('?')[0].endsWith('.ts')) return next(url, context);
    return { format: 'module-typescript', shortCircuit: true, source: `import.meta.env = globalThis.APP_ENV ?? {};${readFileSync(fileURLToPath(url.split('?')[0]), 'utf8')}` };
  },
});

export class Storage {
  items = new Map<string, string>();
  room = Infinity;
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
    const others = [...this.items].reduce((n, [x, y]) => n + (x === k ? 0 : x.length + y.length), 0);
    if (others + k.length + v.length > this.room) throw new DOMException('full', 'QuotaExceededError');
    this.items.set(k, v);
  }
  removeItem(k: string) {
    this.items.delete(k);
  }
}

export const local = new Storage();
export const session = new Storage();
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false, documentElement: { lang: '', dir: '', className: '' }, title: '' });
const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set('Storage', Storage);
set('localStorage', local);
set('sessionStorage', session);
set('document', doc);
set('location', { search: '', hash: '', pathname: '/', hostname: 'localhost', reload() {} });
set('history', { state: null, replaceState() {} });
set('navigator', { language: 'en', onLine: true });
set('window', Object.assign(new EventTarget(), { localStorage: local, sessionStorage: session, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), matchMedia: () => ({ matches: false }) }));
set('matchMedia', () => ({ matches: false }));
