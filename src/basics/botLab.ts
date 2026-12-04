// The bot's lab (QA only, ?botlab=1): plays the bot against itself and measures it with a stronger search - how
// many mistakes it makes per 100 moves at each level (a move that loses 150 centipawns or more, counted while the game
// is still undecided), and who wins between levels. scripts/qa/basics.py --only bot runs it and checks the numbers.

import { Engine, winPercent } from '../engine';
import { decide, rng, seedOf, type BotMemory, type Level } from './bot';
import { game, play } from './rules';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const cpOf = (a: { cp: number | null; mate: number | null }) => (a.mate !== null ? (a.mate > 0 ? 1500 : -1500) : a.cp ?? 0);

export type LabGame = { result: 'w' | 'b' | 'draw'; plies: number; mistakes: { w: number; b: number }; live: { w: number; b: number }; searchMs: number[] };

async function playGame(white: Level, black: Level, id: string, bot: Engine, judge: Engine): Promise<LabGame> {
  let fen = START;
  const seen: string[] = [];
  const mem: Record<'w' | 'b', BotMemory> = { w: { ply: 0, lastMistake: -99, seen }, b: { ply: 0, lastMistake: -99, seen } };
  const out: LabGame = { result: 'draw', plies: 0, mistakes: { w: 0, b: 0 }, live: { w: 0, b: 0 }, searchMs: [] };
  for (let ply = 0; ply < 160; ply++) {
    const g = game(fen);
    if (g.isCheckmate()) return { ...out, result: fen.split(' ')[1] === 'w' ? 'b' : 'w', plies: ply };
    if (g.isStalemate() || g.isInsufficientMaterial() || seen.filter((k) => k === key(fen)).length >= 3) return { ...out, plies: ply };
    const side = fen.split(' ')[1] as 'w' | 'b';
    const t0 = performance.now();
    const a = await bot.analyze(fen, 'depth 8', 8);
    out.searchMs.push(performance.now() - t0); // the bot's own search, without its thinking pause
    mem[side].ply = ply;
    const d = decide(fen, a.lines ?? [], side === 'w' ? white : black, rng(seedOf(id, ply)), mem[side]);
    if (!d) return { ...out, plies: ply };
    if (d.why === 'mistake') mem[side].lastMistake = ply;
    const before = await judge.analyze(fen, 'depth 11');
    const next = play(fen, d.uci.slice(0, 2), d.uci.slice(2, 4))!.fen;
    const after = await judge.analyze(next, 'depth 11');
    const cpBefore = cpOf(before);
    if (Math.abs(cpBefore) < 500 && before.mate === null) {
      out.live[side]++;
      if (cpBefore - -cpOf(after) >= 150 && winPercent(before) - (100 - winPercent(after)) >= 8) out.mistakes[side]++;
    }
    seen.push(key(next));
    fen = next;
  }
  return { ...out, plies: 160 };
}

export function openLab() {
  const bot = new Engine();
  const judge = new Engine();
  (window as unknown as { botLab: unknown }).botLab = {
    play: (white: Level, black: Level, id: string) => playGame(white, black, id, bot, judge),
  };
}
