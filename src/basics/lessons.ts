// The lessons of Basics (preview, stage y0 of the plan: two sample lessons to settle the style). Data only: every text is an English
// text of the dictionary (trKey), shown with tr(). Positions are FEN, White to move, often without kings.
//
// Style (notes: the stage plan): one sentence per screen; one new term per lesson; after a mistake the opponent's
// answer is played on the board, then one sentence "what happened — why — what to do", then the same position again.

import { trKey } from '../i18n.ts';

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
  kind: 'stars' | 'find' | 'avoid' | 'pick' | 'choice' | 'game';
  fen: string;
  goal: string;
  hint?: string;
  stars?: string[];
  captureAll?: boolean;
  budget?: number; // moves for three stars (stars, game)
  arrow?: [string, string]; // a worked example: the way, drawn
  only?: string; // the one kind of piece moved in this exercise ('r')
  answers?: string[] | Rule; // moves as 'a1h1', or a rule
  refutes?: Record<string, { reply?: string; why: string; fix?: string }>; // fix: said after a second mistake only
  picks?: string[];
  pickSquares?: true; // the picks are squares (empty ones too); a wrong one is named
  pickOne?: true; // any one of the picks answers
  pickWrong?: string; // said for a wrong pick that has no pickWhy
  pickWhy?: Record<string, string>;
  pickGuard?: Record<string, string>; // a wrong pick -> the square of the piece that guards it (drawn as an arrow)
  options?: { id: string; label: string; why?: string }[]; // choice: the buttons; why: said when that wrong one is picked
  answer?: string; // choice: the right option
  verify?: string; // choice, for check-basics: 'legal:e2e4' (yes / no) or 'state' (mate / stalemate / check / none)
  opponent?: 'pawns' | 'battle' | 'pawnWar' | 'king';
  win?: 'captureAll' | 'mate' | 'promote'; // game: how it is won (captureAll by default)
  solution?: string[]; // game: a winning line against the opponent (checked by check-basics, played by the QA)
  rules?: string; // a mini-game's rules, on its first card
  showAfter?: [string, string][]; // arrows shown once it is solved (the other way)
  praise?: string; // said when solved
};

/** A rule for the right answers of a `find`: chess.js decides if a move meets it. */
export type Rule = 'check' | 'mate' | 'escape' | 'escape:move' | 'escape:block' | 'escape:capture' | 'castle' | 'enPassant';

export type Lesson = {
  id: string; // stable: the progress is kept by the ids of the exercises (scripts/basics-ids.json)
  track: 'a' | 'b'; // a: from zero to the first game; b: getting better (400-1000)
  order: number; // its number in the track
  title: string;
  intro: string;
  learned?: string; // said when it is done
  exercises: Exercise[];
  soon?: true; // on the map, not built yet
};

/** A lesson on the map that is not built yet. */
const soon = (id: string, order: number, title: string, intro: string): Lesson => ({ id, track: id[0] as 'a' | 'b', order, title, intro, exercises: [], soon: true });

const STAR_GOAL = trKey('Move the rook to the star.');

export const LESSONS: Lesson[] = [
  soon('a1', 1, trKey('The goal and the board'), trKey('The goal: checkmate the opponent’s king. White moves first, and each side moves one piece in turn.')),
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
      { id: 'a2.9', kind: 'stars', fen: '4p3/8/8/p3p3/8/8/8/R7 w - - 0 1', goal: trKey('Capture all the black pawns.'), stars: [], captureAll: true, budget: 3, hint: trKey('Start with the pawn on the rook’s line.'), praise: trKey('Three captures in a row.') },
      { id: 'a2.10', kind: 'game', fen: '8/ppp5/8/8/8/8/8/7R w - - 0 1', goal: trKey('Capture all the pawns.'), opponent: 'pawns',
        solution: ['h1h5', 'h5h2', 'h2g2', 'g2f2', 'f2f5', 'f5a5', 'a5a2', 'a2a7', 'a7c7', 'c7b7', 'b7b2'],
        rules: trKey('The black pawns move too, one step at a time, toward your side. Capture them all before one of them reaches the last row.'), hint: trKey('Pawns capture diagonally. Stay away from the squares in front of them, to the side.'), praise: trKey('You won the first mini-game!') },
    ],
  },
  soon('a3', 3, trKey('The bishop'), trKey('The bishop moves diagonally, and always stays on squares of one color.')),
  soon('a4', 4, trKey('The queen'), trKey('The queen moves like a rook and a bishop together: the strongest piece.')),
  soon('a5', 5, trKey('The knight'), trKey('The knight jumps in an L shape, and can jump over pieces.')),
  soon('a6', 6, trKey('All the pieces together'), trKey('A mixed review: every piece you have learned, in turn.')),
  soon('a7', 7, trKey('The pawn'), trKey('The pawn steps forward, captures diagonally, and at the end of the board becomes another piece.')),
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
  soon('a9', 9, trKey('The king and check'), trKey('The king moves one square, and may never stand where it can be captured.')),
  soon('a10', 10, trKey('Getting out of check'), trKey('Three ways out of check: move the king, block, or capture.')),
  soon('a11', 11, trKey('Checkmate'), trKey('Checkmate: a check with no way out. You won!')),
  soon('a12', 12, trKey('Stalemate'), trKey('No legal move and no check: the game is a draw.')),
  soon('a13', 13, trKey('Castling'), trKey('Once a game, the king moves two squares and the rook jumps over it.')),
  soon('a14', 14, trKey('Mate with two rooks'), trKey('Push the king to the edge, one row at a time.')),
  soon('a15', 15, trKey('En passant'), trKey('A pawn that jumped two squares past yours may be captured, but only right away.')),
  soon('a16', 16, trKey('Your first full game'), trKey('A real game against a friendly opponent: hints and take-backs allowed.')),
  soon('b1', 1, trKey('Is it safe?'), trKey('Before every move: can the piece be taken where it goes?')),
  soon('b2', 2, trKey('Piece values and trades'), trKey('Pawn 1, knight and bishop 3, rook 5, queen 9: is the trade worth it?')),
  soon('b3', 3, trKey('Opening principles'), trKey('The center, developing your pieces, and castling: a good start without memorizing.')),
  soon('b4', 4, trKey('Checks, captures, threats'), trKey('Look for these three first: yours and your opponent’s.')),
  soon('b5', 5, trKey('Back-rank mate and mate in two'), trKey('A king stuck behind its own pawns, and mates that take two moves.')),
  soon('b6', 6, trKey('Defending against threats'), trKey('What does the opponent want to do? Stop it in time.')),
  soon('b7', 7, trKey('Double attack'), trKey('One move that attacks two things at once.')),
  soon('b8', 8, trKey('The knight fork'), trKey('The knight’s favorite trick: attacking two pieces in one jump.')),
  soon('b9', 9, trKey('Pins and skewers'), trKey('A piece that cannot move without losing something behind it.')),
  soon('b10', 10, trKey('Discovered attacks'), trKey('Move one piece out of the way, and another attacks.')),
  soon('b11', 11, trKey('Saving a draw'), trKey('When you are losing: stalemate tricks and perpetual check.')),
  soon('b12', 12, trKey('Rook mate and pawn endings'), trKey('Mate with one rook, the square of the pawn, and the opposition.')),
];
