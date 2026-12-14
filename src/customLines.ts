// Branches the user added from their own games ("My review" → where opponents leave your lines).
// Each is a full line in SAN from the start position: the repertoire moves, the opponent's deviation, and
// Stockfish's answer for a few moves. They are merged into the repertoire everywhere (Learn, training book,
// stats) through withCustom / useRepertoire, and synced between devices like any other saved key.

import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { REPERTOIRES, buildBook, moveLabel, posKey, repName, type Repertoire } from './repertoire';
import { msg, tr } from './i18n';
import { entriesOk, isObject, readJson } from './storage';

const KEY = 'chess-trainer:custom-lines';
export const CUSTOM_CHANGED = 'chess-trainer:custom-lines-changed';

/**
 * moves: SAN from the start; dev: label of the opponent's deviating move ("2.Bc4"); at: when it was added.
 * A removed branch stays as a marker (`removed`: when), so syncing with a device that still has it does not
 * bring it back; adding it again later wins over the marker.
 */
export type CustomLine = { moves: string; dev: string; at: number; removed?: number; from?: 'pgn' | 'play' }; // from: pasted, or added in Play (none: from the games)
type Store = Record<string, CustomLine[]>; // repertoire id -> branches

// a stored line is played from the start once, to know it is legal (kept: read() is called often)
const legal = new Map<string, boolean>();
function playable(moves: string): boolean {
  let ok = legal.get(moves);
  if (ok === undefined) {
    const g = new Chess();
    try {
      ok = moves.trim().length > 0 && moves.trim().split(/\s+/).every((m) => !!g.move(m));
    } catch {
      ok = false;
    }
    legal.set(moves, ok);
  }
  return ok;
}
const lineOk = (c: unknown): c is CustomLine => isObject(c) && typeof c.moves === 'string' && typeof c.dev === 'string' && (c.removed !== undefined || playable(c.moves));

/** What is stored, less what this app could not have written: a branch without moves as text took the whole app down
 *  at its start, and one with a move that is not legal broke Learn ("Invalid move"). A sync or a restore can bring one. */
function read(): Store {
  const s = entriesOk<unknown[]>(readJson<Record<string, unknown>>(KEY, {}), (v) => Array.isArray(v));
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.filter(lineOk)]));
}

function write(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    window.dispatchEvent(new Event(CUSTOM_CHANGED));
  } catch {
    /* storage unavailable — ignore */
  }
}

export const loadCustom = (repId: string): CustomLine[] => (read()[repId] ?? []).filter((c) => !c.removed);

/** Adds a branch (once per move list; a removed one comes back). */
export function addCustomLine(repId: string, moves: string[], dev: string, from?: 'pgn' | 'play') {
  const s = read();
  const list = (s[repId] ??= []);
  const m = moves.join(' ');
  const old = list.find((c) => c.moves === m);
  if (!old) list.push({ moves: m, dev, at: Date.now(), ...(from && { from }) });
  else if (old.removed) Object.assign(old, { dev, at: Date.now(), removed: undefined, from });
  write(s);
}

export function removeCustomLine(repId: string, moves: string) {
  const s = read();
  for (const c of s[repId] ?? []) if (c.moves === moves) c.removed = Date.now();
  write(s);
}

/** Stable id of a branch (so "mastered" marks stick to it). */
export const customName = (moves: string) => `custom:${moves}`;

/**
 * Branches named alike ("★ Vs 3...Bf5" after 2...Nf6 and after 2...e6: the same move, in other positions): each one's
 * name gets the moves before it, back to one where they differ ("2...Nf6 3.e3 Bf5"). The others keep the move alone.
 */
function labels(extra: CustomLine[]): Map<CustomLine, string> {
  const out = new Map<CustomLine, string>();
  for (const c of extra) {
    const alike = extra.filter((o) => o.dev === c.dev);
    if (alike.length < 2) continue;
    const moves = c.moves.split(' ');
    const at = moves.findIndex((san, i) => moveLabel(i, san) === c.dev);
    if (at < 0) continue;
    const others = alike.filter((o) => o !== c).map((o) => o.moves.split(' '));
    const same = (from: number) => others.some((o) => o.slice(from, at + 1).join(' ') === moves.slice(from, at + 1).join(' '));
    let from = at;
    while (from > 0 && same(from)) from--;
    out.set(c, moves.slice(from, at + 1).map((san, k) => (k === 0 || (from + k) % 2 === 0 ? moveLabel(from + k, san) : san)).join(' '));
  }
  return out;
}

