// For scripts/qa/basics.py: every exercise of the lessons that are built, with what solves it (three stars).
// node --experimental-strip-types scripts/qa/dump-basics.ts
import { LESSONS, PLACEMENT, puzzleExercise } from '../../src/basics/lessons.ts';
import { PUZZLES } from '../../src/basics/puzzles.ts';
import { game, solveStars } from '../../src/basics/rules.ts';
import { meets } from '../../src/basics/judge.ts';

// the lessons, then the placement test (id 'p')
// the puzzles of the mixed practice (id 'pool': every puzzle as 'mix:<id>')
const pool = { id: 'pool', title: '', exercises: Object.entries(PUZZLES).flatMap(([m, rows]) => rows.map((r) => puzzleExercise('mix', m, r))) };
const out = [...LESSONS.filter((l) => !l.soon), PLACEMENT, pool].map((l) => ({
  id: l.id,
  title: l.title,
  exercises: l.exercises.map((ex) => {
    // steps: 'e2e4' a move, 'tap:e4' a square, 'choose:<id>' an answer
    let steps: string[] = [];
    if (ex.kind === 'stars') steps = solveStars(ex.fen, ex.stars ?? [], ex.captureAll, ex.only)!.line;
    else if (ex.kind === 'game' && ex.opponent === 'bot') steps = ['e2e4', 'resign']; // a whole game: the QA ends it after a move
    else if (ex.kind === 'game') steps = ex.solution ?? [];
    else if (ex.kind === 'line') steps = (ex.line ?? []).filter((_, i) => i % 2 === 0); // yours; the opponent answers
    else if (ex.kind === 'pick') steps = (ex.pickOne ? ex.picks!.slice(0, 1) : ex.picks!).map((s) => `tap:${s}`);
    else if (ex.kind === 'choice') steps = [`choose:${ex.answer}`];
    else if (typeof ex.answers === 'string') {
      const rule = ex.answers;
      const m = game(ex.fen).moves({ verbose: true }).find((x) => meets(ex.fen, x.from, x.to, rule))!;
      steps = [m.from + m.to];
    } else if (ex.kind === 'find') steps = [ex.answers![0]];
    else {
      const m = game(ex.fen).moves({ verbose: true }).find((x) => !ex.refutes?.[x.from + x.to] && (!ex.only || x.piece === ex.only))!;
      steps = [m.from + m.to];
    }
    return { id: ex.id, kind: ex.kind, game: ex.kind === 'game', pre: !!ex.pre, options: ex.options?.map((o) => o.id), steps };
  }),
}));
console.log(JSON.stringify(out));
