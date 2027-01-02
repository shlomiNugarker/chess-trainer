// Sanity checks for the review logic: node --experimental-strip-types scripts/check-review.ts
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { Chess } from 'chess.js';
import { countMoves, gamePage, openingFromEco, openingName, summarize, summarizeAll, type GameSummary } from '../src/chesscom.ts';
import { findDeviations, movesText } from '../src/deviations.ts';
import { pgnMoves } from '../src/pgnMoves.ts';
import { chesscomStyle, summarizeLichess, type LichessGame } from '../src/lichess.ts';
import { readInfo } from '../src/engine.ts';
import { REPERTOIRES, lineMoves } from '../src/repertoire.ts';
import { lineStats } from '../src/lineStats.ts';
import type { Mistake } from '../src/mistakes.ts';
import { accuracyByMonth, accuracyTrend, buildOverview, buildTips, matchRepertoire, phaseOf, strongestOpenings, summarizeDeep, weakestOpenings, type GameAnalysis, type OpeningRow } from '../src/reviewStats.ts';

// a game's page is opened only when it is an https address
assert.equal(gamePage('https://www.chess.com/game/live/1'), 'https://www.chess.com/game/live/1');
for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'local:1', 'http://x.example/', 'https:///x', '', undefined]) assert.equal(gamePage(bad), undefined);

const O = 'https://www.chess.com/openings/';
assert.deepEqual(openingFromEco(O + 'Italian-Game-Two-Knights-Defense'), { full: 'Italian Game Two Knights Defense', family: 'Italian Game' });
assert.equal(openingFromEco(O + 'Sicilian-Defense-Najdorf-Variation-6.Be3').family, 'Sicilian Defense');
assert.equal(openingFromEco(O + 'Caro-Kann-Defense-Advance-Variation-3...Bf5').family, 'Caro Kann Defense');
assert.equal(openingFromEco(O + 'Queens-Pawn-Opening-Accelerated-London-System').family, 'London System');
assert.equal(openingFromEco(O + 'Kings-Indian-Defense-Fianchetto-8.d5-Nb8').family, 'Kings Indian Defense');
assert.equal(openingFromEco(undefined).family, 'Unknown');
assert.equal(openingFromEco(O + 'Magnus-Queens-Gambit...5.Bf4').family, 'Magnus Queens Gambit'); // "..." glued to a word
assert.equal(openingFromEco(O + 'Scandinavian-Defense...3.Nc3').full, 'Scandinavian Defense');

const pgn = '[Event "Live Chess"]\n\n1. e4 {[%clk 0:02:59.9]} 1... e5 {[%clk 0:02:58]} 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1';
assert.equal(countMoves(pgn), 7);
const c = new Chess();
c.loadPgn(pgn); // clock comments must not break chess.js
assert.ok(c.isCheckmate());

const api = (white: string, wr: string, black: string, br: string) => ({
  url: 'u', pgn, end_time: 1, rated: true, time_class: 'blitz', rules: 'chess', eco: O + 'Italian-Game',
  white: { username: white, rating: 1000, result: wr }, black: { username: black, rating: 1100, result: br },
});
const s = summarize(api('Me', 'checkmated', 'Opp', 'win'), 'me')!;
assert.equal(s.color, 'w');
assert.equal(s.result, 'loss');
assert.equal(s.reason, 'checkmated');
assert.equal(summarize(api('Opp', 'timeout', 'ME', 'win'), 'me')!.reason, 'timeout'); // win: reason = how the opponent lost
assert.equal(summarize(api('Opp', 'agreed', 'me', 'agreed'), 'me')!.result, 'draw');
assert.equal(summarize({ ...api('me', 'win', 'x', 'resigned'), rules: 'chess960' }, 'me'), null);
assert.equal(summarize(api('me', 'aborted', 'x', 'win'), 'me'), null); // an aborted game was not played: not a loss
{
  // games that cannot be read are left out, the others load
  const ok = api('me', 'win', 'x', 'resigned');
  const broken = [{}, null, { ...ok, white: null }, { ...ok, end_time: undefined }, { ...ok, pgn: undefined }] as unknown as (typeof ok)[];
  assert.equal(summarizeAll([...broken, ok], 'me').length, 1);
}
assert.equal(openingName('Queens Gambit Declined'), "Queen's Gambit Declined"); // Chess.com's names have no apostrophes
assert.equal(openingName('Kings Indian Attack'), "King's Indian Attack");

