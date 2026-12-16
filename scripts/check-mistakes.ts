// Checks "My mistakes" (src/mistakes.ts): what is saved, what is already known, and which other moves are right.
//   node --experimental-strip-types scripts/check-mistakes.ts
import assert from 'node:assert/strict';

// a browser's storage, enough for the module (it reads it at every call)
const kept = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
});
const { altTolerance, deleteMistake, knownMistake, loadMistakes, recordReview, savedMistake, saveMistake, todaysMistakes } = await import('../src/mistakes.ts');
const DAY = 86_400_000;
const now = Date.now();
const reset = () => kept.clear();

// another move than the engine's: up to 10%, and at most half of what the mistake lost
assert.equal(altTolerance(), 10);
assert.equal(altTolerance(40), 10);
assert.equal(altTolerance(12), 6);
assert.equal(altTolerance(5), 4); // not under the engine's own noise

// a game analyzed again: its mistake is not counted twice, practice is not started over, a removed position stays removed
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const big = { fen: FEN, played: 'a3', correct: 'Bb5', source: 'engine' as const, repertoire: 'chesscom', drop: 30, gameUrl: 'https://www.chess.com/game/live/1' };
const other = { ...big, gameUrl: 'https://www.chess.com/game/live/2' };
assert.equal(knownMistake(big, now - DAY), false, 'a new mistake');
saveMistake(big);
assert.equal(knownMistake(big, now - DAY), true, 'the same game');
assert.equal(knownMistake(other, now - DAY), false, 'the same mistake in another game counts');
saveMistake(other);
assert.deepEqual([knownMistake(big, now - DAY), knownMistake(other, now - DAY), loadMistakes()[0].misses], [true, true, 2], 'missed in two games: neither is counted again');
assert.equal(knownMistake({ ...big, gameUrl: 'https://www.chess.com/game/live/3' }, now - DAY), false, 'a third one is');
for (let i = 10; i < 30; i++) saveMistake({ ...big, gameUrl: `https://www.chess.com/game/live/${i}` });
assert.equal(loadMistakes()[0].games!.length, 10, 'the list does not grow for ever');
reset();
saveMistake(big);
recordReview(big, true);
assert.equal(knownMistake(other, now - DAY), true, 'practiced after that game was played');
assert.equal(knownMistake(other, now + DAY), false, 'a game played after the practice: a new mistake');
deleteMistake(big);
assert.equal(knownMistake(big, now - DAY), true, 'removed after the game: it stays removed');
assert.equal(knownMistake(other, now + DAY), false, 'played again after it was removed: it comes back');
assert.equal(loadMistakes().length, 0);
reset();

