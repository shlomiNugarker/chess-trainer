// Judging a move against an exercise's rule, with the facts behind it: the rules of rules.ts, and "safe" (the move leaves
// nothing to be taken and allows no mate, facts.ts), with the opponent's answer that shows why a move was not.

import { tr } from '../i18n.ts';
import type { Rule } from './lessons.ts';
import { meetsRule, play, ruleWhy } from './rules.ts';
import { factsOf, type Fact } from './facts.ts';
import { explain } from './explain.ts';
import { game } from './rules.ts';
import { cheapestTaker, gainOn } from './see.ts';

const DANGER = new Set<Fact['kind']>(['mateAllowed', 'hangsMoved', 'leftHanging', 'badTrade']);

/**
 * What this move gives away: a mate allowed, a piece left to be taken, a trade that loses (null: nothing). Stricter
 * than the facts said after a mistake: a piece that could already be taken before the move, and was not saved, counts
 * (the exercise asked to save it), and so does a move that gives check.
 */
export function danger(fen: string, from: string, to: string): Fact | null {
  const said = factsOf(fen, from, to).find((f) => DANGER.has(f.kind));
  if (said) return said;
  const played = play(fen, from, to);
  if (!played || game(played.fen).isCheckmate()) return null;
  const me = fen.split(' ')[1] as 'w' | 'b';
  const them = me === 'w' ? 'b' : 'w';
  for (const p of game(played.fen).board().flat()) {
    if (!p || p.color !== me || p.type === 'k' || (p.type === 'p' && p.square !== to)) continue;
    if (gainOn(played.fen, p.square, them) <= 0) continue;
    const by = cheapestTaker(played.fen, p.square, them);
    if (!by) continue;
    return p.square === to
      ? { kind: 'hangsMoved', piece: p.type, square: p.square, by, guarded: false }
      : { kind: 'leftHanging', piece: p.type, square: p.square, by };
  }
  return null;
}

/** Does the move meet the rule? */
export function meets(fen: string, from: string, to: string, rule: Rule): boolean {
  if (rule === 'safe') return !!play(fen, from, to) && !danger(fen, from, to);
  return meetsRule(fen, from, to, rule);
}

/** Why it does not, said in the current language. */
export function whyNot(fen: string, from: string, to: string, rule: Rule): string {
  if (rule === 'safe') {
    const f = danger(fen, from, to);
    return f ? explain(f) : tr('Not this one. Try again.');
  }
  return tr(ruleWhy(fen, from, to, rule));
}

/**
 * The opponent's answer that shows a fact on the board, after the move was played (`after`): the mate, the capture of
 * the piece left, the recapture that ends the bad trade. Null when the fact has no one move to show.
 */
export function replyFor(after: string, f: Fact | null): [string, string] | null {
  if (!f) return null;
  const g = game(after);
  const moves = g.moves({ verbose: true });
  let m;
  if ('move' in f) m = moves.find((x) => x.san === f.move);
  else if (f.kind === 'hangsMoved' || f.kind === 'leftHanging') m = moves.find((x) => x.from === f.by.square && x.to === f.square);
  else if (f.kind === 'badTrade') m = moves.filter((x) => x.to === f.on).sort((a, b) => 'pnbrqk'.indexOf(a.piece) - 'pnbrqk'.indexOf(b.piece))[0];
  return m ? [m.from, m.to] : null;
}