assert.equal(matchRepertoire('Italian Game Two Knights Defense', 'w'), 'italian');
assert.equal(matchRepertoire('Italian Game', 'b'), 'e5'); // the 1...e5 repertoire
assert.equal(matchRepertoire('Caro Kann Defense', 'b'), 'caro');
assert.equal(matchRepertoire('Sicilian Defense Alapin Variation', 'b'), 'sicilian');
assert.equal(matchRepertoire('Sicilian Defense Alapin Variation', 'w'), 'italian');
assert.equal(matchRepertoire('Queens Gambit Accepted Old Variation', 'b'), 'qga');
assert.equal(matchRepertoire('Caro Kann Defense Two Knights Attack', 'w'), undefined); // not the Italian
assert.equal(matchRepertoire('English Opening Caro Kann Defensive System', 'b'), 'flank'); // not the Caro-Kann: the answer to 1.c4
assert.equal(matchRepertoire('Indian Game London System', 'w'), 'london');
assert.equal(matchRepertoire('Owens Defense', 'w'), 'italian');
assert.equal(matchRepertoire('Ruy Lopez Opening Morphy Defense Closed Variations', 'w'), 'ruy');
assert.equal(matchRepertoire('Ruy Lopez Opening Berlin Defense', 'w'), 'ruy');
assert.equal(matchRepertoire('Petrovs Defense', 'w'), 'ruy');
assert.equal(matchRepertoire('Sicilian Defense Najdorf Variation English Attack', 'w'), 'opensic');
assert.equal(matchRepertoire('Sicilian Defense Open Dragon Variation Yugoslav Attack', 'w'), 'opensic');
assert.equal(matchRepertoire('Sicilian Defense Closed', 'w'), undefined); // White did not open it
assert.equal(matchRepertoire('Sicilian Defense Alapin Variation', 'w'), 'italian'); // still the 1.e4 repertoire
assert.equal(matchRepertoire('Ruy Lopez Opening', 'b'), 'e5'); // as Black it is still the 1...e5 repertoire
// the Queen's Gambit as White
assert.equal(matchRepertoire('Queens Gambit Declined Exchange Variation', 'w'), 'qg');
assert.equal(matchRepertoire('Slav Defense', 'w'), 'qg');
assert.equal(matchRepertoire('Queens Gambit Accepted', 'b'), 'qga'); // as Black it is still the QGA repertoire
assert.equal(matchRepertoire('Scandinavian Defense Mieses Kotrc Variation', 'b'), 'scandinavian');
assert.equal(matchRepertoire('Scandinavian Defense', 'w'), 'italian'); // as White it is still the 1.e4 repertoire
assert.equal(matchRepertoire('French Defense Advance Variation', 'b'), 'french');
assert.equal(matchRepertoire('French Defense Advance Variation', 'w'), 'italian');
assert.equal(matchRepertoire('Kings Indian Defense Classical Variation', 'b'), 'kid');
assert.equal(matchRepertoire('Kings Indian Attack', 'b'), undefined); // the French repertoire answers 2.d3, by its own name
assert.equal(matchRepertoire('English Opening Kings English Variation', 'b'), 'flank');
assert.equal(matchRepertoire('English Opening Kings English Variation', 'w'), 'english'); // as White, the English repertoire
assert.equal(matchRepertoire('English Opening Anglo Indian Defense', 'w'), 'english');
assert.equal(matchRepertoire('Reti Opening', 'b'), 'flank');
assert.equal(matchRepertoire('Queens Gambit Declined Orthodox Defense', 'b'), 'qgd');
assert.equal(matchRepertoire('Queens Gambit Declined Slav', 'b'), 'slav');
assert.equal(matchRepertoire('Catalan Opening', 'b'), 'qgd');
assert.equal(matchRepertoire('Nimzo Indian Defense Rubinstein Variation', 'b'), 'nimzo');
assert.equal(matchRepertoire('Queens Indian Defense Fianchetto Variation', 'b'), 'nimzo');
assert.equal(matchRepertoire('Nimzo Indian Defense', 'w'), undefined);
assert.equal(matchRepertoire('Grunfeld Defense Exchange Variation', 'b'), 'grunfeld');
assert.equal(matchRepertoire('Alekhine Defense Modern Variation', 'b'), 'alekhine');
assert.equal(matchRepertoire('Benko Gambit Accepted Fully Accepted Variation', 'b'), 'benko');
assert.equal(matchRepertoire('Sicilian Defense Najdorf Variation English Attack', 'b'), 'najdorf');
assert.equal(matchRepertoire('Sicilian Defense Alapin Variation', 'b'), 'sicilian'); // the other Sicilians: the ...e6 repertoire
assert.equal(matchRepertoire('Dutch Defense Leningrad Variation', 'b'), 'dutch');
assert.equal(matchRepertoire('Pirc Defense Austrian Attack', 'b'), 'pirc');
assert.equal(matchRepertoire('Pirc Defense', 'w'), 'italian'); // as White it is still the 1.e4 repertoire
// 1...e5 as Black: its openings, not the Two Knights or the Petrov
assert.equal(matchRepertoire('Ruy Lopez Opening Morphy Defense', 'b'), 'e5');
assert.equal(matchRepertoire('Italian Game Giuoco Pianissimo', 'b'), 'e5');
assert.equal(matchRepertoire('Scotch Game', 'b'), 'e5');
assert.equal(matchRepertoire('Scotch Game Classical Variation', 'w'), 'scotch');
assert.equal(matchRepertoire('Kings Gambit Accepted Fischer Defense', 'w'), 'kingsgambit');
assert.equal(matchRepertoire('Queens Pawn Opening Colle System', 'w'), 'colle');
assert.equal(matchRepertoire('Vienna Game Stanley Variation', 'w'), 'vienna');
assert.equal(matchRepertoire('Catalan Opening Open Defense', 'w'), 'catalan');
assert.equal(matchRepertoire('Trompowsky Attack Edge Variation', 'w'), 'trompowsky');
assert.equal(matchRepertoire('Queens Pawn Opening Colle System', 'b'), 'slav'); // as Black, the Slav answers it
assert.equal(matchRepertoire('Two Knights Defense', 'b'), undefined);
assert.equal(matchRepertoire('Italian Game Two Knights Defense', 'b'), undefined);
assert.equal(matchRepertoire('Petrovs Defense', 'b'), 'petrov');
assert.equal(matchRepertoire('Modern Defense Standard Line', 'b'), 'modern');
assert.equal(matchRepertoire('Pirc Defense', 'b'), 'pirc'); // its own repertoire now
// Chess.com's own spellings (from real games)
assert.equal(matchRepertoire('Alekhines Defense Modern Variation', 'b'), 'alekhine');
assert.equal(matchRepertoire('Alekhine Defense', 'b'), 'alekhine'); // Lichess
assert.equal(matchRepertoire('Alapin Sicilian Defense', 'w'), 'italian');
assert.equal(matchRepertoire('Alapin Sicilian Defense', 'b'), 'sicilian');
assert.equal(matchRepertoire('Closed Sicilian Defense', 'b'), 'sicilian');
assert.equal(matchRepertoire('Closed Sicilian Defense', 'w'), undefined);

assert.equal(phaseOf(new Chess().fen(), 5), 'opening');
assert.equal(phaseOf(new Chess().fen(), 20), 'middlegame');
assert.equal(phaseOf('4k3/8/8/8/8/8/4PPPP/R3K2R w - - 0 40', 40), 'endgame');

// A fake history: weak Italian as white, lots of timeouts, many short losses
const games: GameSummary[] = [];
for (let i = 0; i < 40; i++) {
  const color = i % 2 ? 'w' : 'b';
  const lose = i % 3 !== 0;
  games.push({
    url: `g${i}`, endTime: i, timeClass: 'blitz', rated: true, color, pgn,
    result: lose ? 'loss' : 'win', reason: lose ? (i % 2 ? 'timeout' : 'resigned') : 'resigned',
    opponent: 'x', opponentRating: 1000, myRating: 1000 + i, moveCount: i % 4 ? 20 : 40,
    opening: color === 'w' ? (i < 20 ? 'Italian Game' : 'London System') : 'French Defense',
    openingFull: color === 'w' ? (i < 20 ? 'Italian Game' : 'London System') : 'French Defense',
  });
}
const o = buildOverview(games);
assert.equal(o.total.games, 40);
assert.equal(o.byTimeClass[0].rating, 1039);
assert.equal(o.ratingSeries?.points.length, 40);
assert.equal(o.openings.w.find((r) => r.name === 'Italian Game')?.repertoireId, 'italian');
const tips = buildTips(o, null);
// an opening whose games fit two repertoires goes with the most of them, whatever the first game was; one odd game of
// many does not give the others a "Train"
{
  const g = (i: number, opening: string, openingFull: string): GameSummary => ({ ...games[0], url: `m${i}`, color: 'b', opening, openingFull });
  const qg = [g(0, 'Queens Gambit', 'Queens Gambit Accepted'), ...[1, 2, 3].map((i) => g(i, 'Queens Gambit', 'Queens Gambit Declined'))];
  assert.equal(buildOverview(qg).openings.b[0].repertoireId, 'qgd');
  const indian = [g(0, 'Indian Game', 'Indian Game London System'), ...Array.from({ length: 30 }, (_, i) => g(i + 1, 'Indian Game', 'Indian Game Anti Grunfeld'))];
  assert.equal(buildOverview(indian).openings.b[0].repertoireId, undefined);
}
// the weakest opening is the one that costs the most (points under the average × games), not the lowest score of a few
{
  const row = (name: string, score: number, n: number): OpeningRow => ({ name, score, games: n, wins: 0, draws: 0, losses: n });
  const ov = { ...o, openings: { w: [row('Birds Opening', 6, 8), row('Alapin Sicilian', 38, 76), row('Italian Game', 55, 200)], b: [] } };
  ov.byColor = { ...o.byColor, w: { ...o.byColor.w, score: 52 } };
  const t = buildTips(ov, null).find((x) => x.title.includes('White'));
  assert.ok(t?.title.endsWith('Alapin Sicilian'), t?.title);
  // with thousands of games, an opening of 8 is not the thing to improve (at least 1% of that color's games)
  const many = { ...ov, openings: { w: [row('Birds Opening', 6, 8), row('Italian Game', 55, 2000)], b: [] } };
  many.byColor = { ...ov.byColor, w: { ...ov.byColor.w, score: 53, games: 2200 } };
  assert.ok(!buildTips(many, null).some((x) => x.title.includes('Bird')));
}

