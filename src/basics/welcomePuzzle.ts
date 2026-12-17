/**
 * The puzzle offered on the first screen (Welcome.tsx): in public/puzzles-v5.json, an easy mate in one (the back rank).
 * `fen` is what its picture shows: the board the solver gets, after the opponent's first move (`last`: its squares).
 * The puzzle file comes only with Practice, so the position is written here; scripts/check-puzzles.ts holds it to the file.
 */
export const WELCOME_PUZZLE = { id: '3Lr2z', fen: '6k1/p4ppp/4p3/3P4/8/1r2Q3/1q3PPP/2R3K1 w - - 1 22', last: ['a2', 'b2'] };
