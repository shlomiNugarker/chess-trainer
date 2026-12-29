// The lessons of Basics (preview, stage y0 of the plan: two sample lessons to settle the style). Data only: every text is an English
// text of the dictionary (trKey), shown with tr(). Positions are FEN, White to move, often without kings.
//
// Style (notes: the stage plan): one sentence per screen; one new term per lesson; after a mistake the opponent's
// answer is played on the board, then one sentence "what happened — why — what to do", then the same position again.

import { trKey } from '../i18n.ts';
import { PUZZLES } from './puzzles.ts';
import { LINKED_TITLES } from './titles.ts';

export type Exercise = {
  id: string;
  /**
   * stars: land on every star (and capture every black piece with captureAll), only White moves;
   * find: one of `answers` is right (a list of moves, or a rule: any move that checks, mates, gets out of check...),
   *       anything else is answered by `refutes` (by move, or '*') or by why the rule is not met;
   * avoid: any move is right except those in `refutes`;
   * pick: tap the squares in `picks` (pieces, or empty squares with `pickSquares`; `pickOne`: any one of them);
   * choice: a question answered with a button (`options`, `answer`), the board shows the position;
   * game: a mini-game against a small opponent, won as `win` says (every black piece captured, checkmate, promotion).
   */
  kind: 'stars' | 'find' | 'avoid' | 'pick' | 'choice' | 'game' | 'line';
  fen: string;
  goal: string;
  hint?: string;
  stars?: string[];
  captureAll?: boolean;
  budget?: number; // moves for three stars (stars, game)
  arrow?: [string, string]; // a worked example: the way, drawn
  attacks?: [string, string][]; // drawn while it is asked: who attacks (red)
  guards?: [string, string][]; // and who protects (green)
  only?: string; // the one kind of piece moved in this exercise ('r')
  answers?: string[] | Rule; // moves as 'a1h1', or a rule
  also?: string[]; // moves that are right beside the rule (they do what the goal asks, though a pawn is lost)
  refutes?: Record<string, { reply?: string; why: string; fix?: string }>; // fix: said after a second mistake only
  picks?: string[];
  pickSquares?: true; // the picks are squares (empty ones too); a wrong one is named
  pickOne?: true; // any one of the picks answers
  showAll?: true; // with pickOne: once it is solved all the picks are tinted (the whole row, of which one square was tapped)
  pickBy?: 'unprotected' | 'checkers' | 'captures' | 'undeveloped' | 'hanging' | 'pinned'; // the picks are exactly these pieces (check-basics); all but captures: White's own (hanging: attacked, unprotected)
  pickWrong?: string; // said for a wrong pick that has no pickWhy
  pickWhy?: Record<string, string>;
  pickGuard?: Record<string, string>; // a wrong pick -> the square of the piece that guards it (drawn as an arrow)
  options?: { id: string; label: string; why?: string }[]; // choice: the buttons; why: said when that wrong one is picked
  answer?: string; // choice: the right option
  verify?: string; // choice, for check-basics: 'legal:e2e4' (yes / no) or 'state' (mate / stalemate / check / none)
  opponent?: 'pawns' | 'battle' | 'pawnWar' | 'king' | 'bot'; // bot: the beginner bot (bot.ts), a whole game
  win?: 'captureAll' | 'mate' | 'promote' | 'finish' | 'opening'; // game: how it is won (captureAll by default; finish: any end)
  solution?: string[]; // game: a winning line against the opponent (checked by check-basics, played by the QA)
  rules?: string; // a mini-game's rules, on its first card
  showAfter?: [string, string][]; // arrows shown once it is solved (the other way)
  praise?: string; // said when solved
  line?: string[]; // line: the moves, yours and the opponent's in turn (yours first); a mate ends it any way
  pre?: string; // line: the opponent's move played on the board first (a puzzle starts with it)
  puzzle?: string; // line: the puzzle it comes from (Lichess id, public/puzzles: CC0)
  motif?: string; // line: its motif (puzzles.ts), for the mixed review
  hintPiece?: true; // find: the hint in three steps (a sentence, the piece to move, the arrow)
  lesson?: string; // the lesson that teaches it: a link once it is solved (the moments of a game)
  /** Texts made for this exercise (the moments of a game), said as they are: the move played (and its squares, for its arrow), why it was not good, the praise. */
  say?: { played?: string; move?: [string, string]; why?: () => string; praise?: () => string };
};

/** A rule for the right answers of a `find`: chess.js decides if a move meets it. */
export type Rule = 'check' | 'mate' | 'escape' | 'escape:move' | 'escape:block' | 'escape:capture' | 'castle' | 'enPassant' | 'safe'; // safe: nothing left to be taken, no mate allowed (judge.ts)

export type Lesson = {
  id: string; // stable: the progress is kept by the ids of the exercises (scripts/basics-ids.json)
  track: 'a' | 'b' | 'p'; // a: from zero to the first game; b: getting better (400-1000); p: the placement test
  order: number; // its number in the track
  title: string;
  intro: string;
  learned?: string; // said when it is done
  exercises: Exercise[];
  soon?: true; // on the map, not built yet
  bonus?: true; // a bonus lesson: on the map, it does not hold back what comes after
};


const STAR_GOAL = trKey('Move the rook to the star.');

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = [...'abcdefgh'];
const row = (r: number) => FILES.map((f) => `${f}${r}`);
const column = (f: string) => [1, 2, 3, 4, 5, 6, 7, 8].map((r) => `${f}${r}`);
/** The light squares (a1 is dark). */
const LIGHT = FILES.flatMap((f, i) => [1, 2, 3, 4, 5, 6, 7, 8].filter((r) => (i + r - 1) % 2 === 1).map((r) => `${f}${r}`));
/** "Yes" and "No", with why each one is wrong when it is. */
const yesNo = (whyYes?: string, whyNo?: string) => [
  { id: 'yes', label: trKey('Yes'), why: whyYes },
  { id: 'no', label: trKey('No'), why: whyNo },
];
/** Checkmate, stalemate, or neither (a position with the side to move). */
const STATES = [
  { id: 'mate', label: trKey('Checkmate'), why: trKey('Is the king in check? Without check, it is not checkmate.') },
  { id: 'stalemate', label: trKey('Stalemate'), why: trKey('Stalemate needs no check and no move at all. Look again.') },
  { id: 'none', label: trKey('Neither'), why: trKey('Look again: can the king move? Is it in check?') },
];


/** What a puzzle of each motif asks, and its first hint (track B). */
const MOTIF: Record<string, { goal: string; hint: string; praise: string }> = {
  hanging: { goal: trKey('Black left a piece to be taken. Win it.'), hint: trKey('Which black piece does nobody protect?'), praise: trKey('Won: nobody protected it.') },
  mate1: { goal: trKey('Give checkmate in one move.'), hint: trKey('Look at every check you have.'), praise: trKey('Checkmate!') },
  mate2: { goal: trKey('Checkmate in two moves.'), hint: trKey('Start with a check that leaves the king fewer squares.'), praise: trKey('Mate in two!') },
  backRank: { goal: trKey('Mate on the back row.'), hint: trKey('The king is shut in by its own pawns.'), praise: trKey('Back-rank mate!') },
  defense: { goal: trKey('Black threatens something. Find the move that saves you.'), hint: trKey('What does Black’s last move threaten?'), praise: trKey('Saved: you saw the threat in time.') },
  fork: { goal: trKey('Find a move that attacks two things at once.'), hint: trKey('Look for a check that also attacks a piece.'), praise: trKey('A double attack: Black cannot save both.') },
  knightFork: { goal: trKey('Find a knight fork.'), hint: trKey('Where can your knight attack two pieces at once?'), praise: trKey('A knight fork!') },
  pin: { goal: trKey('Use the pin.'), hint: trKey('Which black piece cannot move without exposing a bigger one?'), praise: trKey('The pin wins.') },
  skewer: { goal: trKey('Find the skewer.'), hint: trKey('Attack the big piece: when it moves, take the one behind it.'), praise: trKey('A skewer!') },
  discovered: { goal: trKey('Find the discovered attack.'), hint: trKey('Move one piece out of the way, and another one attacks.'), praise: trKey('A discovered attack!') },
  deflection: { goal: trKey('Remove the defender.'), hint: trKey('Which black piece protects everything? Take it away or lure it.'), praise: trKey('The defender is gone.') },
};

/**
 * Puzzles of a motif as exercises (scripts/pick-basics-puzzles.ts): `count` of them from `from` in its list. The id
 * keeps the puzzle's own (the choice is stable), so the progress stays with it.
 */
export const puzzleExercise = (prefix: string, motif: string, [id, fen, pre, line]: (typeof PUZZLES)[string][number]): Exercise => ({
  id: `${prefix}:${id}`, kind: 'line', fen, pre, line: line.split(' '), puzzle: id, motif,
  goal: MOTIF[motif].goal, hint: MOTIF[motif].hint, praise: MOTIF[motif].praise,
});
const puzzles = (lesson: string, motif: string, from: number, count: number): Exercise[] =>
  PUZZLES[motif].slice(from, from + count).map((row) => puzzleExercise(lesson, motif, row));

/** How many puzzles of each motif the lessons use (the rest are for the mixed review). */
export const LESSON_PUZZLES: Record<string, number> = { hanging: 10, mate1: 4, backRank: 3, mate2: 3, defense: 5, fork: 5, knightFork: 5, pin: 3, skewer: 3, discovered: 3, deflection: 3 };

/** Yes / No with a why for the wrong one. */
const WHICH = (a: string, b: string, c: string, why: Record<string, string>) =>
  [
    { id: 'a', label: a, why: why.a },
    { id: 'b', label: b, why: why.b },
    { id: 'c', label: c, why: why.c },
  ];