// "Train" on an opening meets the opponent's moves most played in its games
const clk = '[Event "x"]\n\n1. e4 {[%clk 0:09:58]} 1... c6 {[%clk 0:09:57]} 2. d4?! 2... d5 3. e5 Bf5 1-0';
assert.deepEqual(pgnMoves(clk, 4), ['e4', 'c6', 'd4', 'd5']);
assert.deepEqual(pgnMoves('1.d4 Nf6 (1...d5 2.c4) 2.c4 *', 10), ['d4', 'Nf6', 'c4']);
const caro = (i: number, moves: string, color: 'w' | 'b' = 'w'): GameSummary => ({ ...games[0], url: `c${i}`, color, opening: 'Caro Kann Defense', openingFull: 'Caro Kann Defense Advance Variation', pgn: moves });
const co = buildOverview([caro(1, '1.e4 c6 2.d4 d5 3.e5'), caro(2, '1.e4 c6 2.Nc3 d5'), caro(3, '1.e4 c6 2.d4 g6'), caro(4, '1.e4 c6 2.d4 d5')]);
assert.deepEqual(co.openings.w[0].focus, ['c6', 'd5']); // the opponent's moves only: 2.d4 or 2.Nc3 is the user's
assert.deepEqual(buildOverview([caro(5, '1.e4 c6 2.d4 d5', 'b')]).openings.b[0].focus, ['e4', 'd4']); // as Black: White's moves
const bird = { ...caro(6, '1.f4 d5 2.Nf3'), opening: 'Birds Opening', openingFull: 'Birds Opening' };
assert.equal(buildOverview([bird]).openings.w[0].focus, undefined); // no lines for it: no "Train", no focus

// ---- strongest / weakest openings ----
const row = (name: string, games: number, score: number): OpeningRow => ({ name, games, score, wins: 0, draws: 0, losses: 0 });
const rows = [row('A', 80, 62), row('B', 20, 65), row('C', 9, 90), row('D', 40, 56), row('E', 30, 42), row('F', 4, 0), row('G', 12, 61),
  row('Undefined', 14, 71), row('Unknown', 30, 10)]; // games with no recognized opening are neither strong nor weak
// average 55: C has too few games, D is not 5 points above, the order is by score
assert.deepEqual(strongestOpenings(rows, 55).map((r) => r.name), ['B', 'A', 'G']);
assert.deepEqual(strongestOpenings(rows, 70).map((r) => r.name), []); // nothing clearly above a high average
// weakest: 5+ games (F is out), 5 points or more under the average, what costs the most first (E: 20 × 30, D: 6 × 40)
assert.deepEqual(weakestOpenings(rows, 62).map((r) => r.name), ['E', 'D']);
assert.ok(tips.length > 0 && tips.length <= 3);
console.log('tips:', tips.map((t) => t.title));

const deep: GameAnalysis[] = [{
  url: 'g', userMoves: 30, mistakes: [
    { fen: '', moveNumber: 15, played: 'a', best: 'b', bestUci: 'a2a3', drop: 40, kind: 'blunder', phase: 'middlegame', gameUrl: 'g' },
    { fen: '', moveNumber: 5, played: 'a', best: 'b', bestUci: 'a2a3', drop: 12, kind: 'inaccuracy', phase: 'opening', gameUrl: 'g' },
  ],
}];
const d = summarizeDeep(deep);
assert.deepEqual(d.counts, { inaccuracy: 1, mistake: 0, blunder: 1 });
assert.equal(d.byPhase.middlegame, 1);
assert.equal(d.worst.length, 1);
assert.ok(buildTips(o, d).some((t) => t.action?.type === 'drill'));

// ---- where games leave the repertoire ----
const game = (pgn: string, color: 'w' | 'b', n: number) => ({ pgn: `[Event "x"]

${pgn}`, color, url: `g${n}` }) as GameSummary;
const dv = findDeviations(
  [
    game('1. d4 d5 2. Bf4 Nf6 3. e3 g6 1-0', 'w', 1), // opponent leaves the London at 3...g6
    game('1. d4 d5 2. Bf4 Nf6 3. e3 g6 0-1', 'w', 2), // same again
    game('1. d4 d5 2. Bf4 Nf6 3. Nf3 e6 1-0', 'w', 3), // the user leaves the line: 3.Nf3 instead of 3.e3
    game('1. e4 c6 2. Bc4 d5 0-1', 'b', 4), // Caro-Kann: 2.Bc4 is not answered
    game('1. c4 e5 1-0', 'b', 5), // another first move: not a branch
    game('1. d4 d5 2. c4 c6 3. Nf3 Nf6 1-0', 'b', 6), // follows the Slav: nothing to report
    game('1. e4 e5 2. Nf3 Nc6 1-0', 'b', 7), // Black's own first move is another opening (1...e5), not leaving the Caro-Kann
    game('1. d4 b6 2. c4 e6 1-0', 'b', 8), // same against 1.d4 (no repertoire starts with 1...b6)
  ],
  REPERTOIRES,
);
assert.equal(dv.opp.length, 2);
assert.deepEqual([dv.opp[0].repId, dv.opp[0].label, dv.opp[0].count], ['london', '3...g6', 2]);
assert.equal(movesText(dv.opp[0].prefix), '1.d4 d5 2.Bf4 Nf6 3.e3 g6');
assert.deepEqual([dv.opp[1].repId, dv.opp[1].label], ['caro', '2.Bc4']);
assert.equal(dv.mine.length, 1);
assert.deepEqual([dv.mine[0].repId, dv.mine[0].played, dv.mine[0].expected, dv.mine[0].label], ['london', 'Nf3', ['e3'], '3.e3']);

