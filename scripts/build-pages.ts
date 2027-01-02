// The pages about openings, for who searches for one (/openings and /openings/<name>): plain HTML made at build time
// from the texts of pages/he, readable with no script, in one file each (the style and the boards are inside).
//   node --experimental-strip-types scripts/build-pages.ts      writes dist/openings/…; `vite build` runs it (vite.config.ts)
// A text is a small Markdown file: a head of `key: value` lines, then headings, paragraphs, lists, tables, and
//   line <name>: 1.e4 e5 …    (in the head) a line of moves from the first position, by a name
//   :moves main 4-11          these moves of a line
//   :board main 7...          the board after Black's 7th move of it ("7." after White's) | what it shows | the words under it
//   :practise rep/line | text a button that opens this line of the app
//   :letters                  what the letters of the moves mean
//   :openings                 the list of the pages
//   `f7`, `...Nc6`            a square or a move, written left to right; a move has to be in one of the page's lines
//   `@trap 4.Nxe5 Qg5`        moves that follow the line `trap` up to there (no name: `main`)
//   {lines}, {lines rep}      how many lines the app has of the page's opening, or of another
// Every move is played (chess.js): one that is not legal there, or a mate that is none, stops the build. Nothing on a page
// may name a file of /assets: the service workers out there would keep that page as the app's (public/sw.js).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defaultPieces } from 'react-chessboard';
import { Chess } from 'chess.js';
import { REPERTOIRES } from '../src/repertoire.ts';
import { ORDER, WORDS } from '../pages/he/common.ts';

export const SITE = 'https://chess.shlomi.dev';
/** The list page's own name among the texts (pages/he/openings.md), at /openings. */
export const LIST = 'openings';
export const SLUGS = [LIST, ...ORDER];
export const pathOf = (slug: string) => (slug === LIST ? '/openings' : `/openings/${slug}`);
export const imageOf = (slug: string) => `/og/${slug}-v1.png`; // another picture: another number (sw.js keeps a file by its name)

type Line = { sans: string[]; fens: string[]; moves: { from: string; to: string }[] };
export type Page = { slug: string; path: string; title: string; description: string; h1: string; name: string; blurb: string; side: 'w' | 'b'; html: string };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const START = new Chess().fen();

/** Plays moves from a position, each written exactly as it is (a check, a mate, which knight); throws at the first that is not. */
function play(sans: string[], fen = START): Line {
  const c = new Chess(fen);
  const out: Line = { sans, fens: [c.fen()], moves: [] };
  for (const san of sans) {
    const m = c.move(san); // throws when not legal
    if (m.san !== san) throw new Error(`"${san}" is written ${m.san}`);
    out.moves.push({ from: m.from, to: m.to });
    out.fens.push(c.fen());
  }
  return out;
}

/** "4.Ng5 d5 5.exd5" or "4...Qxg5 5.d3": the ply it begins at (0 is White's first move) and its moves; checks the numbers. */
function numbered(text: string): { ply: number; sans: string[] } {
  const words = text.trim().split(/\s+/);
  let ply = -1;
  const sans: string[] = [];
  for (const w of words) {
    const m = w.match(/^(\d+)(\.\.\.|\.)(.+)$/);
    if (m) {
      const at = (Number(m[1]) - 1) * 2 + (m[2] === '...' ? 1 : 0);
      if (ply >= 0 && at !== ply + sans.length) throw new Error(`"${text}": ${w} is out of turn`);
      if (ply < 0) ply = at;
      sans.push(m[3]);
    } else {
      if (ply < 0) throw new Error(`"${text}": no number at its first move`);
      if ((ply + sans.length) % 2 === 0) throw new Error(`"${text}": White's ${w} has no number`);
      sans.push(w);
    }
  }
  return { ply, sans };
}

/** Moves with their numbers, each White's move kept on one row with its answer. */
function written(sans: string[], from: number): string {
  const rows: string[] = [];
  sans.forEach((san, i) => {
    const ply = from + i;
    if (ply % 2 === 0) rows.push(`${ply / 2 + 1}.${san}`);
    else if (!i) rows.push(`${(ply + 1) / 2}...${san}`);
    else rows[rows.length - 1] += ` ${san}`;
  });
  return rows.map((r) => `<span>${esc(r)}</span>`).join(' ');
}

