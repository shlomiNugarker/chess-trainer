// The pages about openings as they were built: node --experimental-strip-types scripts/check-pages.ts (after `vite build`)
// That every move in them is legal is checked where they are made (build-pages.ts, run here again); here, the rest: each
// is in dist as its text says, has its own title, description, address and picture, is in the sitemap and in Vercel's
// rewrites, leads only to what exists, runs no script, and names nothing of /assets (an installed app's old service
// worker would keep a page that does as the app itself: public/sw.js).

import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildPages, imageOf, LIST, pathOf, SITE, SLUGS } from './build-pages.ts';
import { REPERTOIRES } from '../src/repertoire.ts';
import { ARTICLES } from '../src/articles.ts';
import { arrivalSource } from '../src/arrival.ts';

const problems: string[] = [];
const check = (ok: unknown, what: string) => void (ok || problems.push(what));
const all = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1].replace(/&amp;/g, '&'));

const pages = buildPages();
const paths = pages.map((p) => p.path);
const seen = new Map<string, string>();
const once = (what: string, value: string, slug: string) => {
  check(value && !seen.has(what + value), `${slug}: the same ${what} as ${seen.get(what + value)}`);
  seen.set(what + value, slug);
};

// Vercel's rewrites: an address of a page leads to its file, and any other under /openings to none (so to the 404 page)
type Rewrite = { source: string; destination: string };
const rewrites = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: Rewrite[] }).rewrites;
const served = (path: string): string | null => {
  for (const r of rewrites) {
    const m = path.match(new RegExp(`^${r.source.replace(/:(\w+)\(([^)]+)\)/g, '(?<$1>$2)').replace(/:(\w+)\*/g, '(?<$1>.*)')}$`));
    if (m) return r.destination.replace(/:(\w+)\*?/g, (all, name: string) => m.groups?.[name] ?? all);
  }
  return null;
};
for (const p of ['/openings/xyz', '/openings/italian', '/openings/italian-game/x', '/openingsx']) check(served(p) === null, `vercel.json serves ${p}`);

for (const p of pages) {
  const file = `dist${p.path}/index.html`;
  if (!existsSync(file)) {
    problems.push(`${file} was not built`);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  check(html === p.html, `${p.slug}: dist has another version of it`);
  for (const a of [p.path, `${p.path}/`]) check(served(a) === `${p.path}/index.html`, `vercel.json: ${a} leads to ${served(a)}`);

  once('title', p.title, p.slug);
  once('description', p.description, p.slug);
  once('heading', p.h1, p.slug);
  check(p.title.length <= 65, `${p.slug}: a title of ${p.title.length} letters is cut in the results`);
  check(p.description.length >= 70 && p.description.length <= 170, `${p.slug}: a description of ${p.description.length} letters`);
  check(all(html, /<(h1)>/g).length === 1, `${p.slug}: not one h1`);
  check(html.startsWith('<!doctype html>\n<html lang="he" dir="rtl">'), `${p.slug}: not a Hebrew page`);
  check(all(html, /<link rel="canonical" href="([^"]+)"/g).join() === SITE + p.path, `${p.slug}: its canonical address`);
  check(all(html, /property="og:url" content="([^"]+)"/g).join() === SITE + p.path, `${p.slug}: its og:url`);

  // the picture of a shared link
  const image = `public${imageOf(p.slug)}`;
  check(html.includes(`content="${SITE}${imageOf(p.slug)}"`), `${p.slug}: no og:image`);
  check(existsSync(image) && statSync(image).size < 300 * 1024, `${image}: missing, or over 300 KB (scripts/make-page-images.py)`);

  // no script that runs, nothing from elsewhere, nothing of /assets
  for (const tag of html.match(/<script[^>]*>/g) ?? []) check(tag === '<script type="application/ld+json">', `${p.slug}: a script: ${tag}`);
  for (const json of all(html, /<script type="application\/ld\+json">(.*?)<\/script>/gs)) JSON.parse(json);
  check(!/\son\w+="/.test(html), `${p.slug}: a handler inside a tag`);
  check(!html.includes('/assets/'), `${p.slug}: names a file of /assets`);
  for (const src of [...all(html, /<img[^>]* src="([^"]+)"/g), ...all(html, /<link rel="(?:icon|apple-touch-icon)"[^>]* href="([^"]+)"/g)]) check(src.startsWith('/') && existsSync(`dist${src}`), `${p.slug}: no such file: ${src}`);

  // links: to our pages, to the app (a line it has, in Hebrew, counted as this page's), inside the page
  for (const href of all(html, /<a [^>]*href="([^"]+)"/g)) {
    if (href.startsWith('#')) check(html.includes(`id="${href.slice(1)}"`), `${p.slug}: ${href} is not in it`);
    else if (href.startsWith('/openings')) check(paths.includes(href), `${p.slug}: a link to no page: ${href}`);
    else if (href.startsWith('/privacy')) check(served('/privacy') === '/', `${p.slug}: ${href}`);
    else {
      check(href.startsWith('/?lang=he'), `${p.slug}: a link elsewhere: ${href}`);
      const search = href.slice(1);
      const [rep, line] = new URLSearchParams(search).get('line')?.split('/') ?? [];
      check(!rep || REPERTOIRES.find((r) => r.id === rep)?.lines.some((l) => l.id === line), `${p.slug}: no such line in the app: ${href}`);
      if (p.slug !== LIST) check(arrivalSource(search)?.startsWith('from_page_'), `${p.slug}: an arrival that is not counted as a page's: ${href}`);
    }
  }
  check(p.slug === LIST || /class="button" href="\/\?lang=he&amp;line=/.test(html), `${p.slug}: no button to practise`);

  // for who does not see the board, and for the moves among Hebrew words
  for (const svg of html.match(/<svg class="board"[^>]*>/g) ?? []) check(/role="img" aria-label="[^"]{10,}"/.test(svg), `${p.slug}: a board without words`);
  const words = html.slice(html.indexOf('<main')).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<bdi dir="ltr"[^>]*>.*?<\/bdi>|<p class="moves" dir="ltr"[^>]*>.*?<\/p>/g, '').replace(/<[^>]*>/g, ' ');
  const loose = words.match(/[A-Za-z]?[a-h][1-8]\b|\bO-O\b|\d\.\.\./);
  check(!loose, `${p.slug}: a move not marked as left to right: ${loose?.[0]}`);

  const weight = gzipSync(html).length;
  check(weight <= 25 * 1024, `${p.slug}: ${weight} bytes compressed`);
}

// the app's own links to them (Learn, in Hebrew)
for (const [rep, slug] of Object.entries(ARTICLES)) check(REPERTOIRES.some((r) => r.id === rep) && SLUGS.includes(slug), `src/articles.ts: ${rep} -> ${slug}`);

const sitemap = all(readFileSync('public/sitemap.xml', 'utf8'), /<loc>([^<]+)<\/loc>/g);
check([...sitemap].sort().join() === [`${SITE}/`, `${SITE}/en`, ...SLUGS.map((s) => SITE + pathOf(s))].sort().join(), `sitemap.xml has ${sitemap.join(', ')}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`check-pages: all good (${pages.length} pages)`);