// the Italian in its usual order (2.Nf3, 3.Bc4; our lines start with 2.Bc4) is the Italian, not a Ruy Lopez left at 3.Bc4;
// what it lacks is shown in the lines' order, so a branch added from it does not bring 2.Nf3 in
{
  const at = (pgn: string, n: number) => findDeviations([game(pgn, 'w', n)], REPERTOIRES.filter((r) => ['italian', 'ruy'].includes(r.id)));
  assert.deepEqual(at('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0', 20), { opp: [], mine: [] });
  const d6 = at('1. e4 e5 2. Nf3 Nc6 3. Bc4 d6 1-0', 21);
  assert.equal(d6.mine.length, 0);
  assert.deepEqual(d6.opp.map((x) => [x.repId, movesText(x.prefix), x.label]), [['italian', '1.e4 e5 2.Bc4 Nc6 3.Nf3 d6', '3...d6']]);
}

// ---- accuracy over time ----
{
  const at = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
  const items = [
    { t: at(2026, 9, 2), acc: 60 }, { t: at(2026, 9, 20), acc: 70 }, { t: at(2026, 9, 28), acc: 80 }, // Sep: 70 avg
    { t: at(2026, 10, 5), acc: 90 }, { t: at(2026, 10, 6), acc: 50 }, // Oct: only 2 games, left out
    { t: at(2026, 11, 1), acc: 80 }, { t: at(2026, 11, 3), acc: 80 }, { t: at(2026, 11, 30), acc: 83 }, // Nov
  ];
  const months = accuracyByMonth(items);
  assert.deepEqual(months.map((p) => [p.month, Math.round(p.avg), p.n]), [['2026-09', 70, 3], ['2026-11', 81, 3]]);
  assert.equal(accuracyByMonth(items, 1).length, 3);
  const tr = accuracyTrend(months)!;
  assert.equal(tr.last.month, '2026-11');
  assert.equal(Math.round(tr.delta), 11);
  assert.equal(accuracyTrend(months.slice(0, 1)), null);
}

// ---- reviewing one game ----
{
  const { parseGame, dropOf, classify, cpLossOf, isGreat, isMiss, moveAccuracy, gameAccuracy, bookInfo, buildReview, analyzePositions } = await import('../src/gameAnalysis.ts');
  assert.equal(parseGame('[Event "x"]\n\n*'), null); // no moves
  assert.equal(parseGame('[Event "x"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 30"]\n\n30... Kd7 31. e4 *'), null, 'from a set-up position'); // its numbers are not a game's
  const g = parseGame('1. e4 c5 2. Nf3 e6 3. Qe2 Qh4 4. Nxh4 1-0')!;
  assert.equal(g.moves.length, 7);
  assert.equal(g.fens.length, 8);
  // drop: the mover's win% before minus after (the after-eval is from the opponent's side)
  assert.equal(dropOf({ cp: 0, mate: null }, { cp: 0, mate: null }), 0);
  assert.ok(dropOf({ cp: 0, mate: null }, { cp: 500, mate: null }) > 30); // gave the opponent +5
  assert.equal(dropOf({ cp: 0, mate: null }, { cp: -300, mate: null }), 0); // improved: no drop
  assert.equal(dropOf({ cp: 0, mate: null }, { cp: null, mate: 0 }), 0); // delivered mate: no drop
  assert.equal(dropOf({ cp: null, mate: 3 }, { cp: null, mate: 1 }), 100); // had mate, now gets mated
  // classes
  assert.equal(classify(40, 'e2e4', 'd2d4', true), 'book');
  assert.equal(classify(15, 'e2e4', 'e2e4', false), 'best'); // the engine's own move is never a mistake
  assert.equal(classify(0.4, 'e2e4', 'd2d4', false), 'best'); // as good as the engine's move
  assert.equal(classify(1, 'e2e4', 'd2d4', false), 'excellent');
  assert.equal(classify(2, 'e2e4', 'd2d4', false), 'good');
  assert.equal(classify(5, 'e2e4', 'd2d4', false), 'good');
  // a miss: the opponent's move before lost DROP.mistake or more, and this one gives back at least half of it
  assert.ok(isMiss(10, 20) && !isMiss(9, 20) && !isMiss(10, 11) && !isMiss(30, undefined));
  // great: the second-best move loses DROP.mistake or more, in a game not decided yet
  const at = (cp: number, second?: number) => ({ cp, mate: null, bestMove: 'e2e4', pv: ['e2e4'], ...(second === undefined ? {} : { second: { cp: second, mate: null } }) });
  assert.ok(isGreat(at(0, -200)) && !isGreat(at(0, -50)) && !isGreat(at(900, -200)) && !isGreat(at(0)));
  assert.deepEqual([5.9, 6, 12, 20].map((d) => classify(d, 'a', 'b', false)), ['good', 'inaccuracy', 'mistake', 'blunder']);
  // a game already decided: the win% hardly moves, the material given away still counts
  const cp = (v: number) => ({ cp: v, mate: null });
  assert.equal(cpLossOf(cp(-860), cp(1520)), 660); // -8.6 to -15.2 (the after-score is the opponent's)
  assert.equal(cpLossOf(cp(100), cp(-150)), 0); // improved
  assert.equal(cpLossOf({ cp: null, mate: 3 }, cp(200)), 0);
  assert.equal(classify(1, 'd2d3', 'd1c4', false, 660, -860), 'mistake'); // hanging the queen at -8.6 (it was "excellent")
  assert.equal(classify(0.3, 'e1d1', 'b5b3', false, 980, -1000), 'mistake');
  assert.equal(classify(1, 'a', 'b', false, 300, -900), 'inaccuracy');
  assert.equal(classify(0.3, 'a', 'b', false, 300, 2000), 'excellent'); // +20 to +17 in a won game: no more than engine noise
  assert.equal(classify(0.3, 'a', 'b', false, 120, -900), 'excellent'); // not the engine's move, a pawn worse: not "best"
  assert.equal(classify(0.3, 'a', 'b', false, 20, -900), 'best'); // as good as the engine's move
  assert.equal(classify(15, 'a', 'b', false, 900, 0), 'mistake'); // the win% decides where it moves
  // accuracy
  assert.equal(Math.round(moveAccuracy(0)), 100);
  assert.ok(moveAccuracy(30) < 30 && moveAccuracy(5) > 80);
  assert.equal(gameAccuracy([]), null);
  assert.ok(gameAccuracy([100, 100, 100, 5])! < gameAccuracy([100, 100, 100, 60])!); // a blunder weighs
  // book: the London, left by the user at move 3 (3.Nf3 instead of 3.e3)
  const b = bookInfo(['d4', 'd5', 'Bf4', 'Nf6', 'Nf3', 'e6'], 'w', REPERTOIRES)!;
  assert.deepEqual([b.repId, b.plies, b.left?.ply, b.left?.mine, b.left?.expected], ['london', 4, 4, true, ['e3']]);
  assert.ok(b.lineMoves.startsWith('d4 d5 Bf4 Nf6'));
  assert.equal(bookInfo(['a4'], 'w', REPERTOIRES), null); // not a repertoire opening at all
  // the same Italian in its usual order of moves: in the lines, and they open on one of its own
  const it = bookInfo(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'd6'], 'w', REPERTOIRES)!;
  assert.deepEqual([it.repId, it.plies, it.left?.mine], ['italian', 5, false]);
  assert.ok(it.lineMoves.startsWith('e4 e5 Bc4 Nc6 Nf3'));
  assert.equal(bookInfo(['Qh7#'], 'w', REPERTOIRES), null); // a game from a set-up position
  // the review from evals: 3...Qh4?? hangs the queen (Black's eval goes from 0 to -900)
  const ev = (cp: number, best: string) => ({ cp, mate: null, bestMove: best, pv: [best] });
  const evals = [ev(30, 'e2e4'), ev(-30, 'g1f3'), ev(30, 'b1c3'), ev(-30, 'd2d4'), ev(30, 'g8f6'), ev(-30, 'b8c6'), ev(900, 'f3h4'), ev(-900, 'e8d8')];
  const r = buildReview(g, evals, 2);
  assert.equal(r.moves.length, 7);
  assert.deepEqual(r.moves.slice(0, 2).map((m) => m.cls), ['book', 'book']);
  const qh4 = r.moves[5];
  assert.deepEqual([qh4.san, qh4.cls, qh4.best], ['Qh4', 'blunder', 'Nc6']);
  assert.equal(r.moves[6].cls, 'best'); // 4.Nxh4 is the engine's move
  assert.equal(r.sides.b.counts.blunder, 1);
  assert.ok(r.sides.w.accuracy! > r.sides.b.accuracy!);
  assert.ok(Math.abs(r.white[0] - 52.8) < 1 && r.white[7] > 90); // White's win% per position
  // 4.Nxh4 that does not take the queen back is a miss (3...Qh4 lost far more than DROP.mistake); taking it, when
  // every other move loses, is great
  const missed = buildReview(g, [...evals.slice(0, 6), ev(900, 'b1c3'), ev(0, 'e8d8')], 2).moves[6];
  assert.equal(missed.cls, 'miss');
  const great = buildReview(g, [...evals.slice(0, 6), { ...ev(100, 'f3h4'), second: { cp: -200, mate: null } }, ev(-900, 'e8d8')], 2).moves[6];
  assert.equal(great.cls, 'great');
  assert.equal(buildReview(g, evals, 2).sides.w.counts.great, 0); // without the second-best move (a review stored before): not great
  // partial evals (still analyzing): moves without both evals are left out
  assert.equal(buildReview(g, evals.slice(0, 3), 0).moves.length, 2);
  // the engine pass: a quick look at every position, then a longer one around suspects
  const calls: string[] = [];
  const fake = { analyze: async (fen: string, go: string) => { calls.push(go); return { cp: fen === g.fens[6] ? 900 : 0, mate: null, bestMove: 'a2a3', pv: ['a2a3'] }; } };
  const pct: number[] = [];
  const out = (await analyzePositions(fake, g, { depth: 10, refineDepth: 12, onUpdate: (_, done, total) => pct.push((done / total) * 100) }))!;
  // one progress in percent over the passes: it only goes up, and ends at 100 (it stood at n/n during the longer look)
  assert.ok(pct.every((p, i) => i === 0 || p >= pct[i - 1]), pct.join());
  assert.equal(pct.at(-1), 100);
  assert.ok(pct.filter((p) => p === 100).length === 1, pct.join());
  assert.equal(out.length, 8);
  assert.equal(calls.filter((c) => c === 'depth 10').length, 8); // by depth: the same game always gets the same review
  assert.ok(calls.some((c) => c === 'depth 12')); // 3...Qh4 (White +9 after it) is a suspect: both sides of it get a longer look
  assert.ok(!calls.some((c) => c.includes('lines'))); // My review: no search of the second-best move
  let stop = false;
  assert.equal(await analyzePositions(fake, g, { depth: 10, cancelled: () => stop, onUpdate: () => { stop = true; } }), null);
  // the game review: the second-best move, only where the engine's move was played (1.e4 here)
  const twice: number[] = [];
  const fake2 = {
    analyze: async (fen: string, _go: string, lines = 1) => {
      if (lines === 2) twice.push(g.fens.indexOf(fen));
      const bestMove = fen === g.fens[0] ? 'e2e4' : 'a2a3';
      return { cp: 0, mate: null, bestMove, pv: [bestMove], lines: [{ uci: bestMove, cp: 0, mate: null, pv: [bestMove] }, { uci: 'b2b3', cp: -300, mate: null, pv: ['b2b3'] }] };
    },
  };
  const pct2: number[] = [];
  const withSecond = (await analyzePositions(fake2, g, { depth: 10, great: true, onUpdate: (_, done) => pct2.push(done) }))!;
  assert.ok(pct2.every((p, i) => i === 0 || p >= pct2[i - 1]) && pct2.at(-1) === 100, pct2.join());
  assert.deepEqual(twice, [0]);
  assert.deepEqual(withSecond[0]!.second, { cp: -300, mate: null });
  assert.equal(withSecond[1]!.second, undefined);
}