const PIECE = 45; // the size the pieces are drawn in
const pieceIds = (fen: string) => new Set([...fen.split(' ')[0].replace(/[\d/]/g, '')].map((c) => (c === c.toUpperCase() ? `w${c}` : `b${c.toUpperCase()}`)));

/** A board as SVG: the app's colors, the last move marked, the letters and numbers in it; Black's below for Black's openings. */
function board(fen: string, last: { from: string; to: string } | undefined, side: 'w' | 'b', label: string): string {
  const at = (sq: string) => {
    const [f, r] = [sq.charCodeAt(0) - 97, 8 - Number(sq[1])];
    return side === 'w' ? [f * PIECE, r * PIECE] : [(7 - f) * PIECE, (7 - r) * PIECE];
  };
  const dark: string[] = [];
  const pieces: string[] = [];
  const marks: string[] = [];
  fen.split(' ')[0].split('/').forEach((rank, r) =>
    [...rank.replace(/\d/g, (n) => '.'.repeat(Number(n)))].forEach((c, f) => {
      const [x, y] = at('abcdefgh'[f] + (8 - r));
      const isDark = (f + r) % 2 === 1;
      if (isDark) dark.push(`M${x} ${y}h45v45h-45z`);
      if (y === 7 * PIECE) marks.push(`<text x="${x + 42}" y="${y + 42}" text-anchor="end" class="${isDark ? 'd' : 'l'}">${'abcdefgh'[f]}</text>`);
      if (x === 0) marks.push(`<text x="2.5" y="${y + 11}" class="${isDark ? 'd' : 'l'}">${8 - r}</text>`);
      if (c !== '.') pieces.push(`<use href="#${c === c.toUpperCase() ? `w${c}` : `b${c.toUpperCase()}`}" x="${x}" y="${y}" width="45" height="45"/>`);
    }),
  );
  const moved = last ? [last.from, last.to].map((s) => `M${at(s).join(' ')}h45v45h-45z`).join('') : '';
  return (
    `<svg class="board" viewBox="0 0 360 360" width="360" height="360" role="img" aria-label="${esc(label)}">` +
    `<path fill="#ebecd0" d="M0 0h360v360H0z"/><path fill="#739552" d="${dark.join('')}"/>` +
    (moved ? `<path fill="#f6f669" fill-opacity=".5" d="${moved}"/>` : '') +
    `${marks.join('')}${pieces.join('')}</svg>`
  );
}

/** The pieces a page's boards use, drawn once (react-chessboard's, MIT: THIRD_PARTY_NOTICES.md). */
function symbols(ids: Set<string>): string {
  if (!ids.size) return '';
  const draw = (id: string) => {
    const svg = renderToStaticMarkup(createElement(defaultPieces[id] as () => ReactElement));
    return `<symbol id="${id}" viewBox="0 0 45 45">${svg.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</symbol>`;
  };
  return `<svg width="0" height="0" class="pieces" aria-hidden="true">${[...ids].sort().map(draw).join('')}</svg>`;
}

const linesOf = (id: string) => {
  const r = REPERTOIRES.find((x) => x.id === id);
  if (!r) throw new Error(`no such opening in the app: ${id}`);
  return r.lines;
};
const SQUARES = /^[a-h][1-8]$/;
const SAN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;

type Head = Record<string, string>;
function read(slug: string): { head: Head; lines: Map<string, Line>; body: string } {
  const text = readFileSync(`pages/he/${slug}.md`, 'utf8').replace(/\r\n/g, '\n');
  const cut = text.indexOf('\n---\n');
  if (cut < 0) throw new Error(`${slug}: no head`);
  const head: Head = {};
  const lines = new Map<string, Line>();
  for (const row of text.slice(0, cut).split('\n')) {
    const m = row.match(/^([\w ]+): (.+)$/);
    if (!m) throw new Error(`${slug}: a row of the head that is not "key: value": ${row}`);
    if (m[1].startsWith('line ')) {
      const { ply, sans } = numbered(m[2]);
      if (ply) throw new Error(`${slug}: ${m[1]} does not begin at move 1`);
      lines.set(m[1].slice(5), play(sans));
    } else head[m[1]] = m[2];
  }
  for (const k of ['title', 'description', 'h1', 'name', 'blurb']) if (!head[k]) throw new Error(`${slug}: no ${k}`);
  return { head, lines, body: text.slice(cut + 5) };
}

/** Where a page's links into the app lead: in Hebrew, and named, for the count of arrivals (src/arrival.ts). */
const appLink = (utm: string | undefined, more = '') => `/?lang=he${more}${utm ? `&utm_source=page-${utm}` : ''}`;

