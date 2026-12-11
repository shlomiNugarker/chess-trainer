// The beginner bot of Basics: Stockfish at a fixed depth (the same strength on every device), and on top of it the
// mistakes people of that level make (research, notes: the plan's section 10) - it leaves a piece attacked, takes a
// protected piece, plays a natural move that is not the best, misses its own mate and free material - at rates by
// level. Seeded: the same game and move number give the same choice, so a game can be replayed and checked.
// decide() is pure (the engine's lines in, a move out): scripts/check-bot.ts tests it without an engine.

import type { Line } from '../engine.ts';
import { winPercent } from '../engine.ts';
import { VALUE, captureResult, gainOn } from './see.ts';
import { game, play, withTurn } from './rules.ts';

export const LEVELS = [200, 400, 600, 800, 1000] as const;
export type Level = (typeof LEVELS)[number];

/** Per level: a mistake's chance per move, missing its own mate in one, missing a free piece, and how loosely it picks. */
const STYLE: Record<Level, { error: number; missMate: number; missFree: number; temperature: number }> = {
  200: { error: 0.33, missMate: 0.4, missFree: 0.25, temperature: 12 },
  400: { error: 0.27, missMate: 0.3, missFree: 0.2, temperature: 9 },
  600: { error: 0.22, missMate: 0.2, missFree: 0.17, temperature: 7 },
  800: { error: 0.18, missMate: 0.12, missFree: 0.15, temperature: 5 },
  1000: { error: 0.14, missMate: 0.06, missFree: 0.12, temperature: 3.5 },
};

