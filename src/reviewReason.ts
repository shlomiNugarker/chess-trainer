// Why a mistake of a reviewed game was one, in a sentence: a piece that is lost, a mate allowed, a chance not taken.
// Built from what the review already has, the engine's line before the move and its line after it: nothing is searched
// again. A reason is given only where those lines show it (the piece really falls in them, and the evaluation agrees
// with what falls); for anything else there is none, and the review keeps its own words. A wrong reason is worse than
// none. No React: scripts/check-reasons.ts tests it. Loaded on demand (GameReview.tsx).

import { explain } from './basics/explain.ts';
import { factsOf, type Fact } from './basics/facts.ts';
import { PIECE_NAMES, game } from './basics/rules.ts';
import { VALUE, captureResult } from './basics/see.ts';
import type { Eval } from './gameAnalysis.ts';
import { msg, tr } from './i18n.ts';

type Score = Pick<Eval, 'cp' | 'mate' | 'pv'>;

/** What one side gave and got over a line, after what was traded for its like is left out (pieces, dearest first). */
type Count = { lost: string[]; won: string[]; vague?: boolean }; // vague: a knight or a bishop, the line does not say which

export type Reason =
  | { kind: 'stalemate' }
  | { kind: 'mateNow'; move: string } // the opponent mates with `move` (SAN)
  | { kind: 'mateIn'; moves: number }
  | { kind: 'mateMissed'; move: string }
  | { kind: 'mateInMissed'; moves: number }
  | { kind: 'fact'; fact: Fact } // found on the board (facts.ts), and the engine's line is about it
  | ({ kind: 'loses'; move: string } & Count) // after the opponent's `move` (SAN)
  | ({ kind: 'missedWin'; move: string } & Count) // with the engine's `move` (SAN)
  | { kind: 'takeBack'; square: string }; // the opponent had just taken there, and it was not taken back

const sum = (pieces: string[]) => pieces.reduce((s, p) => s + VALUE[p], 0);
const net = (c: Count) => sum(c.won) - sum(c.lost);
/** Pawns alone, more than one: they fall here and there along the line, and no one move takes them. */
const scattered = (c: Count) => Math.abs(net(c)) > 1 && [...c.lost, ...c.won].every((p) => p === 'p');

/**
 * What is left once pieces of the same value are crossed out on both sides (a knight for a bishop is a trade), from the
 * last one taken back: a loose knight is taken, then bishops are traded, and it is the knight that was lost.
 */
function cross(lost: string[], won: string[]): Count {
  const l = [...lost];
  const w = [...won];
  for (let i = l.length - 1; i >= 0; i--) {
    const k = w.findLastIndex((x) => VALUE[x] === VALUE[l[i]]);
    if (k < 0) continue;
    l.splice(i, 1);
    w.splice(k, 1);
  }
  const dearest = (a: string, b: string) => VALUE[b] - VALUE[a];
  // a bishop taken, and then a knight for a bishop: one of the two was lost, and naming one may name the wrong one
  const both = (ps: string[]) => ps.includes('n') && ps.includes('b');
  return { lost: l.sort(dearest), won: w.sort(dearest), vague: (both(lost) && won.some((p) => VALUE[p] === 3)) || (both(won) && lost.some((p) => VALUE[p] === 3)) };
}

/** The most the side to move can win at once by taking something; null when it is in check or can promote (no telling). */
function pending(fen: string): number | null {
  const g = game(fen);
  if (g.inCheck()) return null;
  const moves = g.moves({ verbose: true });
  if (moves.some((m) => m.promotion)) return null;
  return moves.reduce((best, m) => (m.captured ? Math.max(best, captureResult(fen, m.from, m.to)) : best), 0);
}

/** How many half-moves of a line a loss may take to come: one that is further away is not what the move is about. */
const SOON = 6;
const SOON_PAWN = 3; // a pawn that falls later than that is one thing of several