/** The repertoire with the user's branches appended to its lines. */
export function withCustom(rep: Repertoire): Repertoire {
  const extra = loadCustom(rep.id);
  if (!extra.length) return rep;
  const named = labels(extra);
  return {
    ...rep,
    lines: [
      ...rep.lines,
      ...extra.map((c) => ({ id: customName(c.moves), name: customName(c.moves), moves: c.moves, custom: c.dev, customFrom: c.from, customLabel: named.get(c) })),
    ],
  };
}

/** The repertoire with the user's branches, refreshed whenever a branch is added or removed. */
export function useRepertoire(id: string): Repertoire {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(CUSTOM_CHANGED, bump);
    return () => window.removeEventListener(CUSTOM_CHANGED, bump);
  }, []);
  return useMemo(
    () => withCustom(REPERTOIRES.find((r) => r.id === id) ?? REPERTOIRES[0]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, version],
  );
}

const START = new Chess().fen();
const MAX_PLIES = 40;

export type ImportResult = { ok: boolean; text: string };

/**
 * Another repertoire this line fits: every move of the side it is for agrees with it, up to where the line leaves it
 * (a new move of the opponent's, or a position it does not answer), and at least that side's first move is in it. The
 * one that follows the line the furthest.
 */
function fittingRepertoire(moves: { before: string; san: string; color: 'w' | 'b' }[], repId: string): Repertoire | undefined {
  let best: Repertoire | undefined;
  let bestN = 0;
  for (const r of REPERTOIRES) {
    if (r.id === repId) continue;
    const book = buildBook(withCustom(r));
    let n = 0;
    for (const m of moves) {
      const known = book.get(posKey(m.before));
      if (known?.includes(m.san)) { n++; continue; }
      if (known?.length && m.color === r.userColor) n = -1; // a move of that side the repertoire does not play
      break;
    }
    if (n > (r.userColor === 'w' ? 0 : 1) && n > bestN) [best, bestN] = [r, n];
  }
  return best;
}

/** The first move of plain move text ("1.d4 d5 2.Ke4") that cannot be played, with its number ("2.Ke4"); null when
 *  the text is not moves at all (or every move is legal: the problem is elsewhere). */
function firstIllegal(pgn: string): string | null {
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^()]*\)/g, ' ');
  if (/^\s*\d+\.\.\./.test(body)) return null; // starts with a Black move: not a line from the start
  const tokens = body.split(/\s+/).map((t) => t.replace(/^\d+\.+/, '')).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(t));
  if (!tokens.length || !tokens.every((t) => /^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?|O-O(-O)?)[+#!?]*$/.test(t))) return null;
  const c = new Chess();
  for (const t of tokens) {
    const ply = c.history().length;
    try {
      c.move(t.replace(/[!?]+$/, ''));
    } catch {
      return ply % 2 === 0 ? `${ply / 2 + 1}.${t}` : `${(ply + 1) / 2}...${t}`;
    }
  }
  return null;
}

const FIGURINES: Record<string, string> = { '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N', '♙': '', '♟': '' };

/**
 * Text copied from a web page, a document or this app reads as typed: hard spaces and other spaces become spaces,
 * direction marks (around moves in a Hebrew text) go, dashes become "-" ("O–O"), and piece figures letters ("♗f4").
 */
function cleanPgn(text: string): string {
  return text
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2654-\u265f]\ufe0f?/g, (f) => FIGURINES[f[0]]);
}

/**
 * Imports lines from PGN text (one or more games, or just moves like "1.e4 c6 2.d4"). Only the main line is used
 * (variations and comments are ignored). A line is added as a branch unless it contradicts the repertoire (a
 * different move of yours in a position the repertoire already answers) or adds nothing new.
 */
