// Checks "My mistakes" (src/mistakes.ts): what is saved, what is already known, and which other moves are right.
//   node --experimental-strip-types scripts/check-mistakes.ts
import assert from 'node:assert/strict';

// a browser's storage, enough for the module (it reads it at every call)
const kept = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
});
const { altTolerance, deleteMistake, knownMistake, loadMistakes, recordReview, saveMistake } = await import('../src/mistakes.ts');
const DAY = 86_400_000;
const now = Date.now();
const reset = () => kept.clear();

// another move than the engine's: up to 10%, and at most half of what the mistake lost
assert.equal(altTolerance(), 10);
assert.equal(altTolerance(40), 10);
assert.equal(altTolerance(7), 3.5);

// a game analyzed again: its mistake is not counted twice, practice is not started over, a removed position stays removed
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const big = { fen: FEN, played: 'a3', correct: 'Bb5', source: 'engine' as const, repertoire: 'chesscom', drop: 30, gameUrl: 'https://www.chess.com/game/live/1' };
const other = { ...big, gameUrl: 'https://www.chess.com/game/live/2' };
assert.equal(knownMistake(big, now - DAY), false, 'a new mistake');
saveMistake(big);
assert.equal(knownMistake(big, now - DAY), true, 'the same game');
assert.equal(knownMistake(other, now - DAY), false, 'the same mistake in another game counts');
recordReview(big, true);
assert.equal(knownMistake(other, now - DAY), true, 'practiced after that game was played');
assert.equal(knownMistake(other, now + DAY), false, 'a game played after the practice: a new mistake');
deleteMistake(big);
assert.equal(knownMistake(big, now - DAY), true, 'removed after the game: it stays removed');
assert.equal(knownMistake(other, now + DAY), false, 'played again after it was removed: it comes back');
assert.equal(loadMistakes().length, 0);
reset();

console.log('check-mistakes: all good');
