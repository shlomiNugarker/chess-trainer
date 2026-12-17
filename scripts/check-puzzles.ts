// Checks public/puzzles-v5.json: every puzzle's moves are legal from its FEN, plus a few counts; and the puzzle of the
// first screen (src/basics/welcomePuzzle.ts): in the file, its board the one pictured, a mate in one for White.
// node --experimental-strip-types scripts/check-puzzles.ts
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { REPERTOIRES } from '../src/repertoire.ts';
import { WELCOME_PUZZLE } from '../src/basics/welcomePuzzle.ts';

const rows: [string, string, string, number, string, string][] = JSON.parse(readFileSync('public/puzzles-v5.json', 'utf8'));
let ok = true;
const themes = new Map<string, number>();
const openings = new Map<string, number>();
const sameSide = new Map<string, number>(); // the solver plays the repertoire's side (what "from my openings" gives)
let mates = 0;
for (const [id, fen, moves, rating, th, opening] of rows) {
  const g = new Chess(fen);
  for (const m of moves.split(' ')) {
    try {
      g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    } catch {
      console.error(`ILLEGAL ${id}: ${m} at ${g.fen()}`);
      ok = false;
      break;
    }
  }
  if (typeof rating !== 'number') { console.error(`BAD RATING ${id}`); ok = false; }
  if (g.isCheckmate()) mates++;
  for (const t of th ? th.split(' ') : []) themes.set(t, (themes.get(t) ?? 0) + 1);
  const solver = fen.split(' ')[1] === 'w' ? 'b' : 'w';
  for (const o of opening ? opening.split(' ') : []) {
    openings.set(o, (openings.get(o) ?? 0) + 1);
    if (REPERTOIRES.find((r) => r.id === o)?.userColor === solver) sameSide.set(o, (sameSide.get(o) ?? 0) + 1);
  }
}
console.log(`${rows.length} puzzles, ${mates} end in mate`);
console.log('openings:', Object.fromEntries(openings));
// "from my openings" needs puzzles for every repertoire, and only for repertoires that exist
for (const r of REPERTOIRES) if ((openings.get(r.id) ?? 0) < 50) { console.error(`FEW PUZZLES for ${r.id}: ${openings.get(r.id) ?? 0}`); ok = false; }
console.log("as the repertoire's side:", Object.fromEntries(sameSide));
for (const r of REPERTOIRES) if ((sameSide.get(r.id) ?? 0) < 20) { console.error(`FEW PUZZLES on ${r.id}'s side: ${sameSide.get(r.id) ?? 0}`); ok = false; }
for (const o of openings.keys()) if (!REPERTOIRES.some((r) => r.id === o)) { console.error(`NO SUCH REPERTOIRE: ${o}`); ok = false; }
console.log('themes:', Object.fromEntries([...themes].sort((a, b) => b[1] - a[1])));
// the theme picker (src/puzzleData.ts THEME_GROUPS): enough puzzles of each theme at every level a user is likely at
const PICKER = ['fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'deflection', 'sacrifice', 'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'endgame', 'defensiveMove'];
const band = (rating: number) => 500 + Math.floor((rating - 500) / 200) * 200;
const perBand = new Map<string, number>();
for (const [, , , rating, t] of rows) for (const x of t.split(' ')) if (PICKER.includes(x)) perBand.set(`${x} ${band(rating)}`, (perBand.get(`${x} ${band(rating)}`) ?? 0) + 1);
for (const t of PICKER)
  for (let b = 700; b <= 2100; b += 200)
    if ((perBand.get(`${t} ${b}`) ?? 0) < 40) { console.error(`FEW PUZZLES for the theme ${t} at ${b}: ${perBand.get(`${t} ${b}`) ?? 0}`); ok = false; }
// the first screen's puzzle: after a new puzzle file its card would open another one, or show another position
const welcome = rows.find(([id]) => id === WELCOME_PUZZLE.id);
if (!welcome) { console.error(`THE FIRST SCREEN'S PUZZLE ${WELCOME_PUZZLE.id} is not in the file`); ok = false; }
else {
  const moves = welcome[2].split(' ');
  const g = new Chess(welcome[1]);
  g.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
  if (g.fen() !== WELCOME_PUZZLE.fen) { console.error(`THE FIRST SCREEN'S PICTURE is not the puzzle's board: ${WELCOME_PUZZLE.fen}, the file has ${g.fen()}`); ok = false; }
  if (WELCOME_PUZZLE.last.join('') !== moves[0].slice(0, 4)) { console.error(`THE FIRST SCREEN'S PICTURE marks ${WELCOME_PUZZLE.last}, the last move is ${moves[0]}`); ok = false; }
  const matesIn1 = g.moves().filter((m) => m.endsWith('#'));
  if (g.turn() !== 'w' || moves.length !== 2 || matesIn1.length !== 1) { console.error(`THE FIRST SCREEN says "White to move: mate in one": ${g.turn()} to move, ${moves.length - 1} moves, mates: ${matesIn1}`); ok = false; }
}
process.exit(ok ? 0 : 1);