export const LESSONS: Lesson[] = [
  {
    id: 'a1',
    track: 'a',
    order: 1,
    title: trKey('The goal and the board'),
    intro: trKey('The goal: checkmate the opponent’s king. White moves first, and each side moves one piece in turn.'),
    learned: trKey('The board has columns a to h and rows 1 to 8. White moves first, and the goal is checkmate.'),
    exercises: [
      { id: 'a1.6', kind: 'pick', fen: START, goal: trKey('Tap the white king.'), picks: ['e1'], pickSquares: true, pickWrong: trKey('That is not the king. The king is the tall piece with a cross on top.'), praise: trKey('The king: the piece the whole game is about.') },
      { id: 'a1.1', kind: 'pick', fen: EMPTY, goal: trKey('Tap the square e4: column e, row 4.'), picks: ['e4'], pickSquares: true, hint: trKey('The letters are under the board, the numbers beside it.'), praise: trKey('Column e, row 4: that is e4.') },
      { id: 'a1.2', kind: 'pick', fen: EMPTY, goal: trKey('Tap the square d5.'), picks: ['d5'], pickSquares: true, hint: trKey('The letters are under the board, the numbers beside it.'), praise: trKey('Column d, row 5: d5.') },
      { id: 'a1.3', kind: 'pick', fen: EMPTY, goal: trKey('Tap the corner square h8.'), picks: ['h8'], pickSquares: true, praise: trKey('h8: the last column, the last row.') },
      { id: 'a1.4', kind: 'pick', fen: EMPTY, goal: trKey('Tap any square of row 4.'), picks: row(4), pickSquares: true, pickOne: true, showAll: true, hint: trKey('A row goes across the board, from a to h.'), praise: trKey('A row goes across the board.') },
      { id: 'a1.5', kind: 'pick', fen: EMPTY, goal: trKey('Tap any square of column c.'), picks: column('c'), pickSquares: true, pickOne: true, showAll: true, hint: trKey('A column goes up and down, from 1 to 8.'), praise: trKey('A column goes up and down.') },
      {
        id: 'a1.7', kind: 'choice', fen: START, goal: trKey('Who makes the first move in a game?'), answer: 'w',
        options: [{ id: 'w', label: trKey('White') }, { id: 'b', label: trKey('Black'), why: trKey('White always moves first.') }],
        praise: trKey('White moves first, then each side in turn.'),
      },
      {
        id: 'a1.8', kind: 'choice', fen: START, goal: trKey('What is the goal of the game?'), answer: 'mate',
        options: [
          { id: 'all', label: trKey('Capture all the pieces'), why: trKey('You can win with many pieces left. The goal is the king: checkmate.') },
          { id: 'mate', label: trKey('Checkmate the king') },
          { id: 'cross', label: trKey('Reach the other side'), why: trKey('That is not the goal. The goal is to checkmate the king.') },
        ],
        praise: trKey('Checkmate: the king is attacked and cannot escape. You will learn it step by step.'),
      },
    ],
  },
  {
    id: 'a2',
    track: 'a',
    order: 2,
    title: trKey('The rook'),
    intro: trKey('The rook moves in straight lines: forward, back and to the side, as many squares as it likes.'),
    learned: trKey('The rook moves in straight lines, and does not jump over pieces.'),
    exercises: [
      { id: 'a2.1', kind: 'stars', fen: '8/8/8/8/8/8/4R3/8 w - - 0 1', goal: STAR_GOAL, stars: ['e7'], budget: 1, arrow: ['e2', 'e7'], hint: trKey('Follow the green arrow.'), praise: trKey('Straight up the column, in one move.') },
      { id: 'a2.2', kind: 'stars', fen: '8/8/8/8/3R4/8/8/8 w - - 0 1', goal: STAR_GOAL, stars: ['h4'], budget: 1, hint: trKey('The rook moves to the side too.'), praise: trKey('Sideways works too.') },
      { id: 'a2.3', kind: 'stars', fen: '8/2R5/8/8/8/8/8/8 w - - 0 1', goal: STAR_GOAL, stars: ['c2'], budget: 1, hint: trKey('The rook moves back too.'), praise: trKey('And backwards, all the way.') },
      { id: 'a2.4', kind: 'stars', fen: '8/8/8/8/8/8/8/R7 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['a5', 'd5', 'd8'], budget: 3, hint: trKey('A star counts when the rook stops on it.') },
      { id: 'a2.5', kind: 'stars', fen: '8/8/8/8/2P5/8/8/2R5 w - - 0 1', goal: trKey('Get to the star. Your pawn is in the way.'), stars: ['c7'], budget: 3, only: 'r', hint: trKey('The rook cannot jump over the pawn. Go around it.'), praise: trKey('You went around the pawn.') },
      { id: 'a2.6', kind: 'stars', fen: '8/8/8/8/8/8/8/R7 w - - 0 1', goal: trKey('Get to the star in two moves.'), stars: ['h8'], budget: 2, praise: trKey('There are two ways: through a8, or through h1.'), showAfter: [['a1', 'a8'], ['a8', 'h8'], ['a1', 'h1'], ['h1', 'h8']] },
      { id: 'a2.7', kind: 'stars', fen: '8/8/8/8/8/8/8/7R w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['h5', 'c5', 'c8', 'a8'], budget: 4, hint: trKey('Plan the way first: which star is closest?') },
      { id: 'a2.8', kind: 'stars', fen: '8/8/n7/8/8/8/8/R7 w - - 0 1', goal: trKey('Capture the black knight.'), stars: [], captureAll: true, budget: 1, hint: trKey('Move the rook onto the knight’s square.'), praise: trKey('The rook captures a piece in its way, and stops there.') },
      { id: 'a2.9', kind: 'stars', fen: '8/4p3/8/p3p3/8/8/8/R7 w - - 0 1', goal: trKey('Capture all the black pawns.'), stars: [], captureAll: true, budget: 3, hint: trKey('Start with the pawn on the rook’s line.'), praise: trKey('Three captures in a row.') },
      { id: 'a2.10', kind: 'game', fen: '8/ppp5/8/8/8/8/8/7R w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        solution: ['h1h5', 'h5h2', 'h2g2', 'g2f2', 'f2f5', 'f5a5', 'a5a2', 'a2a7', 'a7c7', 'c7b7', 'b7b2'],
        rules: trKey('The black pawns come toward you and capture diagonally. Capture them all before one reaches the last row.'), hint: trKey('Pawns capture diagonally. Stay away from the squares in front of them, to the side.'), praise: trKey('You won the first mini-game!') },
    ],
  },
  {
    id: 'a3',
    track: 'a',
    order: 3,
    title: trKey('The bishop'),
    intro: trKey('The bishop moves diagonally, and always stays on squares of one color.'),
    learned: trKey('The bishop moves diagonally, as far as it likes, and stays on one color all game.'),
    exercises: [
      { id: 'a3.1', kind: 'stars', fen: '8/8/8/8/8/8/8/2B5 w - - 0 1', goal: trKey('Move the bishop to the star.'), stars: ['h6'], budget: 1, arrow: ['c1', 'h6'], hint: trKey('Follow the green arrow.'), praise: trKey('Diagonally, all the way.') },
      { id: 'a3.2', kind: 'stars', fen: '8/8/8/8/8/8/8/5B2 w - - 0 1', goal: trKey('Move the bishop to the star.'), stars: ['a6'], budget: 1, hint: trKey('A diagonal can go the other way too.'), praise: trKey('Up and to the side, in one move.') },
      { id: 'a3.3', kind: 'stars', fen: '8/8/8/8/3B4/8/8/8 w - - 0 1', goal: trKey('Move the bishop to the star.'), stars: ['g1'], budget: 1, praise: trKey('Backwards works too.') },
      { id: 'a3.4', kind: 'stars', fen: '8/8/8/8/8/8/8/2B5 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['e3', 'g5', 'd8'], budget: 3, hint: trKey('A star counts when the bishop stops on it.') },
      { id: 'a3.5', kind: 'pick', fen: '8/8/8/8/8/8/8/2B5 w - - 0 1', goal: trKey('Tap a square this bishop can never reach.'), picks: LIGHT, pickSquares: true, pickOne: true, pickWrong: trKey('The bishop can get there: that square has the bishop’s color.'), hint: trKey('Look at the color of the bishop’s square.'), praise: trKey('Right: a bishop stays on one color the whole game.') },
      { id: 'a3.6', kind: 'stars', fen: '8/8/8/8/8/8/8/2B2B2 w - - 0 1', goal: trKey('Two bishops: collect the stars.'), stars: ['a3', 'h3'], budget: 2, praise: trKey('One bishop for each color.') },
      { id: 'a3.7', kind: 'stars', fen: '8/6n1/8/8/8/8/1B6/8 w - - 0 1', goal: trKey('Capture the black knight.'), stars: [], captureAll: true, budget: 1, praise: trKey('Across the whole board, in one move.') },
      { id: 'a3.8', kind: 'stars', fen: '8/4p3/8/2p5/8/p7/8/2B5 w - - 0 1', goal: trKey('Capture all the black pawns.'), stars: [], captureAll: true, budget: 3, hint: trKey('Plan the way first: which pawn is on the bishop’s diagonal?'), praise: trKey('Three captures in a row.') },
      {
        id: 'a3.9', kind: 'game', fen: '8/p3p3/8/8/8/8/8/2B5 w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        rules: trKey('The black pawns come toward you and capture diagonally. Capture them all before one reaches the last row.'),
        hint: trKey('A pawn on a square of the other color is out of the bishop’s reach.'), praise: trKey('The bishop won the race!'), solution: ['c1a3', 'a3e7', 'e7c5', 'c5a3'],
      },
    ],
  },
  {
    id: 'a4',
    track: 'a',
    order: 4,
    title: trKey('The queen'),
    intro: trKey('The queen moves like a rook and a bishop together: the strongest piece.'),
    learned: trKey('The queen moves in straight lines and diagonals: a rook and a bishop in one piece.'),
    exercises: [
      { id: 'a4.1', kind: 'stars', fen: '8/8/8/8/8/8/8/3Q4 w - - 0 1', goal: trKey('Move the queen to the star.'), stars: ['d7'], budget: 1, arrow: ['d1', 'd7'], hint: trKey('Follow the green arrow.'), praise: trKey('Straight, like a rook.') },
      { id: 'a4.2', kind: 'stars', fen: '8/8/8/8/8/8/8/3Q4 w - - 0 1', goal: trKey('Move the queen to the star.'), stars: ['h5'], budget: 1, praise: trKey('Diagonally, like a bishop.') },
      { id: 'a4.3', kind: 'stars', fen: '8/8/8/8/8/8/8/Q7 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['a8', 'h8', 'h1'], budget: 3, hint: trKey('Straight lines and diagonals: use both.') },
      { id: 'a4.4', kind: 'stars', fen: '8/r7/8/8/3Q4/8/8/8 w - - 0 1', goal: trKey('Capture the black rook.'), stars: [], captureAll: true, budget: 1, praise: trKey('The queen captures from far away.') },
      { id: 'a4.5', kind: 'stars', fen: '8/8/8/8/Q7/8/8/8 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['c6', 'f3', 'h6'], budget: 4, hint: trKey('Plan the way first: which star is closest?') },
      {
        id: 'a4.6', kind: 'game', fen: '8/pppppppp/8/8/8/8/8/3Q4 w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        rules: trKey('The black pawns come toward you and capture diagonally. Capture them all before one reaches the last row.'),
        hint: trKey('A pawn protected by another pawn can take back: take the ones nobody protects first.'), praise: trKey('The queen beat eight pawns!'), solution: ['d1d7', 'd7e7', 'e7f7', 'f7c7', 'c7g7', 'g7b2', 'b2a2', 'a2c4', 'c4b3', 'b3a3', 'a3h3'],
      },
    ],
  },
  {
    id: 'a5',
    track: 'a',
    order: 5,
    title: trKey('The knight'),
    intro: trKey('The knight jumps in an L shape, and can jump over pieces.'),
    learned: trKey('The knight jumps in an L: two squares one way, one to the side. It jumps over pieces.'),
    exercises: [
      { id: 'a5.1', kind: 'stars', fen: '8/8/8/8/8/8/8/6N1 w - - 0 1', goal: trKey('Move the knight to the star.'), stars: ['f3'], budget: 1, arrow: ['g1', 'f3'], hint: trKey('Follow the green arrow.'), praise: trKey('Two squares up, one to the side: an L.') },
      { id: 'a5.2', kind: 'stars', fen: '8/8/8/8/8/8/8/1N6 w - - 0 1', goal: trKey('Move the knight to the star.'), stars: ['a3'], budget: 1, praise: trKey('An L the other way.') },
      { id: 'a5.3', kind: 'stars', fen: '8/8/8/8/3N4/8/8/8 w - - 0 1', goal: trKey('Move the knight to the star.'), stars: ['e6'], budget: 1, praise: trKey('Every L counts: up, down, left or right.') },
      { id: 'a5.4', kind: 'stars', fen: '8/8/8/8/8/8/8/6N1 w - - 0 1', goal: trKey('Get to the star in two jumps.'), stars: ['g3'], budget: 2, hint: trKey('The knight cannot get there in one jump. Find a square in between.'), praise: trKey('Two jumps, and there.') },
      { id: 'a5.5', kind: 'stars', fen: '8/8/8/8/8/8/PPPP4/1N6 w - - 0 1', goal: trKey('Jump over your pawns to the star.'), stars: ['c3'], budget: 1, only: 'n', praise: trKey('The knight is the only piece that jumps over others.') },
      { id: 'a5.6', kind: 'stars', fen: '8/8/8/8/8/8/8/N7 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['c2', 'e3', 'g4'], budget: 3 },
      { id: 'a5.7', kind: 'pick', fen: '8/8/8/8/3N4/8/8/8 w - - 0 1', goal: trKey('Tap every square the knight attacks.'), picks: ['b3', 'b5', 'c2', 'c6', 'e2', 'e6', 'f3', 'f5'], pickSquares: true, pickWrong: trKey('The knight cannot jump there: count two squares one way, then one to the side.'), praise: trKey('Eight squares, all around: a knight in the middle reaches far.') },
      {
        id: 'a5.8', kind: 'game', fen: '8/2p5/8/8/8/8/8/6N1 w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        rules: trKey('The black pawns come toward you and capture diagonally. Capture them all before one reaches the last row.'),
        hint: trKey('Do not land where a pawn can capture you: one square diagonally in front of it.'), praise: trKey('The knight won the race!'), solution: ['g1f3', 'f3d2', 'd2c4'],
      },
    ],
  },
  {
    id: 'a6',
    track: 'a',
    order: 6,
    title: trKey('All the pieces together'),
    intro: trKey('A mixed review: every piece you have learned, in turn.'),
    learned: trKey('Rook, bishop, queen, knight: each moves its own way. You know them all.'),
    exercises: [
      { id: 'a6.1', kind: 'stars', fen: '8/8/8/8/8/8/8/7R w - - 0 1', goal: trKey('Move the piece to the star.'), stars: ['h8'], budget: 1 },
      { id: 'a6.2', kind: 'stars', fen: '8/8/8/8/8/8/8/7B w - - 0 1', goal: trKey('Move the piece to the star.'), stars: ['a8'], budget: 1 },
      { id: 'a6.3', kind: 'stars', fen: '8/8/8/8/4N3/8/8/8 w - - 0 1', goal: trKey('Move the piece to the star.'), stars: ['d6'], budget: 1 },
      { id: 'a6.4', kind: 'stars', fen: '8/8/8/8/8/8/8/7Q w - - 0 1', goal: trKey('Move the piece to the star.'), stars: ['b7'], budget: 1 },
      { id: 'a6.5', kind: 'stars', fen: '8/8/8/4r3/8/5N2/8/8 w - - 0 1', goal: trKey('Capture the black rook.'), stars: [], captureAll: true, budget: 1 },
      { id: 'a6.6', kind: 'stars', fen: '8/8/8/8/8/8/8/R4B2 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['a7', 'b5'], budget: 2 },
      { id: 'a6.7', kind: 'stars', fen: '3b4/8/8/8/8/8/8/3Q4 w - - 0 1', goal: trKey('Capture the black bishop.'), stars: [], captureAll: true, budget: 1 },
      { id: 'a6.8', kind: 'stars', fen: '8/8/8/8/8/8/8/N7 w - - 0 1', goal: trKey('Get to the star in two jumps.'), stars: ['d4'], budget: 2 },
      {
        id: 'a6.9', kind: 'game', fen: '8/p1p1p1p1/8/8/8/8/8/R1B5 w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        rules: trKey('The black pawns come toward you and capture diagonally. Capture them all before one reaches the last row.'),
        hint: trKey('The rook and the bishop together: each takes the pawns on its own lines.'), praise: trKey('You beat the boss!'), solution: ['a1a7', 'a7e7', 'e7g7', 'g7g2', 'g2c2'],
      },
    ],
  },
  {
    id: 'a7',
    track: 'a',
    order: 7,
    title: trKey('The pawn'),
    intro: trKey('The pawn steps forward, captures diagonally, and at the end of the board becomes another piece.'),
    learned: trKey('A pawn steps forward, two squares on its first move, captures diagonally, and at the end becomes a queen.'),
    exercises: [
      { id: 'a7.1', kind: 'stars', fen: '8/8/8/8/8/8/4P3/8 w - - 0 1', goal: trKey('Move the pawn to the star.'), stars: ['e4'], budget: 1, arrow: ['e2', 'e4'], hint: trKey('Follow the green arrow.'), praise: trKey('On its first move, a pawn may step one square or two.') },
      { id: 'a7.2', kind: 'stars', fen: '8/8/8/8/4P3/8/8/8 w - - 0 1', goal: trKey('Get the pawn to the star.'), stars: ['e6'], budget: 2, hint: trKey('After its first move, a pawn steps one square at a time.'), praise: trKey('One square at a time.') },
      { id: 'a7.3', kind: 'find', fen: '8/8/8/3pn3/4P3/8/8/8 w - - 0 1', goal: trKey('Capture the black pawn with your pawn.'), answers: ['e4d5'], praise: trKey('A pawn captures one square diagonally forward.') },
      {
        id: 'a7.4', kind: 'choice', fen: '8/8/8/4p3/4P3/8/8/8 w - - 0 1', goal: trKey('Can the pawn on e4 capture the pawn on e5?'), answer: 'no', verify: 'legal:e4e5',
        options: yesNo(trKey('No: a pawn captures only diagonally. Straight ahead, it is stuck.'), undefined), praise: trKey('Right: the pawns block each other.'),
      },
      {
        id: 'a7.5', kind: 'choice', fen: '8/8/8/3n4/4P3/8/8/8 w - - 0 1', goal: trKey('Can the pawn on e4 capture the knight on d5?'), answer: 'yes', verify: 'legal:e4d5',
        options: yesNo(undefined, trKey('Yes it can: d5 is one square diagonally forward.')), praise: trKey('Right: diagonally forward, it captures.'),
      },
      {
        id: 'a7.6', kind: 'choice', fen: '8/8/8/8/8/8/4P3/8 w - - 0 1', goal: trKey('Can the pawn on e2 go back to e1?'), answer: 'no', verify: 'legal:e2e1',
        options: yesNo(trKey('No: a pawn never moves backwards.'), undefined), praise: trKey('Right: pawns only go forward.'),
      },
      { id: 'a7.7', kind: 'stars', fen: '8/1P6/8/8/8/8/8/8 w - - 0 1', goal: trKey('Get the pawn to the last row.'), stars: ['b8'], budget: 1, praise: trKey('The pawn became a queen!') },
      { id: 'a7.8', kind: 'find', fen: '6nr/6P1/8/8/8/8/8/8 w - - 0 1', goal: trKey('Capture and become a queen in one move.'), answers: ['g7h8'], hint: trKey('The square in front is taken. Capture diagonally.'), praise: trKey('Captured, and promoted.') },
      {
        id: 'a7.9', kind: 'game', fen: '8/ppp5/8/8/8/8/1PPP4/8 w - - 0 1', goal: trKey('Get a pawn to the last row first.'), opponent: 'pawnWar', win: 'promote',
        rules: trKey('Pawns only, for both sides. The first pawn to reach the last row wins.'),
        hint: trKey('Count the steps: your pawn and theirs, who arrives first?'), praise: trKey('You won the pawn war!'), solution: ['d2d4', 'd4d5', 'c2c4', 'd5d6', 'd6d7', 'd7d8'],
      },
    ],
  },
  {
    id: 'a8',
    track: 'a',
    order: 8,
    title: trKey('Capturing and protecting'),
    intro: trKey('You capture a piece by moving onto its square. A piece nobody protects is a gift for the opponent.'),
    learned: trKey('Before you capture, check: is that piece protected? And before you move: can your piece be taken there?'),
    exercises: [
      {
        id: 'a8.1', kind: 'find', fen: '8/8/3n4/8/8/8/8/3R4 w - - 0 1', goal: trKey('Capture the black knight.'), answers: ['d1d6'], praise: trKey('Captured: the knight is off the board.'),
        refutes: { '*': { why: trKey('The knight on d6 is on the rook’s line. Capture it: move the rook onto its square.') } },
      },
      {
        id: 'a8.2', kind: 'find', fen: '8/1p6/n7/8/8/8/8/R6b w - - 0 1', goal: trKey('Capture a black piece without losing your rook.'), answers: ['a1h1'],
        hint: trKey('Two pieces can be captured. Which one does nobody protect?'),
        refutes: {
          a1a6: { reply: 'b7a6', why: trKey('The pawn from b7 took your rook: it protected the knight on a6. Look for a piece nobody protects.') },
          '*': { why: trKey('Two black pieces can be captured. Which one does nobody protect?') },
        },
        praise: trKey('Right: the bishop on h1 had no protection.'),
      },
      {
        id: 'a8.3', kind: 'avoid', fen: '8/8/8/4b3/8/1p4n1/8/R7 w - - 0 1', goal: trKey('The bishop attacks your rook. Move it to a safe square.'),
        hint: trKey('For each black piece, look at the squares it attacks.'),
        refutes: {
          a1a2: { reply: 'b3a2', why: trKey('The pawn from b3 took your rook on a2: a pawn captures diagonally forward. Pick a square no black piece attacks.') },
          a1f1: { reply: 'g3f1', why: trKey('The knight jumped from g3 and took your rook on f1. Pick a square no black piece attacks.') },
          a1h1: { reply: 'g3h1', why: trKey('The knight jumped from g3 and took your rook on h1. Pick a square no black piece attacks.') },
        },
        praise: trKey('Safe: no black piece attacks that square.'),
      },
      {
        id: 'a8.4', kind: 'find', fen: '4r3/8/8/8/4N3/8/8/R7 w - - 0 1', goal: trKey('The black rook attacks your knight. Protect the knight without moving it.'), only: 'r',
        answers: ['a1e1', 'a1a4'], hint: trKey('Put your rook where it guards the knight’s square.'),
        refutes: { '*': { reply: 'e8e4', why: trKey('The black rook took your knight: nothing protected it.'), fix: trKey('A rook on e1 or on a4 would guard it.') } },
        praise: trKey('Now if the black rook takes the knight, your rook takes back.'),
      },
      {
        id: 'a8.5', kind: 'pick', fen: '3r4/1p6/2n5/8/6b1/8/8/8 w - - 0 1', goal: trKey('Tap the black pieces that nobody protects.'), picks: ['b7', 'g4'],
        hint: trKey('A piece is protected when another piece of its color could take back on its square.'),
        pickGuard: { c6: 'b7', d8: 'c6' },
        pickWhy: {
          c6: trKey('The knight on c6 is protected: the pawn on b7 guards it.'),
          d8: trKey('The rook on d8 is protected: the knight on c6 guards it.'),
        },
        praise: trKey('The pawn on b7 and the bishop on g4: nobody protects them.'),
      },
      {
        id: 'a8.6', kind: 'pick', fen: 'b7/8/7r/5n2/3Q4/8/8/8 w - - 0 1', goal: trKey('Which black piece attacks your queen? Tap it.'), picks: ['f5'],
        pickWhy: {
          a8: trKey('The bishop on a8 does not reach d4: its diagonal passes next to it.'),
          h6: trKey('The rook on h6 does not reach d4: it is not on its row or its column.'),
        },
        praise: trKey('Right: the knight jumps from f5 to d4.'),
      },
      {
        id: 'a8.7', kind: 'game', fen: '6n1/2p2p2/8/8/8/8/2P2P2/R7 w - - 0 1', goal: trKey('Capture all the black pieces.'), opponent: 'battle',
        solution: ['a1f1', 'f1d1', 'd1d6', 'd6d5', 'd5f5', 'f5f6', 'f6f5', 'f2f3', 'f5g5', 'g5a5', 'a5f5', 'f5h5', 'h5h3', 'h3h7', 'h7e7', 'e7e2', 'e2c2', 'c2c3'],
        rules: trKey('Both sides move in turn. A piece nobody protects can be taken for free: keep yours protected.'),
        hint: trKey('Before each move: can the piece be taken where it goes?'), praise: trKey('You won the battle!'),
      },
    ],
  },
  {
    id: 'a9',
    track: 'a',
    order: 9,
    title: trKey('The king and check'),
    intro: trKey('The king moves one square, and may never stand where it can be captured.'),
    learned: trKey('The king steps one square. Check: the king is attacked. Your king may never stay in check.'),
    exercises: [
      { id: 'a9.1', kind: 'stars', fen: '8/8/8/8/3K4/8/8/8 w - - 0 1', goal: trKey('Move the king to the star.'), stars: ['e5'], budget: 1, arrow: ['d4', 'e5'], hint: trKey('Follow the green arrow.'), praise: trKey('The king steps one square, in any direction.') },
      { id: 'a9.2', kind: 'stars', fen: '8/8/8/8/8/8/8/4K3 w - - 0 1', goal: trKey('Collect all the stars.'), stars: ['f2', 'g3'], budget: 2, praise: trKey('Step by step.') },
      { id: 'a9.3', kind: 'find', fen: '4k3/8/8/8/8/8/8/R5K1 w - - 0 1', goal: trKey('Give check: attack the black king.'), answers: 'check', hint: trKey('Put the rook on a line with the king.'), praise: trKey('Check: the king is attacked.') },
      { id: 'a9.4', kind: 'find', fen: '4k3/8/8/8/4N3/8/8/6K1 w - - 0 1', goal: trKey('Give check with the knight.'), answers: 'check', only: 'n', hint: trKey('From where does an L reach the king?'), praise: trKey('A knight check: nothing can block it.') },
      {
        id: 'a9.5', kind: 'choice', fen: '4k3/8/8/1B6/8/8/8/6K1 b - - 0 1', goal: trKey('Is the black king in check?'), answer: 'check', verify: 'state',
        options: [{ id: 'check', label: trKey('Check') }, { id: 'none', label: trKey('No check'), why: trKey('Look at the bishop: its diagonal reaches the king.') }],
        praise: trKey('Right: the bishop attacks the king.'),
      },
      {
        id: 'a9.6', kind: 'choice', fen: '4k3/3p4/8/1B6/8/8/8/6K1 b - - 0 1', goal: trKey('Is the black king in check?'), answer: 'none', verify: 'state',
        options: [{ id: 'check', label: trKey('Check'), why: trKey('The pawn on d7 is in the way: the bishop does not reach the king.') }, { id: 'none', label: trKey('No check') }],
        praise: trKey('Right: the pawn blocks the bishop.'),
      },
      { id: 'a9.7', kind: 'find', fen: '7k/8/2p5/3n1n2/4K3/8/8/8 w - - 0 1', goal: trKey('Capture the black piece that nobody protects.'), answers: ['e4f5'], hint: trKey('The pawn on c6 protects one of the knights.'), praise: trKey('The king may capture, but only a piece that nobody protects.') },
    ],
  },
  {
    id: 'a10',
    track: 'a',
    order: 10,
    title: trKey('Getting out of check'),
    intro: trKey('Three ways out of check: move the king, block, or capture.'),
    learned: trKey('Out of check: move the king, block the line, or capture the piece that gives check.'),
    exercises: [
      { id: 'a10.1', kind: 'find', fen: '4r2k/8/8/8/2B5/8/8/4K3 w - - 0 1', goal: trKey('Your king is in check. Move the king out of it.'), answers: 'escape:move', hint: trKey('Step off the line of the rook.'), praise: trKey('Out of the rook’s line: out of check.') },
      { id: 'a10.2', kind: 'find', fen: '4r1k1/8/8/8/8/8/7R/4K3 w - - 0 1', goal: trKey('Your king is in check. Block it: put a piece between.'), answers: 'escape:block', hint: trKey('Which of your pieces can stand between the rook and the king?'), praise: trKey('Blocked: the rook no longer reaches the king.') },
      { id: 'a10.3', kind: 'find', fen: '7k/8/8/8/4q3/2N5/8/4K3 w - - 0 1', goal: trKey('Your king is in check. Capture the piece that gives check.'), answers: 'escape:capture', hint: trKey('The queen gives check. Who can capture it?'), praise: trKey('Captured: the check is gone, with the queen.') },
      { id: 'a10.4', kind: 'find', fen: '7k/8/8/8/8/3n4/8/4KB2 w - - 0 1', goal: trKey('Your king is in check. Get out of it, any way you like.'), answers: 'escape', hint: trKey('A knight check cannot be blocked: move the king, or capture the knight.'), praise: trKey('Out of check.') },
      { id: 'a10.5', kind: 'find', fen: '7k/8/8/8/1b6/8/1P6/1N2K3 w - - 0 1', goal: trKey('Your king is in check. Block it: put a piece between.'), answers: 'escape:block', hint: trKey('The bishop checks along a diagonal: stand on it.'), praise: trKey('Blocked on the diagonal.') },
      { id: 'a10.6', kind: 'find', fen: '7k/8/8/8/8/8/4r3/3BK3 w - - 0 1', goal: trKey('Your king is in check. Capture the piece that gives check.'), answers: 'escape:capture', praise: trKey('Captured: no more check.') },
      { id: 'a10.7', kind: 'find', fen: '3r3k/8/8/8/8/8/8/4K2r w - - 0 1', goal: trKey('Your king is in check. Move it to a safe square.'), answers: 'escape', hint: trKey('Not every square is safe: the other rook watches the d-column.'), praise: trKey('Out of check, and not into another one.') },
      // a block that does not lose the blocker: the knight next to the king (a queen on e5 was taken by the rook for nothing)
      { id: 'a10.8', kind: 'find', fen: '4r2k/8/8/8/8/8/8/4K1N1 w - - 0 1', goal: trKey('Your king is in check. Block it: put a piece between.'), answers: 'escape:block', hint: trKey('Which of your pieces can jump to e2, next to your king?'), praise: trKey('The knight blocks, and your king guards it: if the rook takes, your king takes back.') },
    ],
  },
  {
    id: 'a11',
    track: 'a',
    order: 11,
    title: trKey('Checkmate'),
    intro: trKey('Checkmate: a check with no way out. You won!'),
    learned: trKey('Checkmate: the king is in check and has no way out. That wins the game.'),
    exercises: [
      {
        id: 'a11.1', kind: 'choice', fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', goal: trKey('Black is in check. Is it checkmate?'), answer: 'mate', verify: 'state',
        options: [{ id: 'mate', label: trKey('Checkmate') }, { id: 'check', label: trKey('Only check'), why: trKey('Look for a way out: there is none. The pawns shut the king in, and the rook holds the row.') }],
        praise: trKey('Checkmate: no move gets the king out.'),
      },
      {
        id: 'a11.2', kind: 'choice', fen: 'R5k1/5pp1/7p/8/8/8/8/6K1 b - - 0 1', goal: trKey('Black is in check. Is it checkmate?'), answer: 'check', verify: 'state',
        options: [{ id: 'mate', label: trKey('Checkmate'), why: trKey('The king can step to h7: it is only check.') }, { id: 'check', label: trKey('Only check') }],
        praise: trKey('Right: the king escapes to h7.'),
      },
      { id: 'a11.3', kind: 'find', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', goal: trKey('Give checkmate in one move.'), answers: 'mate', hint: trKey('The king is shut in by its own pawns.'), praise: trKey('Back-rank mate: the king is shut in by its own pawns.') },
      { id: 'a11.4', kind: 'find', fen: '7k/Q7/6K1/8/8/8/8/8 w - - 0 1', goal: trKey('Give checkmate in one move.'), answers: 'mate', hint: trKey('Your king helps: it covers the squares next to it.'), praise: trKey('The queen and the king together: checkmate.') },
      { id: 'a11.5', kind: 'find', fen: '7k/8/6K1/8/8/8/8/1R6 w - - 0 1', goal: trKey('Give checkmate in one move.'), answers: 'mate', praise: trKey('The rook checks along the row, the king covers the rest.') },
      { id: 'a11.6', kind: 'find', fen: '6rk/6pp/8/4N3/8/8/8/6K1 w - - 0 1', goal: trKey('Give checkmate with the knight.'), answers: 'mate', hint: trKey('The king is surrounded by its own pieces.'), praise: trKey('Smothered mate: the king’s own pieces trap it.') },
    ],
  },
  {
    id: 'a12',
    track: 'a',
    order: 12,
    title: trKey('Stalemate'),
    intro: trKey('No legal move and no check: the game is a draw.'),
    learned: trKey('Stalemate: no legal move and no check. It is a draw, so when you are winning, leave the king a square.'),
    exercises: [
      {
        id: 'a12.1', kind: 'choice', fen: 'k7/8/1Q6/8/8/8/8/7K b - - 0 1', goal: trKey('Black to move. What is it?'), answer: 'stalemate', verify: 'state', options: STATES,
        praise: trKey('Stalemate: Black has no move, and is not in check. A draw.'),
      },
      {
        id: 'a12.2', kind: 'choice', fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', goal: trKey('Black to move. What is it?'), answer: 'mate', verify: 'state', options: STATES,
        praise: trKey('Checkmate: in check, and no way out.'),
      },
      {
        id: 'a12.3', kind: 'choice', fen: '1k6/8/Q7/8/8/8/8/7K b - - 0 1', goal: trKey('Black to move. What is it?'), answer: 'none', verify: 'state', options: STATES,
        praise: trKey('Neither: the king can still move.'),
      },
      { id: 'a12.4', kind: 'find', fen: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', goal: trKey('Checkmate, and watch out for stalemate.'), answers: 'mate', hint: trKey('Give check: a king in check is never stalemated.'), praise: trKey('Checkmate, not stalemate: you gave check.') },
      { id: 'a12.5', kind: 'find', fen: '7k/Q7/6K1/8/8/8/8/8 w - - 0 1', goal: trKey('Checkmate, and watch out for stalemate.'), answers: 'mate', praise: trKey('Checkmate.') },
    ],
  },
  {
    id: 'a13',
    track: 'a',
    order: 13,
    title: trKey('Castling'),
    intro: trKey('Once a game, the king moves two squares and the rook jumps over it.'),
    learned: trKey('Castling: once a game, if the king and the rook have not moved, nothing is between them, and the king is not in check and does not pass through an attacked square.'),
    exercises: [
      { id: 'a13.1', kind: 'find', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', goal: trKey('Castle: move the king two squares toward the rook.'), answers: 'castle', arrow: ['e1', 'g1'], hint: trKey('Follow the green arrow.'), praise: trKey('Castled: the king is safe in the corner, the rook comes to the middle.') },
      {
        id: 'a13.2', kind: 'choice', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', goal: trKey('Can White castle now?'), answer: 'yes', verify: 'legal:e1g1',
        options: yesNo(undefined, trKey('Yes: the king and the rook have not moved, nothing is between them, and nothing attacks the king’s way.')), praise: trKey('Right: the king and the rook have not moved, nothing is between them, and nothing attacks the king’s way.'),
      },
      {
        id: 'a13.3', kind: 'choice', fen: '4r1k1/8/8/8/8/8/8/4K2R w K - 0 1', goal: trKey('Can White castle now?'), answer: 'no', verify: 'legal:e1g1',
        options: yesNo(trKey('No: the king is in check, and you may not castle out of check.'), undefined), praise: trKey('Right: not out of check.'),
      },
      {
        id: 'a13.4', kind: 'choice', fen: '5rk1/8/8/8/8/8/8/4K2R w K - 0 1', goal: trKey('Can White castle now?'), answer: 'no', verify: 'legal:e1g1',
        options: yesNo(trKey('No: the king would pass f1, and the rook on f8 attacks it.'), undefined), praise: trKey('Right: not through an attacked square.'),
      },
      {
        id: 'a13.5', kind: 'choice', fen: '6k1/8/8/8/8/8/8/4K2R w - - 0 1', goal: trKey('The white king moved earlier and came back. Can White castle?'), answer: 'no', verify: 'legal:e1g1',
        options: yesNo(trKey('No: once the king has moved, it may never castle.'), undefined), praise: trKey('Right: a king that moved has lost castling.'),
      },
      { id: 'a13.6', kind: 'find', fen: '4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', goal: trKey('Castle on the long side, toward the rook on a1.'), answers: 'castle', praise: trKey('Long castling: the king goes to c1, the rook to d1.') },
    ],
  },
  {
    id: 'a14',
    track: 'a',
    order: 14,
    title: trKey('Mate with two rooks'),
    intro: trKey('Push the king to the edge, one row at a time.'),
    learned: trKey('Two rooks walk the king to the edge: one rook holds a row, the other checks on the next one.'),
    exercises: [
      {
        id: 'a14.1', kind: 'game', fen: '4k3/8/8/8/8/8/1R6/R6K w - - 0 1', goal: trKey('Checkmate with the two rooks.'), opponent: 'king', win: 'mate',
        rules: trKey('The black king runs. Push it to the edge with your rooks, one row at a time, then checkmate. Keep the rooks away from the king.'),
        hint: trKey('One rook holds the row in front of the king, the other gives check on the edge.'), praise: trKey('Checkmate with two rooks!'), solution: ['a1a7', 'b2b8'], budget: 2,
      },
      {
        id: 'a14.2', kind: 'game', fen: '8/8/8/4k3/8/8/1R6/R6K w - - 0 1', goal: trKey('Checkmate with the two rooks.'), opponent: 'king', win: 'mate',
        rules: trKey('The black king runs. Push it to the edge with your rooks, one row at a time, then checkmate. Keep the rooks away from the king.'),
        hint: trKey('Check on one row, then hold it with the other rook: the king steps back, row after row.'), praise: trKey('The staircase: row after row, and checkmate.'), solution: ['b2b5', 'a1a4', 'b5b3', 'a4a2', 'b3b1'], budget: 6,
      },
    ],
  },
  {
    id: 'a15',
    track: 'a',
    order: 15,
    title: trKey('En passant'),
    intro: trKey('A pawn that jumped two squares past yours may be captured, but only right away.'),
    learned: trKey('En passant: a pawn that jumps two squares past yours may be captured as if it moved one, but only on the next move.'),
    exercises: [
      { id: 'a15.1', kind: 'find', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', goal: trKey('The black pawn just jumped from d7 to d5. Capture it en passant.'), answers: 'enPassant', arrow: ['e5', 'd6'], hint: trKey('Follow the green arrow.'), praise: trKey('En passant: your pawn takes the pawn that jumped past it.') },
      {
        id: 'a15.2', kind: 'choice', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1', goal: trKey('The pawn on d5 jumped there a few moves ago. Can the pawn on e5 still take it en passant?'), answer: 'no', verify: 'legal:e5d6',
        options: yesNo(trKey('No: only on the very next move. Later, the chance is gone.'), undefined), praise: trKey('Right: en passant is now or never.'),
      },
      { id: 'a15.3', kind: 'find', fen: '4k3/8/8/4Pp2/8/8/8/4K3 w - f6 0 1', goal: trKey('The black pawn just jumped from f7 to f5. Capture it en passant.'), answers: 'enPassant', praise: trKey('En passant again, on the other side.') },
    ],
  },
  {
    id: 'a16',
    track: 'a',
    order: 16,
    title: trKey('Your first full game'),
    intro: trKey('A real game against a friendly opponent: hints and take-backs allowed.'),
    learned: trKey('You played a whole game. Every game teaches something: look at its moments, and play again.'),
    exercises: [
      {
        id: 'a16.1', kind: 'game', fen: START, goal: trKey('Play a whole game against the bot.'), opponent: 'bot', win: 'finish',
        rules: trKey('A whole game against a friendly bot. Stuck? Ask for a hint, see what the bot threatens, or take back a move.'),
      },
    ],
  },
  {
    id: 'a17',
    track: 'a',
    order: 17,
    bonus: true,
    title: trKey('Mate with the queen'),
    intro: trKey('The mate that happens most in real games: the queen pushes the king to the edge, and your king helps.'),
    learned: trKey('The queen cuts the king off, a knight’s jump away; your king comes close; the queen mates next to the king, protected. Watch out for stalemate.'),
    exercises: [
      { id: 'a17.1', kind: 'find', fen: '7k/8/6K1/8/8/8/8/1Q6 w - - 0 1', goal: trKey('Checkmate with the queen.'), answers: 'mate', hint: trKey('Check along the back row: your king covers the squares in front.'), praise: trKey('Mate on the edge: the queen gives check, your king covers the rest.') },
      { id: 'a17.2', kind: 'find', fen: '4k3/8/4K3/8/8/8/8/7Q w - - 0 1', goal: trKey('Checkmate with the queen.'), answers: 'mate', praise: trKey('The same picture: the kings face to face, the queen on the edge.') },
      {
        id: 'a17.3', kind: 'find', fen: '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', goal: trKey('Checkmate, and careful: one queen move here is stalemate.'), answers: 'mate',
        refutes: { g1g6: { why: trKey('Stalemate! The king has no move and is not in check: a draw. Leave it a square.') } },
        hint: trKey('Mate next to the king, where your king protects the queen.'), praise: trKey('Mate, not stalemate: the queen is protected by your king.'),
      },
      {
        id: 'a17.4', kind: 'game', fen: '6k1/8/8/8/8/8/5K2/3Q4 w - - 0 1', goal: trKey('Checkmate the king with the queen.'), opponent: 'king', win: 'mate', budget: 8,
        solution: ['d1d7', 'f2f3', 'f3g4', 'g4h5', 'h5g6', 'd7d8'],
        rules: trKey('The king runs from you. Push it to the edge with the queen, bring your king, and mate. No stalemate!'),
        hint: trKey('Keep the queen a knight’s jump from the king, and bring your king next to it.'), praise: trKey('Checkmate with the queen!'),
      },
      {
        id: 'a17.5', kind: 'game', fen: '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1', goal: trKey('From the middle of the board: checkmate with the queen.'), opponent: 'king', win: 'mate', budget: 9,
        solution: ['a1f6', 'f6d6', 'd6d4', 'd4g4', 'e1f1', 'g4h5'],
        hint: trKey('Keep the queen a knight’s jump from the king: its box gets smaller with every move.'), praise: trKey('From the middle to the edge, and mate.'),
      },
    ],
  },
  {
    id: 'b1',
    track: 'b',
    order: 1,
    title: LINKED_TITLES.b1,
    intro: trKey('Before every move, ask: can the piece be taken where it goes? Count who attacks it and who protects it.'),
    learned: trKey('A piece is safe when it has as many protectors as attackers, and no cheaper piece attacks it. Look before every move.'),
    exercises: [
      {
        id: 'b1.1', kind: 'pick', fen: '6k1/8/8/8/5B2/2N5/1P3PP1/R5K1 w - - 0 1', goal: trKey('Tap your pieces that nobody protects.'), picks: ['a1', 'b2', 'f4'], pickBy: 'unprotected',
        pickWrong: trKey('That one is protected: look for a piece of yours that guards it.'), hint: trKey('For each piece, ask: if it were taken, could I take back?'), praise: trKey('Right: those three have no protector.'),
        pickWhy: {
          c3: trKey('The knight on c3 is protected: the pawn on b2 guards it.'),
          f2: trKey('The pawn on f2 is protected: your king on g1 guards it.'),
          g2: trKey('The pawn on g2 is protected: your king on g1 guards it.'),
        },
      },
      {
        id: 'b1.2', kind: 'choice', fen: '3r2k1/8/1b6/8/3N4/2P5/8/6K1 w - - 0 1', goal: trKey('The rook and the bishop attack your knight, and one pawn protects it. Is the knight safe?'), answer: 'no', attacks: [['d8', 'd4'], ['b6', 'd4']], guards: [['c3', 'd4']],
        options: yesNo(trKey('No: two attackers, one protector. Black takes, you take back, Black takes again: the knight is lost.'), undefined), praise: trKey('Right: two attackers, one protector. It is not safe.'),
      },
      {
        id: 'b1.3', kind: 'choice', fen: '3r2k1/8/8/8/3N4/2P5/8/6K1 w - - 0 1', goal: trKey('Now only the rook attacks your knight, and the pawn protects it. Can Black win it?'), answer: 'no', attacks: [['d8', 'd4']], guards: [['c3', 'd4']],
        options: yesNo(trKey('No: if the rook takes, your pawn takes back. A rook for a knight is a bad trade for Black.'), undefined), praise: trKey('Right: the rook (5) would be lost for a knight (3).'),
      },
      { id: 'b1.4', kind: 'find', fen: '6k1/1b6/5n2/3p4/4Q3/8/5PPP/6K1 w - - 0 1', goal: trKey('The pawn and the knight attack your queen. Move it to a safe square.'), answers: 'safe', only: 'q', hint: trKey('A square that no black piece attacks.'), praise: trKey('The queen is safe.') },
      { id: 'b1.5', kind: 'find', fen: '2r3k1/5pp1/7p/8/8/2B5/5PPP/R5K1 w - - 0 1', goal: trKey('The rook attacks your bishop. Save it: move it away, or protect it.'), answers: 'safe', hint: trKey('Your rook can protect it too.'), praise: trKey('Saved.') },
      ...puzzles('b1', 'hanging', 0, 5),
    ],
  },
  {
    id: 'b2',
    track: 'b',
    order: 2,
    title: LINKED_TITLES.b2,
    intro: trKey('Pawn 1, knight 3, bishop 3, rook 5, queen 9. Take when you win more than you give.'),
    learned: trKey('Pawn 1, knight 3, bishop 3, rook 5, queen 9. Before taking, ask what you give back.'),
    exercises: [
      {
        id: 'b2.1', kind: 'choice', fen: '8/8/8/3n4/8/8/3R4/8 w - - 0 1', goal: trKey('Which is worth more?'), answer: 'a',
        options: WHICH(trKey('The rook'), trKey('The knight'), trKey('The same'), { b: trKey('The rook is worth 5, the knight 3.'), c: trKey('The rook is worth 5, the knight 3.') }), praise: trKey('Right: rook 5, knight 3.'),
      },
      {
        id: 'b2.2', kind: 'choice', fen: '8/8/8/3n4/8/8/3B4/8 w - - 0 1', goal: trKey('Your bishop or the black knight: which is worth more?'), answer: 'c',
        options: WHICH(trKey('The bishop'), trKey('The knight'), trKey('The same'), { a: trKey('They are worth about the same: 3 each.'), b: trKey('They are worth about the same: 3 each.') }), praise: trKey('Right: 3 each.'),
      },
      {
        id: 'b2.3', kind: 'choice', fen: '6k1/8/2p5/3p4/8/8/8/3R2K1 w - - 0 1', goal: trKey('Your rook can take the pawn on d5, but a pawn protects it. Take it?'), answer: 'no',
        options: yesNo(trKey('No: the pawn takes your rook back. A rook (5) for a pawn (1).'), undefined), praise: trKey('Right: you do not give a rook (5) for a pawn (1).'),
      },
      {
        id: 'b2.4', kind: 'find', fen: '4k3/2p5/3n4/8/8/8/K7/3R3b w - - 0 1', goal: trKey('Your rook can take two pieces. Take the one that wins material.'), answers: ['d1h1'],
        refutes: { d1d6: { reply: 'c7d6', why: trKey('The pawn takes back: your rook (5) for a knight (3).'), fix: trKey('The bishop on h1 has no protector.') } },
        hint: trKey('Which of the two has no protector?'), praise: trKey('A free bishop.'),
      },
      { id: 'b2.5', kind: 'find', fen: '6k1/5p2/4r3/8/8/1B6/8/6K1 w - - 0 1', goal: trKey('A pawn protects the black rook. Is taking it with the bishop worth it? If it is, take it.'), answers: ['b3e6'], hint: trKey('Count: what do you give, what do you get?'), praise: trKey('A bishop (3) for a rook (5): a good trade.') },
      ...puzzles('b2', 'hanging', 5, 5),
    ],
  },
  {
    id: 'b3',
    track: 'b',
    order: 3,
    title: trKey('Opening principles'),
    intro: trKey('A good start: pawns to the center, knights and bishops out, castle, and the queen home for now.'),
    learned: trKey('In the opening: the center, your knights and bishops out, castling, and each piece once before any piece twice.'),
    exercises: [
      {
        id: 'b3.1', kind: 'choice', fen: START, goal: trKey('The first move of the game. Which is best?'), answer: 'b',
        options: WHICH('a2–a4', 'e2–e4', trKey('Knight g1–h3'), { a: trKey('A pawn on the side does little: a center pawn opens the way for the queen and the bishop.'), c: trKey('A knight on the edge reaches fewer squares.') }),
        praise: trKey('A pawn in the center: it opens the way for the bishop and the queen.'),
      },
      {
        id: 'b3.2', kind: 'choice', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', goal: trKey('Which piece should come out now?'), answer: 'c',
        options: WHICH(trKey('Queen d1–h5'), 'h2–h4', trKey('Knight g1–f3'), { a: trKey('The queen comes out early and gets chased by the pieces Black brings out.'), b: trKey('A pawn on the side does little: bring out a piece.') }),
        praise: trKey('A knight out, and it attacks the pawn on e5.'),
      },
      {
        id: 'b3.3', kind: 'choice', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', goal: trKey('What now?'), answer: 'b',
        options: WHICH(trKey('Knight f3–g5'), trKey('Castle'), 'a2–a3', { a: trKey('The same piece twice: first bring out the others, and castle.'), c: trKey('A pawn on the side: castling keeps your king safe first.') }),
        praise: trKey('Castled: the king is safe, and the rook comes to the middle.'),
      },
      {
        id: 'b3.4', kind: 'pick', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 3 3', goal: trKey('Tap White’s knights and bishops that are still at home.'), picks: ['b1', 'c1'], pickBy: 'undeveloped',
        pickWrong: trKey('That piece is already out (or it is not a knight or a bishop).'), praise: trKey('Those two come out next.'),
        pickWhy: {
          c4: trKey('The bishop on c4 is out already: it left its first square.'),
          f3: trKey('The knight on f3 is out already: it left its first square.'),
          d1: trKey('That is the queen: the question is about knights and bishops.'),
          e1: trKey('That is the king: the question is about knights and bishops.'),
          a1: trKey('That is a rook: the question is about knights and bishops.'),
          h1: trKey('That is a rook: the question is about knights and bishops.'),
        },
      },
      {
        id: 'b3.5', kind: 'choice', fen: '4k3/8/8/8/8/8/8/4K1N1 w - - 0 1', goal: trKey('Where does the knight do more: on f3 or on h3?'), answer: 'b',
        options: WHICH('h3', 'f3', trKey('The same'), { a: trKey('On the edge it reaches 4 squares; on f3, 8.'), c: trKey('On the edge it reaches 4 squares; on f3, 8.') }),
        praise: trKey('“A knight on the rim is dim”: in the middle it reaches more.'),
      },
      {
        id: 'b3.6', kind: 'game', fen: START, goal: trKey('Play the first 10 moves against the bot, by the principles.'), opponent: 'bot', win: 'opening',
        rules: trKey('Ten moves against the bot. After each move, a word on the principles: the center, knights and bishops out, castling.'),
      },
    ],
  },
  {
    id: 'b4',
    track: 'b',
    order: 4,
    title: LINKED_TITLES.b4,
    intro: trKey('Before every move, look first for checks, captures and threats, yours and your opponent’s.'),
    learned: trKey('Checks, captures, threats: look for them before every move, for both sides.'),
    exercises: [
      {
        id: 'b4.1', kind: 'pick', fen: '4k3/8/8/8/4N3/8/5PPP/R1B3K1 w - - 0 1', goal: trKey('Tap every piece of yours that can give check.'), picks: ['a1', 'e4'], pickBy: 'checkers',
        pickWrong: trKey('That piece cannot reach a square that attacks the king.'), hint: trKey('Look at the lines and the jumps that lead to the king.'), praise: trKey('Right: the rook and the knight can check.'),
      },
      {
        id: 'b4.2', kind: 'pick', fen: '6k1/1p3ppp/r7/3nb3/2B5/5N2/5PPP/3R2K1 w - - 0 1', goal: trKey('Tap every black piece you can capture.'), picks: ['a6', 'd5', 'e5'], pickBy: 'captures',
        pickWrong: trKey('None of your pieces reaches that one.'), hint: trKey('Go over your pieces one by one: what does each attack?'), praise: trKey('Three captures. Now you can choose the best one.'),
      },
      {
        id: 'b4.3', kind: 'pick', fen: '6k1/5ppp/8/8/1b6/8/5PPP/4R1K1 w - - 0 1', goal: trKey('Black just moved the bishop to b4. What does it threaten? Tap your piece in danger.'), picks: ['e1'], pickBy: 'hanging',
        pickWrong: trKey('The bishop does not reach it. Follow the bishop’s diagonals.'), praise: trKey('Right: the rook on e1, and nothing protects it.'),
      },
      { id: 'b4.4', kind: 'find', fen: '3b3k/6pp/8/8/8/8/6PP/3R2K1 w - - 0 1', goal: trKey('Find the capture that is also a check.'), answers: ['d1d8'], hint: trKey('Which black piece stands on the king’s row?'), refutes: { '*': { why: trKey('That move captures nothing. Only one black piece can be captured: is it on the king’s row?') } }, praise: trKey('A capture with check, and even checkmate!') },
      ...puzzles('b4', 'mate1', 0, 4),
    ],
  },
  {
    id: 'b5',
    track: 'b',
    order: 5,
    title: LINKED_TITLES.b5,
    intro: trKey('A king behind its own pawns can be mated on its back row. Give your own king a window.'),
    learned: trKey('A king shut in by its own pawns can be mated on its back row: give yours a window (a pawn moved in front of it).'),
    exercises: [
      { id: 'b5.1', kind: 'find', fen: '6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1', goal: trKey('Give checkmate on the back row.'), answers: 'mate', arrow: ['e1', 'e8'], hint: trKey('Follow the green arrow.'), praise: trKey('The pawns shut their own king in.') },
      { id: 'b5.2', kind: 'find', fen: 'r5k1/5ppp/8/7N/8/8/5PPP/6K1 w - - 0 1', goal: trKey('Black threatens mate on your back row. Stop it.'), answers: 'safe', hint: trKey('Give your king a window: move a pawn in front of it.'), praise: trKey('Mate stopped.') },
      ...puzzles('b5', 'backRank', 0, 3),
      ...puzzles('b5', 'mate2', 0, 3),
    ],
  },
  {
    id: 'b6',
    track: 'b',
    order: 6,
    title: LINKED_TITLES.b6,
    intro: trKey('First ask: what does my opponent want? Then stop it: move away, protect, or block.'),
    learned: trKey('After every move of your opponent, ask what it threatens. Then move away, protect, or block.'),
    exercises: [
      { id: 'b6.1', kind: 'find', fen: '6k1/5ppp/8/3p4/4N3/8/5PPP/6K1 w - - 0 1', goal: trKey('The pawn attacks your knight. Save it.'), answers: 'safe', hint: trKey('A square that no black piece attacks.'), praise: trKey('Saved.') },
      { id: 'b6.2', kind: 'find', fen: '6k1/1b3ppp/8/6q1/8/8/5PPP/3R2K1 w - - 0 1', goal: trKey('Black threatens mate. Stop it.'), answers: 'safe', also: ['f2f3'], hint: trKey('The queen and the bishop both aim at g2.'), praise: trKey('Mate stopped.') },
      ...puzzles('b6', 'defense', 0, 5),
    ],
  },
  {
    id: 'b7',
    track: 'b',
    order: 7,
    title: LINKED_TITLES.b7,
    intro: trKey('One move that attacks two things at once: your opponent can save only one.'),
    learned: trKey('A double attack: one move attacks two things, and only one can be saved. Look for checks that also attack.'),
    exercises: [
      { id: 'b7.1', kind: 'find', fen: '6k1/8/8/r7/8/8/8/3Q2K1 w - - 0 1', goal: trKey('Check the king and attack the rook, with one queen move.'), answers: ['d1d8'], hint: trKey('A check from the back row also looks along the diagonal.'), praise: trKey('Check, and the rook is attacked: the king moves, the rook falls.') },
      { id: 'b7.2', kind: 'find', fen: '6k1/8/2n1r3/8/3P4/8/5PPP/3Q2K1 w - - 0 1', goal: trKey('One pawn move attacks two black pieces. Find it.'), answers: ['d4d5'], hint: trKey('A pawn attacks the two squares diagonally in front of it.'), praise: trKey('A pawn fork: the knight or the rook is lost.') },
      { id: 'b7.3', kind: 'find', fen: '6k1/8/1b4n1/8/8/8/8/3R3K w - - 0 1', goal: trKey('Put your rook where it attacks both black pieces.'), answers: ['d1d6'], hint: trKey('Both stand on the same row.'), praise: trKey('Both are attacked, and Black can save only one.') },
      ...puzzles('b7', 'fork', 0, 5),
    ],
  },
  {
    id: 'b8',
    track: 'b',
    order: 8,
    title: LINKED_TITLES.b8,
    intro: trKey('The knight’s favorite trick: it jumps to a square that attacks two pieces, and nobody can block a knight.'),
    learned: trKey('A knight fork: a jump that attacks two pieces at once. Look where the knight can attack the king and the queen.'),
    exercises: [
      { id: 'b8.1', kind: 'find', fen: '3q3k/8/8/4N3/8/8/8/6K1 w - - 0 1', goal: trKey('Fork the king and the queen with your knight.'), answers: ['e5f7'], hint: trKey('Which square does the knight attack both from?'), praise: trKey('Check, and the queen is attacked: a royal fork.') },
      { id: 'b8.2', kind: 'find', fen: '5rk1/5ppp/1b6/4N3/8/6P1/PP3PKP/8 w - - 0 1', goal: trKey('Jump to a square that attacks the rook and the bishop.'), answers: ['e5d7'], hint: trKey('From there it attacks b6 and f8.'), praise: trKey('Both attacked: one of them is yours.') },
      ...puzzles('b8', 'knightFork', 0, 5),
    ],
  },
  {
    id: 'b9',
    track: 'b',
    order: 9,
    title: LINKED_TITLES.b9,
    intro: trKey('A pin: a piece cannot move without exposing a bigger one behind it. A skewer: the big one is in front, and when it moves, the one behind is lost.'),
    learned: trKey('A pin: the piece in front cannot move. A skewer: the big piece moves away, and the one behind it is lost.'),
    exercises: [
      {
        id: 'b9.1', kind: 'pick', fen: 'r3k2r/p7/2n5/1B6/8/8/8/6K1 w - - 0 1', goal: trKey('Which black piece is pinned? Tap it.'), picks: ['c6'], pickBy: 'pinned',
        pickWrong: trKey('That one can move. Look along the bishop’s diagonal to the king.'), praise: trKey('The knight cannot move: its king is behind it.'),
      },
      { id: 'b9.2', kind: 'find', fen: '8/8/8/8/q3k3/8/8/6KR w - - 0 1', goal: trKey('Skewer the king and the queen with your rook.'), answers: ['h1h4'], hint: trKey('The king and the queen stand on the same row.'), praise: trKey('Check: the king moves away, and the queen behind it is lost.'), refutes: { '*': { why: trKey('No check, so nothing is skewered: Black simply moves the queen away.'), fix: trKey('The king and the queen stand on the same row: check the king along it.') } } },
      ...puzzles('b9', 'pin', 0, 3),
      ...puzzles('b9', 'skewer', 0, 3),
    ],
  },
  {
    id: 'b10',
    track: 'b',
    order: 10,
    title: trKey('Discovered attacks'),
    intro: trKey('Move one piece out of the way, and the piece behind it attacks. Two threats in one move.'),
    learned: trKey('A discovered attack: one piece moves away, the one behind it attacks, and the piece that moved attacks too.'),
    exercises: [
      { id: 'b10.1', kind: 'find', fen: 'q3k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1', goal: trKey('Move the bishop: the rook gives check. Win the queen.'), answers: ['e4a8', 'e4b7', 'e4c6', 'e4d5', 'e4f3', 'e4g2', 'e4h1'], hint: trKey('Any bishop move gives check. Which one also attacks the queen?'), praise: trKey('A discovered check: Black must answer the check, and the queen is lost.') },
      ...puzzles('b10', 'discovered', 0, 3),
      ...puzzles('b10', 'deflection', 0, 3),
    ],
  },
  {
    id: 'b11',
    track: 'b',
    order: 11,
    title: trKey('Saving a draw'),
    intro: trKey('Losing is not lost yet: a check that never ends, or a stalemate, saves a draw.'),
    learned: trKey('Losing? Look for a check that never ends, or a stalemate. Winning? Leave the king a square.'),
    exercises: [
      {
        id: 'b11.1', kind: 'choice', fen: '7k/8/8/8/8/7p/5q1P/7K w - - 0 1', goal: trKey('White to move, far behind. What is it?'), answer: 'stalemate', verify: 'state', options: STATES,
        praise: trKey('Stalemate: White has no move and is not in check. Black threw the win away.'),
      },
      {
        id: 'b11.2', kind: 'line', fen: '6k1/6p1/8/8/8/8/qr4PP/4Q2K w - - 0 1', goal: trKey('Black is ahead. Save a draw: check, and check again.'), line: ['e1e8', 'g8h7', 'e8h5', 'h7g8', 'h5e8'],
        hint: trKey('Check from e8, then from h5: the king has nowhere to hide.'), praise: trKey('Check forever: a draw.'),
        refutes: {
          e8e4: { why: trKey('After a check from e4 the king gets out to h6. A check from h5 sends it back.') },
          '*': { why: trKey('That is not a check: Black gets a free move, and Black is far ahead. Give check, every move.') },
        },
      },
      {
        id: 'b11.3', kind: 'choice', fen: '6k1/6p1/8/8/8/8/qr4PP/4Q2K w - - 0 1', goal: trKey('You give check again and again, and Black cannot escape it. What is the game?'), answer: 'b',
        options: WHICH(trKey('A win for Black'), trKey('A draw'), trKey('A win for White'), { a: trKey('Black is ahead, but cannot escape the checks: a draw.'), c: trKey('White does not mate: the checks only save a draw.') }),
        praise: trKey('A draw by perpetual check.'),
      },
    ],
  },
  {
    id: 'b12',
    track: 'b',
    order: 12,
    title: trKey('Rook mate and pawn endings'),
    intro: trKey('The last steps: mate with one rook, and two pawn-ending ideas, the square of the pawn and the opposition.'),
    learned: trKey('A rook mates on the edge, with your king in front of the other. A king catches a pawn inside its square. Kings face to face: the one not to move has the opposition.'),
    exercises: [
      { id: 'b12.1', kind: 'find', fen: '6k1/8/6K1/8/8/8/8/R7 w - - 0 1', goal: trKey('Checkmate with the rook.'), answers: 'mate', hint: trKey('Your king covers the row in front of the black king.'), praise: trKey('Mate with one rook: the king on the edge, yours in front of it.') },
      { id: 'b12.2', kind: 'find', fen: '3k4/8/3K4/8/8/8/8/7R w - - 0 1', goal: trKey('Checkmate with the rook.'), answers: 'mate', praise: trKey('The same picture: mate.') },
      {
        id: 'b12.3', kind: 'choice', fen: '8/8/8/1P3k2/8/8/8/6K1 w - - 0 1', goal: trKey('White to move. Can the black king catch the pawn on b5?'), answer: 'no',
        options: yesNo(trKey('No: draw a square from the pawn to its last row (b5 to e8). The king is outside it, so it is too late.'), undefined),
        praise: trKey('Right: the king is outside the square of the pawn.'),
      },
      { id: 'b12.4', kind: 'find', fen: '8/8/8/4k3/8/3K4/4P3/8 w - - 0 1', goal: trKey('Take the opposition: put your king opposite the black king, one square between.'), answers: ['d3e3'], hint: trKey('The same column as the black king.'), praise: trKey('Opposition: now Black must give way.'),
        refutes: {
          e2e3: { why: trKey('That moves the pawn. Here the king goes first: the pawn follows it.') },
          e2e4: { why: trKey('That moves the pawn. Here the king goes first: the pawn follows it.') },
          '*': { why: trKey('The kings are not opposite yet. Opposite means: on one column, with one empty square between them.') },
        },
      },
      {
        id: 'b12.5', kind: 'game', fen: '8/3k4/8/8/3K4/8/8/7R w - - 0 1', goal: trKey('Checkmate with the rook.'), opponent: 'king', win: 'mate', budget: 7,
        solution: ['h1h6', 'd4c5', 'h6h7', 'c5c6', 'h7h8'],
        rules: trKey('The king runs from you. Cut it off with the rook, bring your king opposite it, and check on the edge.'),
        hint: trKey('When the kings face each other, a rook check on the edge is mate.'), praise: trKey('Checkmate with one rook!'),
      },
      {
        id: 'b12.6', kind: 'game', fen: '8/8/8/4k3/8/4K3/4P3/8 w - - 0 1', goal: trKey('Bring your pawn to the last row.'), opponent: 'king', win: 'promote', budget: 10,
        solution: ['e3f3', 'f3f4', 'f4f5', 'e2e4', 'e4e5', 'e5e6', 'e6e7', 'e7e8'],
        rules: trKey('Walk your king in front of the pawn, keep the pawn protected, and make it a queen.'),
        hint: trKey('The king goes first, the pawn follows. An unprotected pawn is taken.'), praise: trKey('A new queen: the king led the way.'),
      },
    ],
  },
];

/**
 * The placement test ("I know the rules", the welcome screen): six positions, one answer each, no hint. Each one is
 * the skill of a lesson (`lessonOf`); the first lesson missed is where to start (Placement.tsx).
 */
export const PLACEMENT: Lesson = {
  id: 'p',
  track: 'p',
  order: 0,
  title: trKey('Placement test'),
  intro: trKey('Six positions, one answer each, no hints. Then we suggest where to start.'),
  exercises: [
    {
      id: 'p1', kind: 'pick', fen: '6k1/5ppp/8/8/6b1/8/8/4K3 w - - 0 1', goal: trKey('Tap the black piece that nobody protects.'), picks: ['g4'], pickOne: true,
      pickWrong: trKey('The black king protects it.'), pickWhy: { g8: trKey('A king is never taken. Look at the other black pieces.') },
    },
    { id: 'p2', kind: 'find', fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', goal: trKey('Give checkmate in one move.'), answers: 'mate' },
    { id: 'p3', kind: 'find', fen: '4k3/8/8/8/8/5n2/8/R3K2R w KQ - 0 1', goal: trKey('Your king is in check. Get out of it.'), answers: 'escape' },
    { id: 'p4', kind: 'choice', fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', goal: trKey('Black to move. What is it?'), answer: 'stalemate', verify: 'state', options: STATES },
    {
      id: 'p5', kind: 'choice', fen: '4k3/8/8/8/2b5/8/8/4K2R w K - 0 1', goal: trKey('Can White castle now?'), answer: 'no', verify: 'legal:e1g1',
      options: yesNo(trKey('No: the king would pass f1, and the bishop on c4 attacks it.'), undefined),
    },
    { id: 'p6', kind: 'find', fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', goal: trKey('Win the black rook.'), answers: ['b5c7'] },
  ],
};

/** The lesson each placement position is about. */
export const PLACEMENT_LESSON: Record<string, string> = { p1: 'a8', p2: 'a11', p3: 'a10', p4: 'a12', p5: 'a13', p6: 'b8' };

/**
 * Where to start, from the placement test's answers: the first lesson whose position was missed (track A first); none
 * missed, the openings (or the first full game).
 */
export function placementStart(right: boolean[]): { lesson: string; openings: boolean } {
  const missed = PLACEMENT.exercises.filter((_, i) => !right[i]).map((e) => PLACEMENT_LESSON[e.id]);
  const first = LESSONS.filter((l) => missed.includes(l.id)).sort((a, b) => a.track.localeCompare(b.track) || a.order - b.order)[0];
  return { lesson: first?.id ?? 'a16', openings: !missed.length };
}