// Chess.com months: a copy saved in the middle of a month is fetched again once the month is over, and only then
// is it final; offline, the last copy is used
{
  const { fetchGames } = await import('../src/chesscom.ts');
  const store = new Map<string, Response>();
  const asked: string[] = [];
  const games = new Map<string, number>([['2026/10', 2], ['2026/11', 1]]); // month -> games so far
  let online = true;
  let now = Date.UTC(2026, 10, 20);
  const real = { now: Date.now, fetch: globalThis.fetch, caches: (globalThis as { caches?: unknown }).caches };
  Date.now = () => now;
  (globalThis as { caches?: unknown }).caches = {
    delete: async () => true,
    open: async () => ({ match: async (u: string) => store.get(u)?.clone(), put: async (u: string, r: Response) => void store.set(u, r) }),
  };
  globalThis.fetch = (async (url: string) => {
    if (!online) throw new TypeError('offline');
    if (url.endsWith('/archives')) return Response.json({ archives: [...games.keys()].map((m) => `https://api.chess.com/pub/player/me/games/${m}`) });
    const month = url.slice(-7);
    asked.push(month);
    return Response.json({ games: Array.from({ length: games.get(month)! }, (_, i) => ({ ...api('Me', 'win', 'Opp', 'resigned'), url: `${month}-${i}`, end_time: i })) });
  }) as typeof fetch;
  const load = async () => {
    asked.length = 0;
    const got = (await fetchGames('me', () => {})).games.length;
    await new Promise((r) => setTimeout(r, 0)); // the copy is saved in the background
    return got;
  };

  assert.equal(await load(), 3);
  assert.deepEqual(asked.sort(), ['2026/10', '2026/11']);
  assert.equal(await load(), 3);
  assert.deepEqual(asked, ['2026/11']); // October is over and saved; November is still going

  games.set('2026/11', 5); // games in the last days of November
  games.set('2026/12', 1);
  now = Date.UTC(2026, 11, 5);
  assert.equal(await load(), 8); // 2 + 5 + 1: nothing of November is missing
  assert.deepEqual(asked.sort(), ['2026/11', '2026/12']);
  assert.equal(await load(), 8);
  assert.deepEqual(asked, ['2026/12']); // now November is final too

  // fewer requests: a kept list that already has this month is not asked for again (one request: this month), and
  // a load from the kept copies (fetched minutes ago) asks nothing at all
  const counted = globalThis.fetch;
  let lists = 0;
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith('/archives')) lists++;
    return counted(url);
  }) as typeof fetch;
  assert.equal(await load(), 8);
  assert.equal(lists, 0);
  assert.deepEqual(asked, ['2026/12']);
  asked.length = 0;
  const fromKept = await fetchGames('me', () => {}, undefined, { cacheOnly: true });
  assert.equal(fromKept.games.length, 8);
  assert.equal(fromKept.cached, true);
  assert.deepEqual(asked, []);
  assert.equal(lists, 0);
  // a new month: the list is asked for once, to find it
  now = Date.UTC(2027, 0, 3);
  games.set('2027/01', 2);
  assert.equal(await load(), 10);
  assert.equal(lists, 1);
  globalThis.fetch = counted;

  // Chess.com turning a request away for a moment (a 403, as it does now and then in a burst of months): asked again
  let refused = 0;
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith('/2027/01') && refused++ === 0) return new Response('', { status: 403 });
    return counted(url);
  }) as typeof fetch;
  assert.equal(await load(), 10);
  assert.equal(refused, 2);
  globalThis.fetch = counted;

  // a month on the list that answers 404 (Chess.com, 13 Dec 2026): its kept copy, or no games, not "no such user"
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith('/2027/01')) return new Response('{"message":"not found"}', { status: 404 });
    return counted(url);
  }) as typeof fetch;
  assert.equal(await load(), 10); // January's kept copy
  store.delete('https://api.chess.com/pub/player/me/games/2027/01');
  const without = await fetchGames('me', () => {});
  assert.equal(without.games.length, 8); // nothing kept of January: the other months
  assert.equal(without.stale, false); // not a connection trouble: no "not refreshed"
  globalThis.fetch = counted;
  assert.equal(await load(), 10);

  // a month that cannot be fetched falls back to its last copy
  const list = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    if (!url.endsWith('/archives')) throw new TypeError('offline');
    return list(url);
  }) as typeof fetch;
  assert.equal(await load(), 10); // 8, and January's 2
  // offline altogether: the list of months is kept too, so the games kept show, marked as not refreshed
  online = false;
  const kept = await fetchGames('me', () => {});
  assert.equal(kept.games.length, 10);
  assert.equal(kept.stale, true);
  // a name that cannot exist is "no such user" without asking (the answer would look like a connection error)
  for (const bad of ['a/b', '\u05e9\u05dc\u05d5\u05dd', 'two words', '']) await assert.rejects(fetchGames(bad, () => {}), /No Chess.com user/);
  await assert.rejects(fetchGames(' Some_Name-1 ', () => {}), /Cannot reach Chess.com/);

  Date.now = real.now;
  globalThis.fetch = real.fetch;
  (globalThis as { caches?: unknown }).caches = real.caches;
}

