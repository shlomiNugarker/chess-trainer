// The languages of the app, no library. Every text is written in place in English: tr('Close'). Every other language
// has a dictionary keyed by the English text (src/lang/<id>.ts), loaded only when that language is chosen; a text
// missing there shows in English (scripts/check-i18n.ts fails on it).
// The current language is module state, so plain modules (tips, errors) can use tr() too;
// React re-renders through useLang().
//
// A text with values: tr(msg`Step ${n}`) — the key is 'Step {0}', so a translation can put the values in another
// order. Values are numbers, names or other tr() results, never English words. What belongs to a value is part of it
// ('41%', '3/83'): in a right-to-left language every value is kept apart from the text around it.

import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'es' | 'he';
type Dict = Record<string, string>;
/** The opening lines of a repertoire in another language, by the id of the line. */
export type LineText = { name: string; idea: string; notes: Record<string, string> };
export type RepertoireText = { name: string; lines: Record<string, LineText> };
type Explanations = Record<string, RepertoireText>;

/** Adding a language: a line here, its dictionary in src/lang/, and an entry in LOADERS. */
export const LANGS: { id: Lang; locale: string; dir: 'ltr' | 'rtl' }[] = [
  { id: 'en', locale: 'en-GB', dir: 'ltr' },
  { id: 'es', locale: 'es-ES', dir: 'ltr' },
  { id: 'he', locale: 'he-IL', dir: 'rtl' },
];

type Texts = { dict: Dict; explanations: Explanations | null };
const LOADERS: Partial<Record<Lang, () => Promise<Texts>>> = {
  es: async () => ({ dict: (await import('./lang/es.ts')).default, explanations: null }),
  // the openings' texts (363KB) come on demand: Basics and Practice need none of them (requireExplanations)
  he: async () => ({ dict: (await import('./lang/he.ts')).default, explanations: null }),
};
/** The opening lines' texts of a language, loaded when a screen that shows them opens. */
const EXPLAINED: Partial<Record<Lang, () => Promise<Explanations>>> = {
  he: async () => (await import('./lang/repertoire.he.ts')).default,
};

/** The language's name in the language itself. */
export function langName(id: Lang): string {
  const name = new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id;
  return name.charAt(0).toLocaleUpperCase(id) + name.slice(1);
}

const KEY = 'chess-trainer:lang';
const info = (id: Lang) => LANGS.find((l) => l.id === id)!;
const isLang = (x: unknown): x is Lang => LANGS.some((l) => l.id === x);

/**
 * The language a link asks for (?lang=he), and the query without it (other parameters, such as utm_*, stay).
 * Pure, for scripts/check-i18n.ts.
 */
export function langFromSearch(search: string): { lang: Lang | null; rest: string } {
  const q = new URLSearchParams(search);
  // "he", "HE", "he-IL" (a locale, as some sites write it): the language
  const asked = q.get('lang')?.trim().toLowerCase().split(/[-_]/)[0] ?? null;
  if (asked === null) return { lang: null, rest: search };
  q.delete('lang');
  const rest = q.toString();
  return { lang: isLang(asked) ? asked : null, rest: rest ? `?${rest}` : '' };
}

const atEnglishPage = () => typeof window !== 'undefined' && /^\/en\/?$/.test(location.pathname);

/** Another language than English: the address is not /en any more, or a reload would bring English back. */
function leaveEnglishPage(next: Lang) {
  if (next !== 'en' && atEnglishPage()) history.replaceState(history.state, '', `/${location.search}${location.hash}`);
}

/**
 * A link's language wins, and is kept like a choice made in the app; the parameter leaves the address bar. /en (the
 * English link: its page shows English when shared, see vite.config.ts) is ?lang=en, but stays in the address bar:
 * Google runs the app, and took the move from /en to / for a redirect, so the English page was never in its results.
 */
function fromLink(): Lang | null {
  const { lang: asked, rest } = langFromSearch(location.search);
  if (rest !== location.search) history.replaceState(history.state, '', location.pathname + rest + location.hash);
  const lang = asked ?? (atEnglishPage() ? 'en' : null);
  if (!lang) return null;
  try {
    localStorage.setItem(KEY, JSON.stringify(lang));
  } catch {
    /* storage unavailable — the language still applies now */
  }
  return lang;
}

/** The language of the link, the saved one, or the browser's (English when the app does not speak it). */
function preferred(): Lang {
  if (typeof window === 'undefined') return 'en'; // Node (scripts/)
  const linked = fromLink();
  if (linked) return linked;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isLang(saved)) return saved;
  } catch {
    /* storage unavailable — fall through */
  }
  const browser = navigator.language.toLowerCase();
  return LANGS.find((l) => browser.startsWith(l.id))?.id ?? 'en';
}