/** A small fast random generator (mulberry32): the same seed, the same numbers. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed for one move of one game. */
export function seedOf(gameId: string, ply: number): number {
  let h = 2166136261;
  for (const c of `${gameId}:${ply}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export type Decision = {
  uci: string;
  why: 'only' | 'opening' | 'normal' | 'mistake' | 'mate' | 'missed mate' | 'missed piece' | 'converting';
};

/** What the bot knows of its game: the move number, when it last made a mistake, the positions already seen. */
export type BotMemory = { ply: number; lastMistake: number; seen: string[] };

const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const san = (fen: string, uci: string) => play(fen, uci.slice(0, 2), uci.slice(2, 4));

/**
 * The bot's move in `fen` (its turn), from the engine's best lines there (MultiPV, best first).
 * Null when there is nothing to play.
 */
export function decide(fen: string, lines: Line[], level: Level, r: () => number, mem: BotMemory): Decision | null {
  const legal = game(fen).moves({ verbose: true });
  if (!legal.length) return null;
  if (legal.length === 1) return { uci: legal[0].from + legal[0].to, why: 'only' };
  const style = STYLE[level];
  // never stalemate the other side (a draw out of nowhere teaches nothing), nor repeat a position when winning
  const fine = lines.filter((l) => {
    const after = l.uci && san(fen, l.uci);
    return after && !game(after.fen).isStalemate();
  });
  const pool = fine.length ? fine : lines;
  if (!pool.length) return { uci: legal[0].from + legal[0].to, why: 'normal' };
  const best = pool[0];
  const wp = (l: Line) => winPercent(l);

  // its own mate in one: sometimes not seen
  const mateNow = pool.find((l) => l.mate === 1);
  if (mateNow) {
    const other = pool.find((l) => l.mate !== 1);
    return r() < style.missMate && other ? { uci: other.uci, why: 'missed mate' } : { uci: mateNow.uci, why: 'mate' };
  }

  // a mistake people of this level make: not in the opening, not twice in a row
  const slip = (): Decision | null => {
    if (mem.ply < 6 || mem.ply - mem.lastMistake < 3 || r() >= style.error) return null;
    const uci = pickMistake(fen, pool, legal, r);
    return uci && !game(san(fen, uci)!.fen).isStalemate() ? { uci, why: 'mistake' } : null;
  };

  // far ahead: plays it out, without wandering or repeating. At the two lowest levels it goes on making mistakes there
  // too: playing the engine's best move to the end, it gave a beginner who lost a queen no way back (simulated
  // learners won 30% of the games at 200; 50% with this, the plan's aim)
  const winning = best.mate !== null ? best.mate > 0 : (best.cp ?? 0) >= 500;
  if (winning) {
    const mistake = level <= 400 ? slip() : null;
    if (mistake) return mistake;
    const fresh = pool.find((l) => !mem.seen.includes(key(san(fen, l.uci)!.fen)));
    return { uci: (fresh ?? best).uci, why: 'converting' };
  }

  // a free piece on offer: sometimes not seen
  const bestMove = legal.find((m) => m.from + m.to === best.uci.slice(0, 4));
  if (bestMove?.captured && captureResult(fen, bestMove.from, bestMove.to) >= VALUE.n && r() < style.missFree) {
    const quiet = pool.find((l) => !legal.find((m) => m.from + m.to === l.uci.slice(0, 4))?.captured);
    if (quiet) return { uci: quiet.uci, why: 'missed piece' };
  }

  const mistake = slip();
  if (mistake) return mistake;

  // an ordinary move: one of the good ones, the better ones likelier (tighter in the opening)
  const opening = mem.ply < 6;
  const options = opening ? pool.slice(0, 4) : pool;
  const t = opening ? Math.min(style.temperature, 4) : style.temperature;
  const top = wp(options[0]);
  const weights = options.map((l) => Math.exp((wp(l) - top) / t));
  let x = r() * weights.reduce((a, b) => a + b, 0);
  for (const [i, w] of weights.entries()) {
    x -= w;
    if (x <= 0) return { uci: options[i].uci, why: opening ? 'opening' : 'normal' };
  }
  return { uci: options[0].uci, why: opening ? 'opening' : 'normal' };
}

/**
 * A mistake of four kinds, as people of these levels make them (the calibration lab measures the result): a piece
 * moved where it can be taken, an attacked piece left where it is, a protected piece taken, or a natural move that is
 * not among the best. The least bad of its kind that still
 * costs something (a bot that throws its queen away is no fun to beat).
 */
type Legal = { from: string; to: string; captured?: string; piece: string };

function pickMistake(fen: string, pool: Line[], legal: Legal[], r: () => number): string | null {
  const me = fen.split(' ')[1] as 'w' | 'b';
  const them = me === 'w' ? 'b' : 'w';
  const kinds: { weight: number; move: () => string | null }[] = [
    {
      weight: 35,
      move: () => {
        // the commonest one at this level: a piece moved to a square where it can be taken, the cheapest such
        // loss of at least a minor piece... or a pawn's worth more when nothing else fits
        const hung = legal
          .filter((m) => !m.captured && m.piece !== 'k')
          .map((m) => {
            const after = play(fen, m.from, m.to)!.fen;
            return { uci: m.from + m.to, loss: game(after).inCheck() ? 0 : gainOn(after, m.to, them) };
          })
          .filter((m) => m.loss >= 2)
          .sort((a, b) => a.loss - b.loss);
        return hung.length ? hung[Math.floor(r() * Math.min(3, hung.length))].uci : null;
      },
    },
    {
      weight: 30,
      move: () => {
        // a piece of its own that can be won now: a quiet move elsewhere leaves it there
        const g = game(fen);
        const attacked = g.board().flat().filter((p) => p && p.color === me && p.type !== 'k' && gainOn(withTurn(fen, them), p.square, them) > 0).map((p) => p!.square as string);
        if (!attacked.length) return null;
        const quiet = pool.find((l) => !attacked.includes(l.uci.slice(0, 2)) && !legal.find((m) => m.from + m.to === l.uci.slice(0, 4))?.captured);
        return quiet?.uci ?? null;
      },
    },
    {
      weight: 15,
      move: () => {
        // a capture that loses material in the end: the cheapest such loss
        const greedy = legal
          .filter((m) => m.captured && m.captured !== 'k')
          .map((m) => ({ uci: m.from + m.to, loss: -captureResult(fen, m.from, m.to) }))
          .filter((m) => m.loss >= 2)
          .sort((a, b) => a.loss - b.loss)[0];
        return greedy?.uci ?? null;
      },
    },
    {
      weight: 20,
      move: () => {
        // a natural move further down the engine's list, that costs something but not everything
        const top = winPercent(pool[0]);
        const natural = pool.slice(3).filter((l) => top - winPercent(l) >= 15 && top - winPercent(l) <= 40);
        return natural.length ? natural[Math.floor(r() * natural.length)].uci : null;
      },
    },
  ];
  // try the kinds in a weighted random order: the first one that fits this position
  const order = [...kinds].sort((a, b) => r() * b.weight - r() * a.weight);
  for (const k of order) {
    const m = k.move();
    if (m) return m;
  }
  return null;
}

/** How long the bot "thinks" (ms): about 1.5 s, quicker for a forced move, longer in a sharp position. */
export function thinkTime(r: () => number, lines: Line[], legalCount: number): number {
  if (legalCount <= 1) return 400 + r() * 400;
  const normal = Math.sqrt(-2 * Math.log(Math.max(r(), 1e-9))) * Math.cos(2 * Math.PI * r());
  let ms = Math.exp(Math.log(1500) + 0.5 * normal);
  const spread = lines.length > 1 ? winPercent(lines[0]) - winPercent(lines[lines.length - 1]) : 0;
  if (spread > 30) ms *= 1.6;
  return Math.max(400, Math.min(6000, ms));
}