// moves inside a right-to-left text (A stands for a right-to-left word, between < and > is kept left-to-right)
{
  const { isolateMoves } = await import('../src/repertoire.ts');
  const he = (t: string) => t.replace(/A/g, '\u05d0\u05d1');
  const show = (t: string) => isolateMoves(he(t)).replace(/\u2066/g, '<').replace(/\u2069/g, '>');
  for (const [text, want] of [
    ['A A ...d5 A-...c5', 'A A <...d5> A-<...c5>'],
    ['A A-1.e4 (A)', 'A A-<1.e4> (A)'],
    ['★ A 2...a6', '★ A <2...a6>'],
    ['A Qa4+ A O-O.', 'A <Qa4+> A O-O.'],
    ['A 1.e4 c5 2.Nf3 A', 'A <1.e4 c5 2.Nf3> A'],
    ['A A-d4, c3 A-e3', 'A A-d4, c3 A-e3'], // nothing to fix
  ])
    assert.equal(show(text), he(want));
  const lines = (await import('../src/lang/repertoire.he.ts')).default;
  for (const r of Object.values(lines))
    for (const l of Object.values(r.lines))
      for (const t of [l.name, l.idea, ...Object.values(l.notes)])
        assert.ok(!/(^|[^\u2066\w.])(\.{3}|\d+\.{1,3})[KQRBNOa-h]/.test(isolateMoves(t).replace(/\u2066[^\u2069]*\u2069/g, '')), `not isolated: ${t}`);
}

// "My review" and the game review call the same moves mistakes, and a position between two suspects is searched once
{
  const { analyzeGame } = await import('../src/reviewStats.ts');
  const { parseGame, buildReview, analyzePositions, MISTAKE_CLASSES } = await import('../src/gameAnalysis.ts');
  const g = parseGame(pgn)!;
  const searched: string[] = [];
  const fake = {
    analyze: async (fen: string, go: string) => {
      const i = g.fens.indexOf(fen);
      searched.push(`${i} ${go}`);
      const white = [20, 20, 25, 20, 30, -10, -500, -450, -900, -900, -900][i] ?? -1000;
      return { bestMove: 'a2a3', cp: fen.split(' ')[1] === 'w' ? white : -white, mate: null, pv: ['a2a3'] };
    },
  };
  for (const color of ['w', 'b'] as const) {
    const game = { ...s, pgn, color, url: `same-${color}` } as GameSummary;
    const mine = (await analyzeGame(fake, game))!;
    const review = buildReview(g, (await analyzePositions(fake, g))! as Parameters<typeof buildReview>[1], 0);
    const there = review.moves.filter((m) => m.color === color && MISTAKE_CLASSES.includes(m.cls));
    assert.deepEqual(mine.mistakes.map((m) => [m.played, m.kind]), there.map((m) => [m.san, m.cls]));
  }
  searched.length = 0;
  await analyzePositions(fake, g);
  assert.equal(new Set(searched).size, searched.length); // no search twice
  assert.ok(searched.every((x) => x.includes('depth')));
}