function render(slug: string): Page {
  const { head, lines, body } = read(slug);
  const side = head.side === 'black' ? 'b' : 'w';
  const used = new Set<string>();
  const line = (name: string) => {
    const l = lines.get(name);
    if (!l) throw new Error(`no line "${name}"`);
    return l;
  };
  // the moves a bare move may be: of the page's own lines, and of the app's lines of its opening
  const known = new Set<string>();
  const bare = (s: string) => s.replace(/[+#]$/, '');
  for (const l of lines.values()) l.sans.forEach((s) => known.add(bare(s)));
  for (const id of (head.app ?? '').split(/\s+/).filter(Boolean)) for (const l of linesOf(id)) l.moves.split(/\s+/).forEach((s) => known.add(bare(s)));

  /** A notation in the text: moves are played, and all of it is written left to right. */
  const notation = (raw: string): string => {
    const m = raw.match(/^(?:@(\w+) )?(.+)$/)!;
    const text = m[2];
    if (/^\d+\./.test(text)) {
      const { ply, sans } = numbered(text);
      const base = ply ? line(m[1] ?? 'main') : null;
      if (base && base.sans.length < ply) throw new Error(`"${raw}": the line ends before it`);
      play(sans, base ? base.fens[ply] : START);
      return `<bdi dir="ltr" translate="no" class="mv">${written(sans, ply)}</bdi>`;
    }
    if (m[1]) throw new Error(`"${raw}": a line is named, and no move number`);
    for (const w of text.split(/[\s-](?!O)/).map((x) => x.replace(/^\.\.\./, ''))) {
      if (SQUARES.test(w)) continue;
      if (/^[KQRBNa-hx+#]$/.test(w)) continue; // a letter itself: a piece, a file, a sign
      if (!SAN.test(w) || !known.has(bare(w))) throw new Error(`"${raw}": ${w} is in none of the page's lines`);
    }
    return `<bdi dir="ltr" translate="no">${esc(text)}</bdi>`;
  };
  const inline = (s: string): string =>
    s
      .split(/(\[[^\]]+\]\([^)]+\))/)
      .map((part) => {
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        return link ? `<a href="${esc(target(link[2]))}">${words(link[1])}</a>` : words(part);
      })
      .join('')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const words = (s: string): string =>
    s
      .split(/(`[^`]+`)/)
      .map((part) => (/^`.+`$/.test(part) ? notation(part.slice(1, -1)) : esc(part.replace(/\{lines(?: (\w+))?\}/g, (_, id?: string) => String(linesOf(id ?? head.app.split(' ')[0]).length)))))
      .join('');
  const target = (to: string) => {
    if (to === 'lessons') return appLink(head.utm, '&basics=1');
    if (to === 'app') return appLink(head.utm);
    if (SLUGS.includes(to)) return pathOf(to);
    if (to.includes('/')) return lineLink(to);
    throw new Error(`a link to nowhere: ${to}`);
  };
  const lineLink = (to: string) => {
    const [rep, id] = to.split('/');
    if (!linesOf(rep).some((l) => l.id === id)) throw new Error(`no such line in the app: ${to}`);
    return appLink(head.utm, `&line=${to}`);
  };

  const command = (row: string): string => {
    const [cmd, ...rest] = row.split(' | ');
    const [what, name, where] = cmd.trim().split(/\s+/);
    if (what === ':moves') {
      const m = where.match(/^(\d+)(\.\.\.)?-(\d+)(\.)?$/);
      if (!m) throw new Error(`${row}: which moves?`);
      const from = (Number(m[1]) - 1) * 2 + (m[2] ? 1 : 0);
      const to = Math.min(Number(m[3]) * 2 - (m[4] ? 1 : 0), line(name).sans.length);
      if (to <= from) throw new Error(`${row}: no such moves`);
      return `<p class="moves" dir="ltr" translate="no">${written(line(name).sans.slice(from, to), from)}</p>`;
    }
    if (what === ':board') {
      const m = where.match(/^(\d+)(\.\.\.|\.)$/);
      if (!m || !rest[0]) throw new Error(`${row}: after which move, and what does it show?`);
      const plies = Number(m[1]) * 2 - (m[2] === '.' ? 1 : 0);
      const l = line(name);
      if (!l.fens[plies]) throw new Error(`${row}: the line ends before it`);
      pieceIds(l.fens[plies]).forEach((p) => used.add(p));
      return `<figure>${board(l.fens[plies], l.moves[plies - 1], side, rest[0].replace(/`/g, ''))}${rest[1] ? `<figcaption>${inline(rest[1])}</figcaption>` : ''}</figure>`;
    }
    if (what === ':practise') return `<p class="go"><a class="button" href="${esc(lineLink(name))}">${inline(rest[0])}</a></p>`;
    if (what === ':letters') return `<p>${inline(WORDS.letters)}</p>`;
    if (what === ':openings') return openings(ORDER);
    throw new Error(`what is ${row}?`);
  };

  const html: string[] = [];
  for (const block of body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
    try {
      const rows = block.split('\n');
      const heading = block.match(/^(#{2,3}) (.+)$/);
      if (heading) html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      else if (block.startsWith(':')) html.push(...rows.map(command));
      else if (rows.every((r) => r.startsWith('- '))) html.push(`<ul>${rows.map((r) => `<li>${inline(r.slice(2))}</li>`).join('')}</ul>`);
      else if (rows.every((r) => /^\d+\) /.test(r))) html.push(`<ol>${rows.map((r) => `<li>${inline(r.replace(/^\d+\) /, ''))}</li>`).join('')}</ol>`);
      else if (rows.every((r) => r.startsWith('|'))) {
        const cells = rows.filter((r) => !/^\|[-| ]+\|$/.test(r)).map((r) => r.slice(1, -1).split('|').map((c) => inline(c.trim())));
        html.push(
          `<div class="table"><table><thead><tr>${cells[0].map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>` +
            `${cells.slice(1).map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`,
        );
      } else if (/^[#|:-]/.test(block)) throw new Error('a block of more than one kind');
      else html.push(`<p>${inline(rows.join(' '))}</p>`);
    } catch (e) {
      throw new Error(`pages/he/${slug}.md: ${(e as Error).message}\n  in: ${block.slice(0, 160)}`);
    }
  }
  const page = { slug, path: pathOf(slug), title: head.title, description: head.description, h1: head.h1, name: head.name, blurb: head.blurb, side: side as 'w' | 'b' };
  return { ...page, html: whole(page, symbols(used) + html.join('\n'), head.utm) };
}

/** The pages as a list of links: the name, for which side, and a sentence. */
function openings(slugs: string[]): string {
  return `<ul class="openings">${slugs
    .map((s) => {
      const { head } = read(s);
      return `<li><a href="${pathOf(s)}"><strong>${esc(head.name)}</strong> <span class="side">${head.side === 'black' ? WORDS.asBlack : WORDS.asWhite}</span><span class="blurb">${esc(head.blurb).replace(/\b[a-h][1-8]\b/g, '<bdi dir="ltr">$&</bdi>')}</span></a></li>`;
    })
    .join('')}</ul>`;
}

const STYLE = `
:root{color-scheme:light dark;--bg:#fbfaf7;--card:#fff;--text:#22252b;--text-2:#555b66;--line:#dcdad3;--link:#1d6b34;--button:#22743a;--on-button:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#16181d;--card:#1f2229;--text:#e8e6e3;--text-2:#a7abb3;--line:#2f343d;--link:#7fcb8a;--button:#5fb36b;--on-button:#0f1a11}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:1.0625rem/1.7 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;overflow-wrap:break-word}
a{color:var(--link);text-underline-offset:.2em}
a:focus-visible{outline:3px solid var(--link);outline-offset:2px;border-radius:4px}
.skip{position:absolute;inset-inline-start:8px;top:-60px;background:var(--card);padding:10px 14px}
.skip:focus{top:8px}
.top,main,footer{max-width:42rem;margin:0 auto;padding-inline:16px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-block:8px;border-bottom:1px solid var(--line)}
.top a{display:inline-flex;align-items:center;gap:8px;min-height:44px;text-decoration:none;font-weight:600}
.top .home{color:var(--text)}
.top img{border-radius:7px}
.crumbs{font-size:.875rem;color:var(--text-2);margin-top:12px}
.crumbs a{display:inline-block;padding-block:8px}
h1{font-size:1.9rem;line-height:1.25;margin:.3em 0 .6em}
h2{font-size:1.4rem;line-height:1.3;margin:2em 0 .5em}
h3{font-size:1.15rem;line-height:1.35;margin:1.6em 0 .4em}
p,ul,ol{margin:0 0 1em}
ul,ol{padding-inline-start:1.4em}
li{margin-bottom:.45em}
bdi{font-weight:600}
h2 bdi,h3 bdi,strong bdi{font-weight:inherit}
.mv span,.moves span{white-space:nowrap}
.moves{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;font-weight:600;text-align:left;display:flex;flex-wrap:wrap;gap:2px 14px}
figure{margin:1.4em 0;text-align:center}
.board{display:block;width:100%;max-width:360px;height:auto;margin:0 auto;border-radius:8px}
.board text{font:700 11px system-ui,Arial,sans-serif;direction:ltr}
.board .d{fill:#fff}.board .l{fill:#4d6b33}
.pieces{position:absolute}
figcaption{font-size:.9375rem;color:var(--text-2);margin-top:.5em}
.table{margin:0 0 1.2em}
table{width:100%;border-collapse:collapse}
th,td{text-align:start;vertical-align:top;padding:9px 6px;border-bottom:1px solid var(--line);font-weight:400}
thead th{font-weight:600;color:var(--text-2);font-size:.9375rem}
.go{margin:1.4em 0}
.button{display:block;text-align:center;background:var(--button);color:var(--on-button);font-weight:700;text-decoration:none;padding:13px 20px;border-radius:10px}
.openings{list-style:none;padding:0}
.openings a{display:block;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;text-decoration:none}
.openings .side{font-size:.875rem;color:var(--text-2)}
.openings .blurb{display:block;color:var(--text);font-size:.9375rem;line-height:1.5}
footer{margin-top:3em;padding-block:16px 32px;border-top:1px solid var(--line);color:var(--text-2);font-size:.9375rem}
footer a{display:inline-block;padding-block:9px}
@media (min-width:40rem){.button{display:inline-block;min-width:20rem}}
@media print{.top,.go,footer,.skip{display:none}}
`.replace(/\n/g, '');

function whole(p: Omit<Page, 'html'>, content: string, utm?: string): string {
  const list = p.slug === LIST;
  const url = SITE + p.path;
  const crumbs = [{ name: WORDS.app, item: `${SITE}/` }, { name: WORDS.list, item: `${SITE}/openings` }, ...(list ? [] : [{ name: p.name, item: url }])];
  const data = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })) };
  const meta = (key: 'name' | 'property', id: string, value: string) => `<meta ${key}="${id}" content="${esc(value)}">`;
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
${meta('name', 'description', p.description)}
<link rel="canonical" href="${url}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#16181d" media="(prefers-color-scheme: dark)">
${meta('property', 'og:type', list ? 'website' : 'article')}
${meta('property', 'og:site_name', 'Chess Trainer')}
${meta('property', 'og:title', p.title)}
${meta('property', 'og:description', p.description)}
${meta('property', 'og:url', url)}
${meta('property', 'og:image', SITE + imageOf(p.slug))}
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
${meta('property', 'og:image:alt', p.h1)}
<meta property="og:locale" content="he_IL">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<style>${STYLE}</style>
</head>
<body>
<a class="skip" href="#text">${WORDS.skip}</a>
<header class="top"><a class="home" href="${esc(appLink(utm))}"><img src="/favicon.svg" width="32" height="32" alt="">${WORDS.app}</a><a href="${esc(appLink(utm))}">${WORDS.toApp}</a></header>
<main id="text">
${list ? '' : `<nav class="crumbs" aria-label="${WORDS.crumbs}"><a href="/openings">${WORDS.list}</a> <span aria-hidden="true">‹</span> ${esc(p.name)}</nav>\n`}<h1>${esc(p.h1)}</h1>
${content}
${list ? '' : `<h2>${WORDS.more}</h2>\n${openings(ORDER.filter((s) => s !== p.slug))}\n<p><a href="/openings">${WORDS.all}</a></p>`}
</main>
<footer><a class="home" href="${esc(appLink(utm))}">${WORDS.app}</a>. ${WORDS.foot} <a href="/privacy?lang=he">${WORDS.privacy}</a></footer>
</body>
</html>
`;
}

export const buildPages = (): Page[] => SLUGS.map(render);

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/build-pages.ts')) {
  for (const p of buildPages()) {
    mkdirSync(`dist${p.path}`, { recursive: true });
    writeFileSync(`dist${p.path}/index.html`, p.html);
  }
  console.log(`build-pages: ${SLUGS.length} pages`);
}
