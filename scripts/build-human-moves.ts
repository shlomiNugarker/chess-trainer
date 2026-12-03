// public/human-moves-v1.json: in every position of the book where the opponent is to move, what players play there,
// by rating band (src/humanMovesCore.ts), from the Lichess opening explorer (games under CC0, database.lichess.org).
//
//   LICHESS_TOKEN=... node --experimental-strip-types scripts/build-human-moves.ts
//
// The explorer needs a token (any personal token of a Lichess account, no scope): it stays in the environment of the
// computer that runs this, never in the repository. One request at a time, at least a second apart, a minute's pause
// when asked to slow down (429); every answer is kept in scripts/qa/out/explorer-cache.json, so a run that stops goes
// on where it was. Run it again after changing the lines (scripts/check-human-moves.ts fails until the file covers them),
// with a new version of HUMAN_MOVES_FILE in src/humanMovesCore.ts, so that installed apps load the new numbers.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { BANDS, HUMAN_MOVES_FILE, type Band, type HumanMoves } from '../src/humanMovesCore.ts';
import { REPERTOIRES, buildBook } from '../src/repertoire.ts';

const RATINGS: Record<Band, string> = { low: '0,1000,1200,1400', high: '1600,1800,2000,2200' };
const MIN_GAMES = 50; // fewer: no numbers for that position (the opponent picks among the book alike there)
const MIN_SHARE = 20; // in thousandths: rarer moves are left out
const MAX_MOVES = 8;
const CACHE = 'scripts/qa/out/explorer-cache.json';
const OUT = 'public/' + HUMAN_MOVES_FILE; // changed numbers: raise the version in humanMovesCore.ts first (the service worker keeps files by name)

const token = process.env.LICHESS_TOKEN;
if (!token) {
  console.error('LICHESS_TOKEN is not set: make a personal token at https://lichess.org/account/oauth/token (no scope), then set it in this terminal.');
  process.exit(2);
}

type Answer = { white: number; draws: number; black: number; moves: { san: string; white: number; draws: number; black: number }[] };
const cache: Record<string, Answer> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const save = () => {
  mkdirSync('scripts/qa/out', { recursive: true });
  writeFileSync(CACHE, JSON.stringify(cache));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(fen: string, band: Band): Promise<Answer> {
  const key = `${band} ${fen}`;
  if (cache[key]) return cache[key];
  const url = `https://explorer.lichess.ovh/lichess?variant=standard&speeds=blitz,rapid,classical&ratings=${RATINGS[band]}&moves=${MAX_MOVES}&topGames=0&recentGames=0&fen=${encodeURIComponent(fen)}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'chess-trainer build (github.com/shlomiNugarker/chess-trainer)' } });
    if (res.status === 429) {
      console.log('  asked to slow down: a minute’s pause');
      await sleep(60_000);
      continue;
    }
    if (!res.ok) {
      if (attempt < 3) {
        await sleep(5000 * (attempt + 1));
        continue;
      }
      throw new Error(`${res.status} for ${fen}`);
    }
    const a = (await res.json()) as Answer;
    cache[key] = { white: a.white, draws: a.draws, black: a.black, moves: a.moves.map(({ san, white, draws, black }) => ({ san, white, draws, black })) };
    save();
    await sleep(1100);
    return cache[key];
  }
}

// every position of the book where the opponent is to move (a position reached in several repertoires is asked once)
const positions = new Map<string, string>(); // posKey -> a full FEN of it
for (const r of REPERTOIRES)
  for (const [k] of buildBook(r))
    if (k.split(' ')[1] !== r.userColor && !positions.has(k)) positions.set(k, new Chess(`${k} 0 1`).fen());

const out: HumanMoves = {};
let i = 0;
for (const [k, fen] of positions) {
  i++;
  if (i % 100 === 0) console.log(`${i}/${positions.size}`);
  out[k] = {};
  for (const band of BANDS) {
    const a = await ask(fen, band);
    const games = a.white + a.draws + a.black;
    if (games < MIN_GAMES) continue;
    const list = a.moves
      .map((m) => [m.san, Math.round((1000 * (m.white + m.draws + m.black)) / games)] as [string, number])
      .filter(([, n]) => n >= MIN_SHARE);
    if (list.length) out[k]![band] = list;
  }
}
writeFileSync(OUT, JSON.stringify(out));
console.log(`${OUT}: ${positions.size} positions, ${Object.values(out).filter((b) => Object.keys(b).length).length} with numbers, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