let wanted: Lang = preferred();
let lang: Lang = 'en'; // until the dictionary is here
let texts: Texts | null = null;
const listeners = new Set<() => void>();

function show(next: Lang, t: Texts | null) {
  lang = next;
  texts = t;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.documentElement.dir = info(lang).dir;
    document.title = tr('Chess Trainer');
  }
  listeners.forEach((l) => l());
}

/** Shows `next` as soon as its texts are loaded; if they cannot be (first time, offline), the app stays as it is. */
async function load(next: Lang) {
  wanted = next;
  leaveEnglishPage(next);
  const get = LOADERS[next];
  if (!get) return show(next, null);
  try {
    const t = await get();
    if (wanted === next) show(next, { ...t, explanations: t.explanations ?? explained.get(next) ?? null }); // not if another language was chosen meanwhile
  } catch {
    /* not loaded: the language shown now stays, and the choice is tried again at the next start */
  }
}

show(lang, null);
/** Settles when the first language is ready (or could not be loaded, or takes too long): the app renders then. */
export const langReady: Promise<unknown> = Promise.race([load(wanted), new Promise((r) => setTimeout(r, LOADERS[wanted] ? 3000 : 0))]);

export const getLang = () => lang;

export function setLang(next: Lang) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable — ignore */
  }
  void load(next);
}

// the language chosen in another tab of the app: this one follows it
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || e.newValue === null) return;
    try {
      const next: unknown = JSON.parse(e.newValue);
      if (isLang(next) && next !== wanted) void load(next);
    } catch {
      /* not a language — ignore */
    }
  });

export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => lang,
  );
}

/** An English text with values. */
export type Msg = { key: string; values: (string | number)[] };
export const msg = (parts: TemplateStringsArray, ...values: (string | number)[]): Msg => ({
  key: parts.reduce((s, p, i) => `${s}{${i - 1}}${p}`),
  values,
});

/** Marks a text of a table that is shown later: { fork: trKey('Fork') } and tr(TABLE[x]). */
export const trKey = (en: string) => en;

// a value stands by itself in a right-to-left text: "Qa4+", "10+" and "41%" left to right (a browser shows a value with
// no letters in it, like "10+", in the direction around it), a name in its own direction
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const apart = (v: string | number) => {
  if (info(lang).dir !== 'rtl') return String(v);
  return RTL_LETTER.test(String(v)) ? `\u2068${v}\u2069` : `\u2066${v}\u2069`;
};

/** The text in the current language. `context`: for an English text that other languages say in more than one way. */
export function tr(en: string | Msg, context?: string): string {
  const key = typeof en === 'string' ? en : en.key;
  const text = (context && texts?.dict[`${key}|${context}`]) ?? texts?.dict[key] ?? key;
  return typeof en === 'string' ? text : text.replace(/\{(\d+)\}/g, (_, i: string) => apart(en.values[Number(i)]));
}

const explaining = new Map<Lang, Promise<void>>();
const explained = new Map<Lang, Explanations>(); // loaded: kept for a switch back to the language
const unexplained = new Set<Lang>(); // could not be loaded (offline, the first time): the names stay in English

function loadExplanations(l: Lang): Promise<void> {
  let p = explaining.get(l);
  if (!p) {
    p = EXPLAINED[l]!()
      .then((e) => {
        explained.set(l, e);
        if (lang === l && texts) show(l, { ...texts, explanations: e });
      })
      .catch(() => {
        unexplained.add(l);
        explaining.delete(l); // tried again next time a screen asks
      });
    explaining.set(l, p);
  }
  return p;
}

/**
 * For a screen that shows openings' names and notes: in a language that has them (Hebrew), it waits for them (it
 * throws the promise, for React's Suspense), so no English name flashes before its translation. Not loaded (offline):
 * the screen shows, in English.
 */
export function requireExplanations() {
  if (!EXPLAINED[lang] || texts?.explanations || unexplained.has(lang)) return;
  throw loadExplanations(lang);
}

/** The opening lines in the current language; null: in English (src/repertoire.ts). */
export const explanations = () => texts?.explanations ?? null;
/** Are the explanations of the openings in the current language? */
export const hasExplanations = () => lang === 'en' || explanations() !== null || (!!EXPLAINED[lang] && !unexplained.has(lang)); // or on their way

export const dir = () => info(lang).dir;

/** For dates and numbers. */
export const locale = () => info(lang).locale;

// with the month's name ("8 Dec 2026"): "08/12/2026" reads as August 12 to some and as December 8 to others
export const formatDate = (t: number) => new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