// one position, one entry, whichever screen finds it; the entry keeps its position and its set (its name in the sync)
const entries = () => loadMistakes().map((m) => [m.repertoire, m.source, m.correct, m.misses]);
// the bot's moment, then the same mistake added from the review of that game
const moment = { fen: FEN, played: 'a3', correct: 'Bb5', source: 'engine' as const, repertoire: 'basics', lesson: 'b4' };
saveMistake(moment);
assert.ok(savedMistake(big), 'the review says it is added');
saveMistake(big);
assert.deepEqual(entries(), [['basics', 'engine', 'Bb5', 2]]);
assert.equal(loadMistakes()[0].lesson, 'b4', 'its lesson stays');
reset();
// the same position by another order of moves (other counters)
const [d4, nf3] = ['rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3', 'rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 3'];
const line = { played: 'a3', correct: 'Bf4', source: 'book' as const, repertoire: 'london' };
saveMistake({ ...line, fen: d4 });
saveMistake({ ...line, fen: nf3 });
assert.deepEqual(entries(), [['london', 'book', 'Bf4', 2]]);
assert.equal(loadMistakes()[0].fen, d4, 'the entry keeps its own FEN');
assert.equal(todaysMistakes(0, Date.now(), nf3)[0].fen, d4, '"Practice" finds it by the position');
// a line's answer stays, when the engine would have another
saveMistake({ ...big, fen: nf3, correct: 'c4' });
assert.deepEqual(entries(), [['london', 'book', 'Bf4', 3]]);
// the engine calls the line's own move the mistake: another thing to learn, an entry of its own
saveMistake({ ...big, fen: d4, played: 'Bf4', correct: 'c4' });
assert.deepEqual(entries(), [['london', 'book', 'Bf4', 3], ['chesscom', 'engine', 'c4', 1]]);
reset();
// found in a game first, then in training: two questions (the engine's move, the line's), two entries
saveMistake({ ...big, fen: d4, correct: 'c4' });
assert.equal(savedMistake({ ...line, fen: d4 }), undefined, 'the line is not "Added"');
saveMistake({ ...line, fen: d4 });
assert.deepEqual(entries(), [['chesscom', 'engine', 'c4', 1], ['london', 'book', 'Bf4', 1]]);
assert.deepEqual(todaysMistakes(0, Date.now(), d4).map((m) => m.repertoire), ['london', 'chesscom'], '"Practice" of the line asks it first');
saveMistake({ ...big, fen: d4, correct: 'c4' }); // the game again: its own entry
assert.deepEqual(entries(), [['chesscom', 'engine', 'c4', 2], ['london', 'book', 'Bf4', 1]]);
reset();
// another opening at the same position keeps its own answer, with a game's mistake there or without
const italian = { fen: FEN, played: 'Nc3', correct: 'Bc4', source: 'book' as const, repertoire: 'italian' };
saveMistake(big);
saveMistake(italian);
saveMistake({ ...italian, correct: 'Bb5', repertoire: 'ruy' });
assert.deepEqual(entries(), [['chesscom', 'engine', 'Bb5', 1], ['italian', 'book', 'Bc4', 1], ['ruy', 'book', 'Bb5', 1]]);
reset();
// the engine calls the line's move the mistake, and the line the engine's: both stay, in either order
const bc4 = { ...big, played: 'Bc4', correct: 'Bb5' };
for (const order of [[bc4, { ...italian, played: 'Bb5' }], [{ ...italian, played: 'Bb5' }, bc4]]) {
  order.forEach((m) => saveMistake(m));
  assert.deepEqual(entries().map((e) => e.join(' ')).sort(), ['chesscom engine Bb5 1', 'italian book Bc4 1']);
  reset();
}
// other openings and puzzles keep their own
saveMistake({ ...line, fen: d4 });
saveMistake({ ...line, fen: d4, repertoire: 'qga' });
saveMistake({ ...line, fen: d4, source: 'puzzle', repertoire: 'puzzle' });
assert.equal(loadMistakes().length, 3);
saveMistake({ ...big, fen: d4 });
assert.equal(loadMistakes().length, 3);
reset();
// a hidden opening is out of practice: a mistake of a game there would be saved and never asked
saveMistake({ ...line, fen: d4 });
kept.set('chess-trainer:hidden-repertoires', '["london"]');
assert.equal(savedMistake({ ...big, fen: d4 }), undefined);
saveMistake({ ...big, fen: d4 });
assert.equal(loadMistakes().length, 2);
reset();
// "Practice" in a game's review: that game's positions first, also one that the bot's moment keeps, with no game's name
const game = 'local:1';
const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
saveMistake({ ...line, fen: nf3 }); // the day's, before them
saveMistake(moment);
saveMistake({ ...big, fen: start, played: 'a3', correct: 'e4', gameUrl: game });
const starts = (first: Parameters<typeof todaysMistakes>[2]) => todaysMistakes(0, Date.now(), first).map((m) => m.correct);
assert.deepEqual(starts({ game, fens: [start, FEN] }), ['Bb5', 'e4', 'Bf4']);
assert.deepEqual(starts({ game, fens: [start, FEN], fen: start }), ['e4', 'Bb5', 'Bf4'], 'the move asked for');
recordReview({ fen: FEN, repertoire: 'basics' }, true);
assert.deepEqual(starts({ game, fens: [start, FEN] }), ['e4', 'Bf4'], 'one known today is not asked again');
assert.deepEqual(starts({ game, fens: [start, FEN], fen: FEN }), ['Bb5', 'e4', 'Bf4'], 'but when it is asked for');
reset();
// a removed entry comes back as itself; with one in practice beside it (from before), that one is used
saveMistake(moment);
deleteMistake(moment);
assert.equal(savedMistake(big), undefined);
saveMistake(big);
assert.deepEqual(entries(), [['basics', 'engine', 'Bb5', 1]]);
reset();
// two entries kept by an older version stay two: the exact one is updated, nothing is deleted
const old = (m: object) => ({ ...m, at: 1, box: 2, due: 1, misses: 1 });
kept.set('chess-trainer:mistakes', JSON.stringify([old(moment), old(big)]));
saveMistake(big);
assert.deepEqual(loadMistakes().map((m) => [m.repertoire, m.box, m.misses]), [['basics', 2, 1], ['chesscom', 0, 2]]);
reset();

console.log('check-mistakes: all good');