export function importPgn(repId: string, text: string): ImportResult[] {
  const games: string[] = [];
  // games start with their tag section, or, as bare moves, with move 1 on a new line ("1.d4 d5 2.Bf4" under another
  // line of moves: they were read as one game, its moves going on from the first one's last). Not "1..." (black's move
  // after a comment) and not 10., 11.
  // a comment's own line breaks first become spaces: a program wraps long comments, and "1.d4" at the start of such a
  // row is not a new game
  const flat = cleanPgn(text).replace(/\{[^}]*\}/g, (c) => c.replace(/\s+/g, ' '));
  for (const part of flat.split(/\n\s*\n(?=\s*\[)|\n(?=[ \t]*1\.(?![\d.]))/)) {
    const last = games.length - 1;
    // a tag section, and a comment before the first move, stay with the moves under them
    if (last >= 0 && /^\s*((\[[^\]]*\]|\{[^}]*\})\s*)*$/.test(games[last])) games[last] += '\n' + part;
    else games.push(part);
  }
  for (let i = games.length - 1; i >= 0; i--) if (!(games[i] = games[i].trim())) games.splice(i, 1);
  const results: ImportResult[] = [];
  for (const [n, pgn] of games.entries()) {
    const which = games.length > 1 ? tr(msg`Game ${n + 1}: `) : '';
    const c = new Chess();
    try {
      c.loadPgn(pgn);
    } catch {
      const bad = firstIllegal(pgn);
      results.push({ ok: false, text: which + (bad ? tr(msg`${bad} is not a legal move there.`) : tr('Could not read the moves.')) });
      continue;
    }
    const moves = c.history({ verbose: true });
    if (!moves.length) {
      results.push({ ok: false, text: which + tr('No moves.') });
      continue;
    }
    if (moves[0].before !== START) {
      results.push({ ok: false, text: which + tr('Only lines from the normal starting position.') });
      continue;
    }
    const rep = withCustom(REPERTOIRES.find((r) => r.id === repId)!);
    const book = buildBook(rep);
    const sans = moves.slice(0, MAX_PLIES).map((m) => m.san);
    let firstNew = -1;
    let conflict = '';
    let conflictAt = -1;
    for (const [i, m] of moves.slice(0, MAX_PLIES).entries()) {
      const known = book.get(posKey(m.before));
      if (known?.includes(m.san)) continue;
      if (known?.length && m.color === rep.userColor) {
        conflict = tr(msg`The line plays ${moveLabel(i, m.san)}, but your repertoire plays ${moveLabel(i, known[0])} here. Only one move of yours per position.`);
        // at the very first moves of yours: most likely a line of another opening. The one it fits is named (none of
        // the app's openings may start this way: then it is said)
        if (i < 4) {
          const other = fittingRepertoire(moves.slice(0, MAX_PLIES), repId);
          if (other) conflict += ' ' + tr(msg`It fits ${repName(other)}: open that opening, and import it there.`);
          else if (i < 2) conflict += ' ' + tr('None of the openings here starts this way.');
        }
        conflictAt = i;
        break;
      }
      if (firstNew < 0) firstNew = i;
    }
    // what comes before the move that leaves the repertoire is still imported, when it adds something
    if (conflict) sans.length = conflictAt;
    if (conflict && firstNew < 0) {
      results.push({ ok: false, text: which + conflict });
      continue;
    }
    if (firstNew < 0) {
      results.push({ ok: false, text: which + tr('This line is already in the repertoire.') });
      continue;
    }
    // a branch is something to answer: it ends on a move of yours. Moves of the opponent after your last one are left
    // out, and a line whose only new move is the opponent's (no answer to learn) says what is missing
    let last = sans.length - 1;
    while (last >= 0 && moves[last].color !== rep.userColor) last--;
    if (last < firstNew) {
      const end = moveLabel(sans.length - 1, sans[sans.length - 1]);
      results.push({ ok: false, text: which + (conflict || tr(msg`The line ends with the opponent's move ${end}: add your answer to it, and import it again.`)) });
      continue;
    }
    sans.length = last + 1;
    const dev = moveLabel(firstNew, sans[firstNew]);
    addCustomLine(repId, sans, dev, 'pgn');
    const added = tr(msg`Added: ★ Vs ${dev} (${Math.ceil(sans.length / 2)} moves)`);
    results.push({ ok: true, text: which + (conflict ? `${added}. ${tr(msg`It stops before ${moveLabel(conflictAt, moves[conflictAt].san)}, where the line leaves your repertoire.`)}` : added) });
  }
  if (!games.length) results.push({ ok: false, text: tr('Paste a PGN or moves.') });
  return results;
}
