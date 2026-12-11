// Every repertoire line is legal, its notes point at its own moves and their pins and attacks are there on the board, every translation of the lines is complete, and
// every opening exported as PGN (src/pgnExport.ts) reads back with all of its lines:
// node --experimental-strip-types scripts/check-lines.ts
import { readdirSync } from 'node:fs';
import { Chess, type Square } from 'chess.js';
import { REPERTOIRES, buildBook, moveLabel } from '../src/repertoire.ts';
import type { RepertoireText } from '../src/i18n.ts';
import { repertoirePgn } from '../src/pgnExport.ts';

let ok = true;
const fail = (text: string) => {
  console.error(text);
  ok = false;
};
/**
 * What a note says of the move just played, checked on the board: "Pins the knight" (nothing of the same color stands
 * between it and its king, queen or rook but the piece itself), "Hits c4", "Attacks the d5 knight" (the piece moved
 * really reaches it: one stood in the way). Null: true, or nothing of this kind is said. The Hebrew says the same.
 */
const NAMES: Record<string, string> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q' };
function untrue(text: string, c: Chess, to: string): string | null {
  const square = (f: number, k: number) => (String.fromCharCode(97 + f) + k) as Square;
  const [f0, k0] = [to.charCodeAt(0) - 97, Number(to[1])];
  const pin = text.match(/^Pins the (?:([a-h][1-8]) )?(\w+)/);
  if (pin) {
    const found = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([df, dk]) => {
      const met = [];
      for (let [f, k] = [f0 + df, k0 + dk]; f >= 0 && f < 8 && k >= 1 && k <= 8; f += df, k += dk) {
        const piece = c.get(square(f, k));
        if (piece) met.push({ ...piece, at: square(f, k) });
      }
      const [front, behind] = met;
      return front?.color === c.turn() && front.type === NAMES[pin[2]] && (!pin[1] || front.at === pin[1]) && behind?.color === c.turn() && 'krq'.includes(behind.type);
    });
    if (!found) return pin[0];
  }
  const hit = text.match(/^(?:Develops and )?(?:hits|attacks)(?: the)? ([a-h][1-8])(?: and ([a-h][1-8]))?/i);
  for (const s of hit?.slice(1) ?? []) if (s && !c.attackers(s as Square, c.turn() === 'w' ? 'b' : 'w').includes(to as Square)) return `${hit![0]} (${s})`;
  return null;
}

for (const r of REPERTOIRES) {
  const ids = r.lines.map((l) => l.id);
  for (const id of ids) if (ids.filter((x) => x === id).length > 1) fail(`TWO LINES with the id ${r.id}/${id}`);
  for (const l of r.lines) {
    const c = new Chess();
    const labels = new Set<string>();
    for (const [ply, san] of l.moves.split(/\s+/).entries()) {
      try {
        const m = c.move(san);
        const label = moveLabel(ply, m.san);
        labels.add(label);
        const said = untrue(l.notes?.[label] ?? '', c, m.to);
        if (said) fail(`NOT TRUE on the board: ${r.id}/${l.id} ${label}: "${said}" at ${c.fen()}`);
      } catch {
        fail(`ILLEGAL in ${r.id}/${l.id}: ${san} at ${c.fen()}`);
        break;
      }
    }
    if (!l.name || !l.idea) fail(`NO NAME OR IDEA in ${r.id}/${l.id}`);
    // every note must point at a move that is really in the line ("2.Bf4", "4...Qb6")
    for (const [key, text] of Object.entries(l.notes ?? {})) if (!labels.has(key) || !text) fail(`NOTE KEY not in ${r.id}/${l.id}: ${key}`);
    console.log(r.id, l.id, '->', c.fen());
  }
  // user-side conflicts: positions where repertoire gives the user >1 move
  const b = buildBook(r);
  for (const [k, v] of b) if (k.split(' ')[1] === r.userColor && v.length > 1) console.log('  multiple user moves at', k, v);
}

// the translations: the same repertoires, lines and notes, all of them and no others
for (const f of readdirSync('src/lang').filter((x) => x.startsWith('repertoire.'))) {
  const texts = (await import(`../src/lang/${f}`)).default as Record<string, RepertoireText>;
  for (const id of Object.keys(texts)) if (!REPERTOIRES.some((r) => r.id === id)) fail(`${f}: no such repertoire: ${id}`);
  for (const r of REPERTOIRES) {
    const t = texts[r.id];
    if (!t?.name) {
      fail(`${f}: ${r.id} is not translated`);
      continue;
    }
    for (const id of Object.keys(t.lines)) if (!r.lines.some((l) => l.id === id)) fail(`${f}: no such line: ${r.id}/${id}`);
    for (const l of r.lines) {
      const x = t.lines[l.id];
      if (!x?.name || !x.idea) {
        fail(`${f}: ${r.id}/${l.id} is not translated`);
        continue;
      }
      for (const key of Object.keys(l.notes ?? {})) if (!x.notes[key]) fail(`${f}: no note ${r.id}/${l.id} ${key}`);
      for (const key of Object.keys(x.notes)) if (!l.notes?.[key]) fail(`${f}: a note that is not in the line: ${r.id}/${l.id} ${key}`);
    }
  }
}
// the PGN export: read back (tags, comments, variations in brackets), every line of the opening is a path of the tree
/** The lines of a PGN game with variations: every path from the start to a leaf, each move checked as legal. */
function pgnLines(pgn: string): string[][] {
  const body = pgn.replace(/^\[.*\]$/gm, '').replace(/\{[^}]*\}/g, ' ');
  const tokens = body.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter((t) => t && t !== '*' && !/^\d+\.+$/.test(t));
  const paths: string[][] = [];
  // a stack of [moves so far, moves before the last one]: a variation replaces the last move played
  const stack: { line: string[]; before: string[] }[] = [];
  let line: string[] = [];
  let before: string[] = [];
  const leaf = () => paths.push([...line]);
  for (const raw of tokens) {
    const t = raw.replace(/^\d+\.+/, '');
    if (t === '(') {
      stack.push({ line, before });
      line = [...before];
    } else if (t === ')') {
      leaf();
      ({ line, before } = stack.pop()!);
    } else {
      const c = new Chess();
      for (const m of line) c.move(m);
      try {
        c.move(t);
      } catch {
        throw new Error(`not legal after ${line.join(' ')}: ${t}`);
      }
      before = [...line];
      line = [...line, t];
    }
  }
  leaf();
  return paths;
}
for (const r of REPERTOIRES) {
  const lines = r.lines.map((l) => ({ moves: l.moves.split(/\s+/), name: l.name, idea: l.idea, notes: l.notes ?? {} }));
  const pgn = repertoirePgn(r.name, r.userColor, lines);
  if (pgn.split('\n').some((row) => row.length > 79 && !row.startsWith('['))) fail(`PGN ${r.id}: a row over 79 characters`);
  let paths: string[][] = [];
  try {
    paths = pgnLines(pgn);
  } catch (e) {
    fail(`PGN ${r.id}: ${(e as Error).message}`);
    continue;
  }
  for (const l of lines) {
    if (!paths.some((p) => l.moves.every((m, i) => p[i] === m))) fail(`PGN ${r.id}: the line ${l.name} is not in the export`);
  }
  // the first line is the main line
  if (paths[paths.length - 1].join(' ') !== lines[0].moves.join(' ') && !paths.some((p) => p.join(' ').startsWith(lines[0].moves.join(' '))))
    fail(`PGN ${r.id}: the first line is not the main line`);
}

process.exit(ok ? 0 : 1);