// Lichess: names written the Chess.com way, so the same openings are matched; a game boiled down like a Chess.com one
{
  assert.equal(chesscomStyle("Queen's Gambit Declined: Slav, Exchange"), 'Queens Gambit Declined Slav Exchange');
  assert.equal(matchRepertoire(chesscomStyle('Caro-Kann Defense: Advance Variation'), 'b'), 'caro');
  assert.equal(matchRepertoire(chesscomStyle('Caro-Kann Defense: Advance Variation'), 'w'), 'italian');
  assert.equal(matchRepertoire(chesscomStyle('Grünfeld Defense: Exchange Variation'), 'b'), 'grunfeld');
  assert.equal(matchRepertoire(chesscomStyle("Petrov's Defense"), 'b'), 'petrov');
  assert.equal(matchRepertoire(chesscomStyle("Queen's Pawn Game: London System"), 'w'), 'london');
  assert.equal(matchRepertoire(chesscomStyle('Nimzo-Indian Defense: Classical Variation'), 'b'), 'nimzo');
  assert.equal(matchRepertoire(chesscomStyle("King's Gambit Accepted"), 'w'), 'kingsgambit');
  assert.equal(matchRepertoire(chesscomStyle('Owen Defense'), 'w'), 'italian');
  assert.equal(matchRepertoire(chesscomStyle('Sicilian Defense: Najdorf Variation'), 'b'), 'najdorf');
  const lg = (over: Partial<LichessGame>): LichessGame => ({
    id: 'abcd1234', rated: true, variant: 'standard', speed: 'blitz', createdAt: 1_000, lastMoveAt: 2_000, status: 'resign', winner: 'black',
    players: { white: { user: { name: 'Other', id: 'other' }, rating: 1500 }, black: { user: { name: 'Me', id: 'me' }, rating: 1600, analysis: { accuracy: 88 } } },
    opening: { eco: 'B12', name: 'Caro-Kann Defense: Advance Variation' }, pgn: '[Event "x"]\n\n1. e4 c6 2. d4 d5 3. e5 Bf5 0-1', ...over,
  });
  const g = summarizeLichess(lg({}), 'Me')!;
  assert.deepEqual([g.url, g.color, g.result, g.reason, g.opponent, g.myRating, g.opening, g.openingFull, g.moveCount, g.accuracy, g.timeClass],
    ['https://lichess.org/abcd1234', 'b', 'win', 'resigned', 'Other', 1600, 'Caro Kann Defense', 'Caro Kann Defense Advance Variation', 3, 88, 'blitz']);
  assert.equal(summarizeLichess(lg({ winner: undefined, status: 'draw' }), 'me')!.result, 'draw');
  assert.equal(summarizeLichess(lg({ variant: 'chess960' }), 'me'), null);
  assert.equal(summarizeLichess(lg({ status: 'aborted' }), 'me'), null);
  assert.equal(summarizeLichess(lg({ speed: 'classical' }), 'me')!.timeClass, 'rapid');
  assert.equal(summarizeLichess(lg({ opening: { eco: 'D02', name: "Queen's Pawn Game: London System" } }), 'me')!.opening, 'London System');

  // loading: the first time the user's count sizes the progress; then one request (the games since), none at all
  // from the kept games, and with Lichess down the kept games, marked stale
  const { fetchLichessGames } = await import('../src/lichess.ts');
  const store = new Map<string, Response>();
  const real = { fetch: globalThis.fetch, caches: (globalThis as { caches?: unknown }).caches };
  (globalThis as { caches?: unknown }).caches = {
    open: async () => ({ match: async (u: string) => store.get(u)?.clone(), put: async (u: string, r: Response) => void store.set(u, r) }),
  };
  const asked: string[] = [];
  let played = [lg({ id: 'g1', createdAt: 1_000 }), lg({ id: 'g2', createdAt: 2_000 })];
  let down = false;
  globalThis.fetch = (async (url: string) => {
    const u = new URL(url);
    asked.push(u.pathname.startsWith('/api/user/') ? 'count' : `games since ${u.searchParams.get('since') ?? '-'}`);
    if (down) return new Response('{"error":"Not found"}', { status: 404 });
    if (u.pathname.startsWith('/api/user/')) return Response.json({ count: { all: played.length } });
    const since = Number(u.searchParams.get('since') ?? 0);
    return new Response(played.filter((x) => x.createdAt >= since).map((x) => JSON.stringify(x)).join(String.fromCharCode(10)));
  }) as typeof fetch;
  const fetchL = async (opts = {}) => {
    asked.length = 0;
    const r = await fetchLichessGames('me', () => {}, undefined, opts);
    return { n: r.games.length, stale: !!r.stale, cached: !!r.cached, asked: [...asked] };
  };
  assert.deepEqual(await fetchL(), { n: 2, stale: false, cached: false, asked: ['count', 'games since -'] });
  played = [...played, lg({ id: 'g3', createdAt: 3_000 })];
  assert.deepEqual(await fetchL(), { n: 3, stale: false, cached: false, asked: ['games since 2001'] });
  assert.deepEqual(await fetchL({ cacheOnly: true }), { n: 3, stale: false, cached: true, asked: [] });
  down = true; // the export answering 404 for everyone (1 Dec 2026)
  assert.deepEqual(await fetchL(), { n: 3, stale: true, cached: false, asked: ['games since 3001'] });

  // a connection that stalls (no answer, or a stream that stops without closing) is dropped after 30 seconds and asked
  // again from the oldest game read; a slow stream that goes on is left alone; stopping the load stops it at once
  mock.timers.enable({ apis: ['setTimeout'] });
  const turns = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
  const run = async (p: Promise<unknown>, seconds: number) => {
    let over = false;
    void p.then(() => (over = true), () => (over = true));
    for (let s = 0; s < seconds && !over; s++) {
      await turns();
      mock.timers.tick(1_000);
    }
    await turns();
    return over;
  };
  /** Answers these lines, one every `every` ms, then closes, or (open) never says anything more; an abort breaks it, as the browser's. */
  const stream = (games: LichessGame[], signal: AbortSignal, { open = false, every = 0 } = {}) =>
    new Response(new ReadableStream<Uint8Array>({
      async start(c) {
        signal.addEventListener('abort', () => { try { c.error(new DOMException('aborted', 'AbortError')); } catch { /* closed */ } });
        for (const x of games) {
          if (every) await new Promise((r) => setTimeout(r, every));
          if (signal.aborted) return;
          c.enqueue(new TextEncoder().encode(`${JSON.stringify(x)}\n`));
        }
        if (!open) c.close();
      },
    }));
  const never = (signal: AbortSignal) => new Promise<Response>((_, no) => { if (signal.aborted) no(new Error('aborted')); signal.addEventListener('abort', () => no(new Error('aborted'))); });
  const [g5, g4, g3] = [5_000, 4_000, 3_000].map((t) => lg({ id: `s${t}`, createdAt: t }));
  const twin = lg({ id: 'twin', createdAt: 4_000 });
  let counts = [() => Response.json({ count: { all: 3 } })] as ((s: AbortSignal) => Response | Promise<Response>)[];
  let answer: (u: URL, signal: AbortSignal, n: number) => Response | Promise<Response>;
  let n = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname.startsWith('/api/user/')) return (counts.length > 1 ? counts.shift()! : counts[0])(init.signal!);
    asked.push(`until ${u.searchParams.get('until') ?? '-'}${u.searchParams.get('perfType') ?? ''}`);
    return answer(u, init.signal!, ++n);
  }) as typeof fetch;
  const load = async (seconds: number, cancel?: AbortSignal) => {
    asked.length = 0;
    n = 0;
    const p = fetchLichessGames('me', () => {}, cancel);
    const over = await run(p, seconds);
    return over ? p.then((r) => ({ n: r.games.length, stale: !!r.stale, asked: [...asked] }), (e: Error) => ({ failed: e.message, asked: [...asked] })) : 'still waiting';
  };
  store.clear();
  answer = (_, s, i) => (i === 1 ? stream([g5, g4], s, { open: true }) : stream([g4, twin, g3], s)); // (g4 again, and one of the same moment)
  assert.deepEqual(await load(60), { n: 4, stale: false, asked: ['until -', 'until 4000'] }, 'a stream that stops: the rest is asked for');
  store.clear();
  answer = (_, s, i) => (i === 1 ? never(s) : stream([g5, g4, g3], s));
  assert.deepEqual(await load(60), { n: 3, stale: false, asked: ['until -', 'until -'] }, 'no answer: asked again');
  store.clear();
  answer = (_, s) => stream([g5, g4, g3], s, { every: 25_000 });
  assert.deepEqual(await load(120), { n: 3, stale: false, asked: ['until -'] }, 'slow, and alive: one request');
  store.clear();
  answer = (_, s) => never(s);
  assert.match((await load(200) as { failed: string }).failed, /Cannot reach Lichess/, 'never an answer: said, after four tries');
  // all the 500 asked for are here and the connection does not close: done, with one request
  store.clear();
  const many = Array.from({ length: 500 }, (_, i) => lg({ id: `m${i}`, createdAt: 900_000 - i }));
  answer = (_, s) => stream(many, s, { open: true });
  assert.deepEqual(await load(20), { n: 500, stale: false, asked: ['until -'] }, 'all the games are here');
  // the request for correspondence games stalls, after the new games came: they are kept
  store.clear();
  answer = (_, s) => stream([{ ...g4, speed: 'correspondence' }], s);
  assert.equal((await load(10) as { n: number }).n, 1);
  answer = (u, s) => (u.searchParams.has('perfType') ? never(s) : stream([g5], s));
  assert.deepEqual(await load(60), { n: 2, stale: false, asked: ['until -', 'until 4000correspondence'] }, 'the new games stay');
  // the first request, how many games there are: a stall is asked again, once; an unknown name is not
  store.clear();
  answer = (_, s) => stream([g5], s);
  const ok = counts[0];
  counts = [never, ok];
  assert.equal((await load(60) as { n: number }).n, 1, 'the count stalled once');
  store.clear();
  counts = [never];
  assert.match((await load(100) as { failed: string }).failed, /Cannot reach Lichess/);
  store.clear();
  counts = [() => new Response('', { status: 404 }), ok];
  assert.match((await load(5) as { failed: string }).failed, /No Lichess user/);
  counts = [ok];
  // the other site chosen while it waits: it ends at once, with no other try
  store.clear();
  answer = (_, s) => stream([g5], s, { open: true });
  const stop = new AbortController();
  const waiting = load(20, stop.signal);
  setImmediate(() => setImmediate(() => stop.abort()));
  const ended = await waiting;
  assert.ok(typeof ended === 'object' && 'failed' in ended, 'stopped: it ends');
  assert.equal(asked.length, 1, 'stopped: no other try');
  mock.timers.reset();
  globalThis.fetch = real.fetch;
  (globalThis as { caches?: unknown }).caches = real.caches;
}

