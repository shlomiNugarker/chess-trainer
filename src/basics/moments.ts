// The moments of a game against the bot (stage y7): the learner's costliest moves, by the engine, turned into
// "find it yourself" exercises after the game, each with the lesson that teaches it, and saved in My mistakes.
// No React: the bot game collects the moves (BotGame.tsx), this chooses and builds.

import { msg, tr, trKey } from '../i18n.ts';
import type { Engine } from '../engine.ts';
import type { Mistake } from '../mistakes.ts';
import { goodMoves, type EngineFact, type MoveCost } from './engineFacts.ts';
import { explain, moveWords } from './explain.ts';
import type { Exercise, Lesson } from './lessons.ts';
import { play } from './rules.ts';

/** A move of the learner in the game, with what it cost (found in the background while the bot thinks). */
export type GameMove = { ply: number; fen: string; from: string; to: string; san: string; cost: MoveCost | null };

/** A moment to look at again: the position before the move, the move played, the moves as good as the best. */
export type Moment = GameMove & { fact: EngineFact; answers: string[]; lesson: string | null };

/** The lesson of Basics that teaches what a fact is about (null: none in particular). */
export function lessonOf(f: EngineFact): string | null {
  switch (f.kind) {
    case 'hangsMoved':
    case 'leftHanging':
      return 'b1';
    case 'freeMissed':
      return f.free ? 'b1' : 'b2'; // a protected piece worth taking: a trade to count
    case 'badTrade':
      return 'b2';
    case 'mateAllowed':
    case 'mateSoon':
    case 'threatIgnored':
      return 'b6';
    case 'mateMissed':
      return 'b5';
    case 'forkAllowed':
      return f.by.piece === 'n' ? 'b8' : 'b7';
    case 'pinAllowed':
    case 'skewerAllowed':
      return 'b9';
    case 'losesMaterial':
      return 'b4';
  }
}

/** The first hint of a moment: where to look, by what the move missed. */
const HINT: Record<EngineFact['kind'], string> = {
  hangsMoved: trKey('Before you move a piece, check: is its new square safe?'),
  leftHanging: trKey('One of your pieces is in danger. Which one?'),
  freeMissed: trKey('One of your captures wins material. Which one?'), // not "unprotected": a queen a pawn can take is worth it too
  badTrade: trKey('Before you take, count: who attacks and who protects?'),
  mateAllowed: trKey('What does the bot threaten? Defend first.'),
  mateSoon: trKey('What does the bot threaten? Defend first.'),
  threatIgnored: trKey('What does the bot threaten? Defend first.'),
  mateMissed: trKey('Look at every check you have.'),
  forkAllowed: trKey('After your move, can the bot attack two of your pieces at once?'),
  pinAllowed: trKey('Look at the lines to your king and queen.'),
  skewerAllowed: trKey('Look at the lines to your king and queen.'),
  losesMaterial: trKey('Look first for checks, captures and threats: yours and the bot’s.'),
};

/** The most moments a game gives. */
export const MAX_MOMENTS = 3;

/** A moment said only as "this loses about N pawns" (no fact found for sure) needs this much (centipawns). */
export const PLAIN_MOMENT = 150;

/**
 * The costliest moves of a game (up to three, in the game's order), with the moves as good as the best in each: the
 * moves that cost at least a pawn or 10% (their facts say so), in a position not already decided; one that has only
 * the plain sentence, at least PLAIN_MOMENT (1.g4 is not a mistake to look at again).
 */
export async function chooseMoments(engine: Engine, moves: GameMove[]): Promise<Moment[]> {
  const costly = moves
    .filter((m) => m.cost && !m.cost.decided && m.cost.facts.length && (m.cost.facts[0].kind !== 'losesMaterial' || m.cost.drop >= PLAIN_MOMENT))
    .sort((a, b) => b.cost!.winDrop - a.cost!.winDrop || b.cost!.drop - a.cost!.drop)
    .slice(0, MAX_MOMENTS)
    .sort((a, b) => a.ply - b.ply);
  const out: Moment[] = [];
  for (const m of costly) {
    const played = m.from + m.to;
    const answers = await goodMoves(engine, m.fen, played);
    if (!answers.length) continue;
    const fact = m.cost!.facts[0];
    out.push({ ...m, fact, answers, lesson: lessonOf(fact) });
  }
  return out;
}

/** The moments of a game as a lesson of "find" exercises (not kept in the progress: only in My mistakes). */
export function momentsLesson(moments: Moment[], gameId: string): Lesson {
  return {
    id: 'game',
    track: 'b',
    order: 0,
    title: trKey('Moments from your game'),
    intro: trKey('Back to a position of your game: find a better move than the one you played.'),
    learned: trKey('The same mistakes come back: before each move, look for checks, captures and threats.'),
    exercises: moments.map((m, i): Exercise => {
      const reply = m.cost?.reply && play(play(m.fen, m.from, m.to)!.fen, m.cost.reply.slice(0, 2), m.cost.reply.slice(2, 4)) ? m.cost.reply : undefined;
      return {
        id: `game:${gameId}:${i}`,
        kind: 'find',
        fen: m.fen,
        goal: trKey('Find a better move than the one you played.'),
        answers: m.answers,
        refutes: { [m.from + m.to]: { reply, why: '' } },
        hint: HINT[m.fact.kind],
        hintPiece: true,
        lesson: m.lesson ?? undefined,
        say: {
          played: m.san,
          move: [m.from, m.to],
          why: () => explain(m.fact),
          praise: () => `${tr(msg`In the game you played ${moveWords(m.san)}.`)} ${explain(m.fact)}`,
        },
      };
    }),
  };
}

/** Each moment as a position of My mistakes (from the engine: a move as good as the best is right too), with its lesson. */
export function momentMistakes(moments: Moment[]): Omit<Mistake, 'at' | 'box' | 'due'>[] {
  return moments.flatMap((m) => {
    const best = m.answers[0];
    const correct = play(m.fen, best.slice(0, 2), best.slice(2, 4))?.move.san;
    return correct ? [{ fen: m.fen, played: m.san, correct, source: 'engine' as const, repertoire: 'basics', ...(m.lesson ? { lesson: m.lesson } : {}) }] : [];
  });
}
