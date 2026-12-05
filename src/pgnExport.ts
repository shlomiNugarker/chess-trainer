// An opening as PGN, to take it to another tool (Lichess Study, ChessBase, Chessable…): one game, its lines merged
// into one tree (the first line is the main line, the others are variations), each move's explanation as a comment.
// No React and no storage: scripts/check-lines.ts reads every exported opening back.

/** One line to export: its moves (SAN from the start), its name and idea, and its notes by move label ("4.c3"). */
export type PgnLine = { moves: string[]; name: string; idea?: string; notes: Record<string, string> };

type Node = { san: string; ply: number; comment: string; children: Node[] };

const label = (ply: number, san: string) => (ply % 2 === 0 ? `${ply / 2 + 1}.${san}` : `${(ply - 1) / 2 + 1}...${san}`);
/** A comment's text: one line, no braces (they end a comment), no direction marks (a file is not a page). */
const clean = (s: string) => s.replace(/[⁦-⁩‎‏]/g, '').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')')).replace(/\s+/g, ' ').trim();
const tagValue = (s: string) => clean(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** The lines as a tree: each move once, its children in the order the lines first reach them. */
function treeOf(lines: PgnLine[]): Node[] {
  const roots: Node[] = [];
  for (const [i, line] of lines.entries()) {
    let level = roots;
    let fresh = false; // the line's own part: its name goes on its first move (the first line's is in the header)
    for (const [ply, san] of line.moves.entries()) {
      let node = level.find((n) => n.san === san);
      if (!node) {
        const note = line.notes[label(ply, san)] ?? '';
        node = { san, ply, comment: clean(!fresh && i > 0 ? [line.name, note].filter(Boolean).join(': ') : note), children: [] };
        level.push(node);
        fresh = true;
      }
      level = node.children;
    }
  }
  return roots;
}

/** The movetext of a tree: the main move, its variations in brackets, then the main line goes on. */
function movetext(nodes: Node[], out: string[], numbered: boolean) {
  if (!nodes.length) return;
  const [main, ...others] = nodes;
  const number = (n: Node, always: boolean) => (n.ply % 2 === 0 ? `${n.ply / 2 + 1}.` : always ? `${(n.ply - 1) / 2 + 1}...` : '');
  const say = (n: Node, always: boolean) => {
    const num = number(n, always);
    out.push(num ? `${num}${n.san}` : n.san);
    if (n.comment) out.push(`{${n.comment}}`);
  };
  say(main, numbered);
  for (const alt of others) {
    out.push('(');
    say(alt, true);
    movetext(alt.children, out, !!alt.comment);
    out.push(')');
  }
  // after a comment or a variation, Black's move is numbered again ("4...Nf6")
  movetext(main.children, out, others.length > 0 || !!main.comment);
}

/** Wraps the tokens at 79 characters (PGN's export format: lines under 80). */
function wrap(tokens: string[]): string {
  const rows: string[] = [];
  let row = '';
  for (const t of tokens.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')').split(' ')) {
    if (row && row.length + 1 + t.length > 79) {
      rows.push(row);
      row = t;
    } else row = row ? `${row} ${t}` : t;
  }
  if (row) rows.push(row);
  return rows.join('\n');
}

/** One opening as one PGN game: tags, the first line's name and idea, then the tree of its lines. */
export function repertoirePgn(title: string, userColor: 'w' | 'b', lines: PgnLine[], site = 'https://chess.shlomi.dev'): string {
  const tags: [string, string][] = [
    ['Event', title],
    ['Site', site],
    ['Date', '????.??.??'],
    ['Round', '-'],
    ['White', userColor === 'w' ? 'Repertoire' : '?'],
    ['Black', userColor === 'b' ? 'Repertoire' : '?'],
    ['Result', '*'],
    ['Annotator', 'chess-trainer'],
  ];
  const tokens: string[] = [];
  const first = lines[0];
  const intro = first ? clean([first.name, first.idea].filter(Boolean).join(': ')) : '';
  if (intro) tokens.push(`{${intro}}`);
  movetext(treeOf(lines), tokens, true);
  tokens.push('*');
  return `${tags.map(([k, v]) => `[${k} "${tagValue(v)}"]`).join('\n')}\n\n${wrap(tokens)}\n`;
}

/** Several openings in one file: a game each, an empty line between them. */
export const joinPgn = (games: string[]) => games.join('\n');
