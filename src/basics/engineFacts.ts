// The facts of a move that need the engine (facts.ts finds the others without it): a threat that was there and was
// let happen, a mate in two allowed; and the gate: a fact found by code is said only when the engine agrees that it
// explains what the move lost - otherwise a plain sentence ("this loses about a pawn; better was Nf3").

import type { Engine } from '../engine.ts';
import { winPercent } from '../engine.ts';
import { factsOf, type Fact } from './facts.ts';
import { game, play, withTurn } from './rules.ts';
import { VALUE, gainOn } from './see.ts';

export type EngineFact =
  | Fact
  | { kind: 'threatIgnored'; move: string } // the opponent's threat (SAN), played now
  | { kind: 'mateSoon'; moves: number } // the opponent mates in this many moves
  | { kind: 'losesMaterial'; pawns: number; better: string }; // the plain sentence: about this much, and the better move

const DEPTH = 'depth 10';
const sanOf = (fen: string, uci: string) => {
  try {
    return game(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' }).san;
  } catch {
    return uci;
  }
};

/** How much material a fact says is lost (pawns), to weigh it against the engine's drop. */
function claimed(f: Fact): number | null {
  switch (f.kind) {
    case 'badTrade': return VALUE[f.gave] - VALUE[f.got];
    case 'hangsMoved':
    case 'leftHanging': return VALUE[f.piece];
    case 'forkAllowed': return Math.min(...f.targets.map((t) => (t.piece === 'k' ? 9 : VALUE[t.piece])));
    case 'skewerAllowed': return VALUE[f.behind.piece];
    case 'pinAllowed': return VALUE[f.pinned.piece];
    default: return null;
  }
}

/** What a move cost, by the engine: its drop (centipawns and win%), the better move, the answer to it, and its facts. */
export type MoveCost = {
  drop: number; // centipawns the move lost (0 or more)
  winDrop: number; // win% the move lost
  best: string; // the engine's move in the position before (UCI)
  reply: string; // the engine's answer to the move played (UCI)
  decided: boolean; // the position was already won or lost by far: one move more or less is not the lesson
  facts: EngineFact[]; // the most important first; empty when the move was fine or the position decided
};

/** The cost of the move from-to in `fen` (the side to move plays it), with its facts checked by the engine. */
export async function moveCost(engine: Engine, fen: string, from: string, to: string): Promise<MoveCost | null> {
  const played = play(fen, from, to);
  if (!played) return null;
  const before = await engine.analyze(fen, DEPTH);
  const after = await engine.analyze(played.fen, DEPTH); // the opponent's view
  const winDrop = Math.max(0, winPercent(before) - (100 - winPercent(after)));
  const cpBefore = before.mate !== null ? (before.mate > 0 ? 1500 : -1500) : before.cp ?? 0;
  const cpAfter = after.mate !== null ? (after.mate > 0 ? -1500 : 1500) : -(after.cp ?? 0);
  const drop = Math.max(0, cpBefore - cpAfter);
  const decided = (before.cp !== null && Math.abs(before.cp) > 600) || (before.mate !== null && before.mate < 0);
  const cost = { drop, winDrop, best: before.bestMove, reply: after.bestMove, decided, facts: [] as EngineFact[] };
  if (decided || (drop < 100 && winDrop < 10)) return cost;

  const out = cost.facts;
  // a mate in two (or one) the move allows
  if (after.mate !== null && after.mate > 0 && after.mate <= 2) out.push(after.mate === 1 ? { kind: 'mateAllowed', move: sanOf(played.fen, after.bestMove) } : { kind: 'mateSoon', moves: after.mate });

  // the facts found by code, kept when the engine agrees: their loss explains the drop, or their move is its answer
  const answer = after.pv.slice(0, 4);
  let missed: Fact | null = null;
  for (const f of factsOf(fen, from, to)) {
    if (f.kind === 'mateAllowed' || f.kind === 'mateMissed') {
      out.push(f);
      continue;
    }
    if (f.kind === 'freeMissed') {
      // a missed chance: said only when the engine's move was that capture, and nothing else explains the drop
      if (before.bestMove.slice(2, 4) === f.square) missed = f;
      continue;
    }
    const loss = claimed(f);
    const square = 'square' in f ? f.square : f.kind === 'badTrade' ? f.on : null;
    const motif = 'move' in f ? answer.some((u) => sanOf(played.fen, u) === f.move) : square ? answer.some((u) => u.slice(2, 4) === square) : false;
    if (motif || (loss !== null && Math.abs(loss * 100 - drop) < 150)) out.push(f);
  }

  // a threat that was there before the move, and is what the opponent plays now
  if (!game(fen).inCheck() && !out.length) {
    const them = withTurn(fen, fen.split(' ')[1] === 'w' ? 'b' : 'w');
    const threat = await engine.analyze(them, DEPTH);
    // a real threat only: a mate soon, or a capture that wins something (not just the opponent's next good move)
    const real = (threat.mate !== null && threat.mate > 0 && threat.mate <= 3) || gainOn(played.fen, after.bestMove.slice(2, 4), them.split(' ')[1] as 'w' | 'b') >= 1;
    if (threat.bestMove && threat.bestMove === after.bestMove && real) out.push({ kind: 'threatIgnored', move: sanOf(played.fen, after.bestMove) });
  }
  if (!out.length && missed) out.push(missed);

  // nothing found for sure: the plain sentence, when the move lost at least a pawn. Not while still won by far: a mate
  // counts as 1500, so a king's step in a won ending (from "mate in 8" to +700) was "this move loses about 8 pawns".
  // From a mate the engine often scores such an ending +400 to +599 at this depth: the limit is lower there
  const won = before.mate !== null && before.mate > 0 ? 300 : 600;
  if (!out.length && drop >= 100 && cpAfter < won) out.push({ kind: 'losesMaterial', pawns: Math.max(1, Math.round(Math.min(drop, 900) / 100)), better: sanOf(fen, before.bestMove) });
  return cost;
}

/**
 * The facts of the move from-to in `fen` (the side to move plays it), checked with the engine; the most important
 * first. Empty when the move was fine (it lost under a pawn) or the position was already decided.
 */
export async function engineFactsOf(engine: Engine, fen: string, from: string, to: string): Promise<EngineFact[]> {
  return (await moveCost(engine, fen, from, to))?.facts ?? [];
}

/**
 * The moves as good as the best in `fen` (within `margin` win%), by a search of several lines: the answers of a
 * moment of a game ("find a better move"), best first. `not`: the move played, never one of them.
 */
export async function goodMoves(engine: Engine, fen: string, not: string, margin = 10): Promise<string[]> {
  const a = await engine.analyze(fen, DEPTH, 5);
  const lines = a.lines ?? [];
  if (!lines.length) return a.bestMove && a.bestMove !== not ? [a.bestMove] : [];
  const top = winPercent(lines[0]);
  const cpOf = (l: { cp: number | null; mate: number | null }) => (l.mate !== null ? (l.mate > 0 ? 1500 - l.mate : -1500) : l.cp ?? 0);
  const best = cpOf(lines[0]);
  return lines.filter((l) => l.uci && l.uci.slice(0, 4) !== not && top - winPercent(l) <= margin && best - cpOf(l) < 100).map((l) => l.uci.slice(0, 4));
}

/**
 * The opponent's threat if it were its turn now (in check: none - the check is the threat): its best move, and
 * what it would take or whether it mates.
 */
export async function threatOf(engine: Engine, fen: string): Promise<{ uci: string; san: string; takes: string | null; mates: boolean } | null> {
  if (game(fen).inCheck()) return null;
  const them = withTurn(fen, fen.split(' ')[1] === 'w' ? 'b' : 'w');
  const a = await engine.analyze(them, DEPTH);
  if (!a.bestMove) return null;
  const g = game(them);
  const target = g.get(a.bestMove.slice(2, 4) as never);
  const mates = a.mate !== null && a.mate > 0 && a.mate <= 2;
  // only a real threat: a mate, or a capture that wins something
  const now = await engine.analyze(withTurn(fen, fen.split(' ')[1] as 'w' | 'b'), DEPTH);
  const gain = (a.cp ?? 0) + (now.cp ?? 0); // what moving twice would win, in centipawns
  if (!mates && (!target || gain < 150)) return { uci: '', san: '', takes: null, mates: false };
  return { uci: a.bestMove, san: sanOf(them, a.bestMove), takes: target?.type ?? null, mates };
}