/**
 * What the side to move in `fen` gives and gets over `line` (UCI), counted at the last position of the line where
 * nothing is left to take (a loose pawn does not matter where a piece or more changed hands). Null when there is none,
 * when a pawn promotes on the way (the count says little then), or when the balance it ends with came later than `soon`.
 */
function countLine(fen: string, line: string[], soon: number): (Count & { sure: boolean }) | null {
  const g = game(fen);
  const me = g.turn();
  const lost: string[] = [];
  const won: string[] = [];
  const stops: { at: number; count: Count }[] = [{ at: -1, count: { lost: [], won: [] } }];
  for (const [i, uci] of line.entries()) {
    let m;
    try {
      m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    if (m.promotion) return null;
    if (m.captured) (m.color === me ? won : lost).push(m.captured);
    const count = cross(lost, won);
    const loose = Math.abs(net(count)) >= 3 ? 1 : 0;
    const next = line[i + 1] && g.get(line[i + 1].slice(2, 4) as never);
    if (next && VALUE[next.type] > loose) continue; // the line itself takes next
    const more = pending(g.fen());
    if (more !== null && more <= loose) stops.push({ at: i, count });
  }
  const last = stops.at(-1)!;
  if (last.at < 0) return null;
  const size = Math.abs(net(last.count));
  const came = stops.find((s) => Math.abs(net(s.count) - net(last.count)) <= (size >= 3 ? 1 : 0))!;
  if (came.at >= soon || (size === 1 && came.at >= soon - SOON + SOON_PAWN)) return null;
  // a pawn or two: only where nothing more falls to the end of the line, or there is no telling how many
  return { ...last.count, sure: size >= 3 || net(last.count) === sum(won) - sum(lost) };
}

/** Centipawns, a mate as a big number, for the side whose score it is. */
const cpOf = (s: Score) => (s.mate !== null ? (s.mate > 0 ? 1500 : -1500) : (s.cp ?? 0));

/** The material on the board for the side to move, in pawns. */
function balance(fen: string): number {
  const me = fen.split(' ')[1];
  let b = 0;
  for (const row of game(fen).board()) for (const p of row) if (p && p.type !== 'k') b += (p.color === me ? 1 : -1) * VALUE[p.type];
  return b;
}

/** A move in the words of the board ("Nxe5"), '' when it is not one. */
function sanOf(fen: string, uci: string | undefined): string {
  if (!uci) return '';
  try {
    return game(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return '';
  }
}

/** What a move takes, in pawns (0: nothing). */
const captureOf = (fen: string, uci: string) => VALUE[game(fen).get(uci.slice(2, 4) as never)?.type ?? ''] ?? 0;

/** What falls for the side to move in `fen` along a line, as it comes: for a line that has no count of its own. */
function rawNet(fen: string, line: string[]): number {
  const g = game(fen);
  const me = g.turn();
  let sum = 0;
  for (const uci of line) {
    try {
      const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (m.captured) sum += (m.color === me ? 1 : -1) * VALUE[m.captured];
    } catch {
      break;
    }
  }
  return sum;
}

/**
 * Whether `piece` falls in a line by what its first move does, or only further on, and naming that move would puzzle.
 * Not by it: after a trade for its like on the first square; where a piece is taken first and the one named falls
 * elsewhere; after a quiet first move that does not attack it.
 */
function byFirst(fen: string, line: string[], piece: string): boolean {
  const g = game(fen);
  const me = g.turn();
  const to = line[0].slice(2, 4);
  let on = true; // still on the square of the first move
  let trade = 0;
  let back = false;
  let first = 0; // what the first move took
  let attacked = false;
  let there = false; // the piece falls on that square
  for (const [i, uci] of line.entries()) {
    let m;
    try {
      m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    if (i === 0) {
      first = m.captured ? VALUE[m.captured] : 0;
      attacked = g.isCheck() || g.board().flat().some((p) => p && p.color !== me && p.type === piece && g.attackers(p.square, me).includes(to as never));
    }
    on = on && m.to === to && !!m.captured;
    if (on) trade += (m.color === me ? 1 : -1) * VALUE[m.captured!];
    if (on && i === 1) back = true;
    if (on && m.color === me && m.captured === piece) there = true;
  }
  if (first && back && trade <= 0 && trade >= -1) return false;
  if (first >= 3) return there;
  return first > 0 || attacked;
}

/** After the capture `reply` in `fen`, a plain count of the exchange says to take back there, and the line's `next` does not. */
function canTakeBack(fen: string, reply: string, next: string | undefined): boolean {
  const to = reply.slice(2, 4);
  if (next?.slice(2, 4) === to) return false;
  const g = game(fen);
  if (!g.move({ from: reply.slice(0, 2), to, promotion: reply[4] }).captured) return false;
  return g.moves({ verbose: true }).some((m) => m.to === to && captureResult(g.fen(), m.from, to) > 0);
}

/**
 * The reason a move lost what it lost, or null. `fen`: the position before it; `uci`: the move; `before` and `after`:
 * the engine's scores and lines of the two positions, each for its side to move; `prior`: the opponent's move before it.
 */
export function reasonOf(fen: string, uci: string, before: Score, after: Score, prior?: { to: string; captured?: string }): Reason | null {
  const g = game(fen);
  let played;
  try {
    played = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  if (g.isStalemate()) return { kind: 'stalemate' };
  if (g.isGameOver()) return null;

  // mates: the engine has played them out
  const reply = after.pv[0];
  const replySan = sanOf(g.fen(), reply);
  if (after.mate !== null && after.mate > 0) {
    if (before.mate !== null && before.mate < 0) return null; // it was there before the move
    if (after.mate > 1) return { kind: 'mateIn', moves: after.mate };
    return replySan.endsWith('#') ? { kind: 'mateNow', move: replySan } : null;
  }
  if (before.mate !== null) {
    if (before.mate <= 0) return null;
    if (before.mate > 1) return { kind: 'mateInMissed', moves: before.mate };
    const mate = sanOf(fen, before.pv[0]);
    return mate.endsWith('#') ? { kind: 'mateMissed', move: mate } : null;
  }

  // material: what falls in the line after the move, against what falls in the best line
  if (played.promotion || !replySan) return null;
  const mine = countLine(fen, [uci, ...after.pv], SOON + 1);
  const best = countLine(fen, before.pv, SOON);
  if (!mine && !best) return null;
  const drop = (cpOf(before) + cpOf(after)) / 100;
  const was = balance(fen);
  // a line with no count (what it ends with settles late): its captures as they come, and it is never the one that is told
  const got = mine ? net(mine) : rawNet(fen, [uci, ...after.pv]);
  const could = best ? net(best) : Math.min(0, rawNet(fen, before.pv));
  const takes = before.pv[0] ? captureOf(fen, before.pv[0]) : 0;
  /** The evaluation fell by about what the sentence says was lost: not much less, and not for something far bigger. */
  const explains = (size: number, end = got) => size >= 1 && drop >= 0.6 * size && size >= 0.35 * Math.min(drop, 9) && could - end >= 0.5 * size;

  // not won: the best line wins something that the line after the move does not
  const notWon = (): Reason | null => {
    if (!best || could < 1 || !best.sure || scattered(best) || !explains(could) || cpOf(before) / 100 < was + could - 1.5) return null;
    // the same piece was taken, with another piece: "you could have taken" would be wrong
    if (played.captured && before.pv[0].slice(2, 4) === played.to) return null;
    // (a pawn taken, and a queen left: that too)
    if ((got >= 1 || !mine) && !(takes >= 3 && could - got >= 3)) return null;
    if (!byFirst(fen, before.pv, best.won[0])) return null;
    const move = sanOf(fen, before.pv[0]);
    if (!prior?.captured) return { kind: 'missedWin', move, ...best };
    // the opponent had just taken something: taking back wins nothing, it makes things even
    const all = cross([prior.captured, ...best.lost], best.won);
    // (a pawn or two more than what was lost before is not the point: a piece won back is)
    if (net(all) >= 3 || (prior.captured === 'p' && net(all) >= 1)) return { kind: 'missedWin', move, ...all };
    return before.pv[0].slice(2, 4) === prior.to ? { kind: 'takeBack', square: prior.to } : null;
  };
  const isLeft = (f: Fact, piece: string) =>
    (f.kind === 'hangsMoved' || f.kind === 'leftHanging') && f.square === reply.slice(2, 4) && f.piece === piece &&
    // "nothing protects it": not where a king or a pinned piece stands by it and cannot take back (it seems to)
    (f.guarded || !g.attackers(f.square as never, played.color).length);
  // a queen or another piece the reply simply takes, in a line that never comes to rest: by the plain count on its square
  const leftToTake = (): Reason | null => {
    const gives = captureOf(g.fen(), reply);
    if (played.captured || gives < 3) return null;
    const [from, to] = [reply.slice(0, 2), reply.slice(2, 4)];
    const size = captureResult(g.fen(), from, to);
    const back = after.pv[1];
    const end = game(g.fen());
    const taken = end.move({ from, to, promotion: reply[4] }).captured!;
    if (size < 3 || (back && back.slice(2, 4) !== to && captureOf(end.fen(), back) >= 3)) return null; // won back elsewhere at once
    if (drop < 0.6 * size || size < 0.35 * Math.min(drop, 9) || -cpOf(after) / 100 > was - size + 1.5) return null;
    if (rawNet(g.fen(), after.pv) >= size + 3) return null; // a dearer piece falls too: naming this one would hide it
    const about = factsOf(fen, uci.slice(0, 2), uci.slice(2, 4)).find((f) => isLeft(f, taken));
    if (about) return { kind: 'fact', fact: about };
    const taker = game(g.fen()).get(from as never)!.type;
    if (size === gives) return canTakeBack(g.fen(), reply, back) ? null : { kind: 'loses', move: replySan, lost: [taken], won: [] };
    return size === gives - VALUE[taker] && back?.slice(2, 4) === to ? { kind: 'loses', move: replySan, lost: [taken], won: [taker] } : null;
  };
  // a piece there to take, worth as much as what falls after the move, or more: that is the thing to say
  if (takes >= 3 && could >= 3 && could >= -got) {
    const first = notWon();
    if (first?.kind === 'missedWin') return first;
  }

  if (!mine) return notWon() ?? leftToTake();

  // a capture, taken back at once, that gave a dearer piece (a bishop for a pawn): said also where a pawn or two comes
  // back further on, or where the capture is a check
  const size = played.captured ? VALUE[played.piece] - VALUE[played.captured] : 0;
  if (size >= 2 && reply.slice(2, 4) === played.to && prior?.to !== played.to && got <= -1 && could > -size && explains(size, -size) &&
    -cpOf(after) / 100 <= was - size + 1.5 && !canTakeBack(g.fen(), reply, after.pv[1]) && after.pv[1]?.slice(2, 4) !== played.to)
    return { kind: 'fact', fact: { kind: 'badTrade', gave: played.piece, got: played.captured!, on: played.to } };

  // lost: in the best line nothing is (or a pawn, where a piece falls here)
  if (got <= (best ? -1 : -3) && mine.sure && !scattered(mine) && could > (got <= -2 ? -2 : -1) && explains(-got) && -cpOf(after) / 100 <= was + got + 1.5) {
    const about = factsOf(fen, uci.slice(0, 2), uci.slice(2, 4)).find((f) => {
      if (f.kind === 'hangsMoved' || f.kind === 'leftHanging') return isLeft(f, mine.lost[0]);
      if (f.kind === 'badTrade') return f.on === reply.slice(2, 4) && mine.lost[0] === f.gave;
      if (f.kind === 'forkAllowed') return f.move === replySan && f.targets.some((t) => t.piece === mine.lost[0]);
      return false;
    });
    if (about) return { kind: 'fact', fact: about };
    if (!byFirst(g.fen(), after.pv, mine.lost[0])) return null;
    if (!best && !captureOf(g.fen(), reply)) return null; // nothing to compare with: only what is taken at once
    // it can be taken back, for all the board shows, and the line does not: true, and it reads as a mistake of ours
    return canTakeBack(g.fen(), reply, after.pv[1]) ? null : { kind: 'loses', move: replySan, ...mine };
  }

  return notWon() ?? leftToTake();
}

const name = (piece: string) => tr(PIECE_NAMES[piece]);

/** For a text that names two pieces: q for a word like "queen" in the languages that have genders (a rook too), or p. */
const pair = (a: string, b: string) => [a, b].map((x) => ('qr'.includes(x) ? 'q' : 'p')).join('');
/** A pawn or two beside dearer pieces is left out of the words: "a queen for a bishop", not "about 7 pawns". */
function inWords(c: Count): Count {
  if (!c.vague && c.lost.length <= 1 && c.won.length <= 1) return c;
  const big = (ps: string[]) => ps.filter((p) => p !== 'p');
  const said = { lost: big(c.lost), won: big(c.won), vague: c.vague };
  const small = c.lost.length + c.won.length - said.lost.length - said.won.length;
  // a rook or a queen is the thing to say, also beside two pawns
  const same = Math.sign(net(said)) === Math.sign(net(c)) && Math.abs(net(said) - net(c)) <= (Math.abs(net(said)) >= 5 ? 2 : 1);
  return small && same && (said.lost.length || said.won.length) ? said : c;
}

/** The sentence of a reason; null when what was lost or won has no short name. */
export function reasonText(r: Reason): string | null {
  switch (r.kind) {
    case 'stalemate':
      return tr('Stalemate: the opponent has no move left, and the game is a draw.');
    case 'mateNow':
      return tr(msg`Now ${r.move} is checkmate.`);
    case 'mateIn':
      return tr(msg`Now the opponent has a forced mate in ${r.moves} moves.`);
    case 'mateMissed':
      return tr(msg`You had checkmate: ${r.move}.`);
    case 'mateInMissed':
      return tr(msg`You had a forced mate in ${r.moves} moves.`);
    case 'fact':
      return explain(r.fact);
    case 'takeBack':
      return tr(msg`You could have taken back on ${r.square}.`);
    case 'loses': {
      const size = -net(r);
      const c = inWords(r);
      if (c.vague && VALUE[c.lost[0]] === 3 && c.lost.length === 1 && !c.won.length) return tr(msg`After ${r.move} you lose a piece.`);
      if (c.lost.length === 1 && !c.won.length) return tr(msg`After ${r.move} you lose a ${name(c.lost[0])}.`, c.lost[0]);
      if (c.lost.length === 1 && c.won.length === 1) return tr(msg`After ${r.move} you lose a ${name(c.lost[0])} for a ${name(c.won[0])}.`, pair(c.lost[0], c.won[0]));
      return size >= 2 ? tr(msg`After ${r.move} you lose material, worth about ${size} pawns.`) : null;
    }
    case 'missedWin': {
      const size = net(r);
      const c = inWords(r);
      if (c.vague && VALUE[c.won[0]] === 3 && c.won.length === 1 && !c.lost.length) return tr(msg`${r.move} would have won a piece.`);
      if (c.won.length === 1 && !c.lost.length) return tr(msg`${r.move} would have won a ${name(c.won[0])}.`, c.won[0]);
      if (c.won.length === 1 && c.lost.length === 1) return tr(msg`${r.move} would have won a ${name(c.won[0])} for a ${name(c.lost[0])}.`, pair(c.won[0], c.lost[0]));
      return size >= 2 ? tr(msg`${r.move} would have won material, worth about ${size} pawns.`) : null;
    }
  }
}

/** The sentence on a move of the game, or null where the engine's lines do not show a reason. */
export function reasonFor(...move: Parameters<typeof reasonOf>): string | null {
  const r = reasonOf(...move);
  return r && reasonText(r);
}