// the engine's output: one line, several lines (MultiPV), a mated side, and a score cut short
{
  const one = readInfo([
    'info depth 10 seldepth 12 multipv 1 score cp 30 nodes 900 pv e2e4 e7e5',
    'info depth 11 seldepth 14 multipv 1 score cp 25 lowerbound nodes 1200 pv d2d4', // cut short: not a result
    'info depth 11 seldepth 14 multipv 1 score cp 22 nodes 1500 pv e2e4 c7c5 g1f3',
    'bestmove e2e4 ponder c7c5',
  ]);
  assert.equal(one.bestMove, 'e2e4');
  assert.deepEqual(one.lines, [{ uci: 'e2e4', cp: 22, mate: null, pv: ['e2e4', 'c7c5', 'g1f3'] }]);
  const three = readInfo([
    'info depth 14 multipv 1 score cp 40 pv g1f3 d7d5',
    'info depth 14 multipv 2 score cp 35 pv e2e4 e7e5',
    'info depth 14 multipv 3 score mate -4 pv a2a3 d8h4',
    'info depth 15 multipv 1 score cp 42 pv g1f3 g8f6', // a deeper line 1 replaces the first
    'bestmove g1f3',
  ]);
  assert.deepEqual(three.lines.map((l) => [l.uci, l.cp, l.mate]), [['g1f3', 42, null], ['e2e4', 35, null], ['a2a3', null, -4]]);
  const mated = readInfo(['info depth 0 score mate 0', 'bestmove (none)']);
  assert.deepEqual(mated.lines, [{ uci: '', cp: null, mate: 0, pv: [] }]);
  assert.deepEqual(readInfo(['bestmove e2e4']).lines, []);
}

// ---- the hardest move of a line (Learn's line picker) ----
{
  const rep = REPERTOIRES.find((r) => r.id === 'london')!;
  const own = lineMoves(rep.lines[2].moves).find((m, i) => i > 6 && m.color === rep.userColor)!;
  const miss = (fen: string) => ({ fen, repertoire: 'london', source: 'book', misses: 1 }) as unknown as Mistake;
  // a miss at the start, which every line shares, is no line's hardest move; one further in is, on the lines that reach it
  const st = lineStats(rep, {}, [miss(new Chess().fen()), miss(own.before)]);
  assert.ok(st[2].hardest && st[2].hardest.label.endsWith(own.san));
  assert.ok(st.every((s) => !s.hardest || s.hardest.ply > 0));
  assert.ok(st.filter((s) => s.hardest).length < rep.lines.length);
}

console.log('check-review: all good');

// the moments "Next key moment" stops at: both sides' mistakes and great moves, where the repertoire ended, the last move
{
  const { momentsOf } = await import('../src/gameAnalysis.ts');
  const game = (...cls: string[]) => cls.map((c, ply) => ({ ply, cls: c, color: ply % 2 ? 'b' : 'w' })) as unknown as Parameters<typeof momentsOf>[0];
  const m = game('book', 'book', 'book', 'book', 'inaccuracy', 'blunder', 'miss', 'best', 'great', 'mistake', 'good');
  assert.deepEqual(momentsOf(m, 4, 11), [3, 5, 6, 8, 9, 10]); // no inaccuracies
  assert.deepEqual(momentsOf(m, 2, 11), [5, 6, 8, 9, 10]); // two known moves: no moment
  assert.deepEqual(momentsOf(game('good', 'best'), 0, 2), [1]); // no key moments, a very short game: the last move
  assert.deepEqual(momentsOf(game('good', 'blunder'), 0, 2), [1]); // the last move once
  assert.deepEqual(momentsOf(m.slice(0, 7), 4, 11), [3, 5, 6]); // still analyzing: what is known, not the end
  assert.deepEqual(momentsOf([], 0, 0), []);
}
