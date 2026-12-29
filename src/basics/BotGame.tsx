import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Chessboard, type Arrow } from 'react-chessboard';
import { Chess, validateFen, type Square } from 'chess.js';
import { BoardA11y, describePieces } from '../BoardA11y';
import { msg, tr, trKey } from '../i18n';
import { BLUE_ARROW, BOARD_THEME, LAST_MOVE, RED_ARROW, WRONG_MOVE } from '../chessUtils';
import { Engine, winPercent } from '../engine';
import { useEngineFailed } from '../useEngineFailed';
import { useClickToMove } from '../useClickToMove';
import { playSound, useMoveSound } from '../sound';
import { useFitBoard } from '../useFitBoard';
import { useSidePanel } from '../useSidePanel';
import { LEVELS, decide, rng, seedOf, thinkTime, type BotMemory, type Level } from './bot';
import { chooseLevel, recordGame, safetyOn, useBotRecord } from './botLevel';
import { count } from '../stats';
import { recordActiveDay } from '../daily';
import { moveCost, threatOf } from './engineFacts';
import { chooseMoments, momentMistakes, momentsLesson, type GameMove, type Moment } from './moments';
import { saveMistake } from '../mistakes';
import { FeedbackLink } from '../FeedbackLink';
import { revealAboveTabs } from '../revealAboveTabs';
import { praiseOfGame, type Praise } from './praise';
import LessonPlayer from './LessonPlayer';
import { explain, moveWords } from './explain';
import { factsOf, type Fact } from './facts';
import type { Exercise, Lesson } from './lessons';
import { PIECE_NAMES, game, illegalReason, legalMove, play } from './rules';
import { readSession, useStored, writeSession } from '../storage';
import { LESSONS } from './lessons';
import { go, useBackCloses } from '../nav';
import type { GameSummary } from '../chesscom';
import { lessonState, readProgress, useProgress } from './progress';
import { Stars } from './Stars';
import { cheapestTaker } from './see';
import { OPENING_MOVES, openingChecklist, openingNote, openingSoFar } from './opening';

/** What the safety question asks about: a move that leaves a piece to be won, or allows mate. */
const dangerOf = (fen: string, from: string, to: string) =>
  factsOf(fen, from, to).find((f) => f.kind === 'mateAllowed' || f.kind === 'hangsMoved' || f.kind === 'leftHanging' || f.kind === 'badTrade');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LAST: CSSProperties = { background: LAST_MOVE };
const DOT: CSSProperties = { background: 'radial-gradient(circle, rgba(0, 0, 0, 0.22) 24%, transparent 26%)' };
const LEVEL_NAMES: Record<Level, string> = {
  200: trKey('Bot 200 (beginner)'),
  400: trKey('Bot 400'),
  600: trKey('Bot 600'),
  800: trKey('Bot 800'),
  1000: trKey('Bot 1000'),
};
/** The take-backs of a game: one from 600 on. */
const undosOf = (level: number) => (level >= 600 ? 1 : Infinity);
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The move that leads from one position to the next ('?': none), each found once: a long game is not replayed at every render. */
const sansFound = new Map<string, string>();
function sanBetween(from: string, to: string): string {
  const pair = `${from}>${to}`;
  let san = sansFound.get(pair);
  if (san === undefined) sansFound.set(pair, (san = game(from).moves({ verbose: true }).find((x) => key(x.after) === key(to))?.san ?? '?'));
  return san;
}

type Result = { result: 'win' | 'loss' | 'draw'; reason: () => string };
type Feedback = { tone: 'ok' | 'error' | 'info'; text: () => string } | null;
type Phase = 'play' | 'bot' | 'confirm' | 'over';

/** How the game ended, if it did (the side to move in `fen` is the one stuck). */
function ending(fen: string, before: string[]): Result | null {
  const g = game(fen);
  const white = fen.split(' ')[1] === 'w';
  if (g.isCheckmate()) return white ? { result: 'loss', reason: () => tr('Checkmate: the bot won this one.') } : { result: 'win', reason: () => tr('Checkmate! You won.') };
  if (g.isStalemate()) return { result: 'draw', reason: () => tr('Stalemate: a draw.') };
  if (g.isInsufficientMaterial()) return { result: 'draw', reason: () => tr('A draw: nobody has enough pieces left to checkmate.') };
  if (Number(fen.split(' ')[4]) >= 100) return { result: 'draw', reason: () => tr('A draw: fifty moves without a capture or a pawn move.') };
  if ([...before, fen].filter((f) => key(f) === key(fen)).length >= 3) return { result: 'draw', reason: () => tr('A draw: the same position three times.') };
  return null;
}

const GAME_KEY = 'basics-game';
type KeptGame = {
  id: string; fen: string; before: string[]; last: [string, string] | null; hinted: number; undos: number | null; moves: GameMove[];
  gameId: string; mem: BotMemory;
};
/** The game of this lesson kept in this tab, if one was under way. */
function keptGame(id: string): KeptGame | null {
  const g = readSession<KeptGame | null>(GAME_KEY, null);
  // as this app keeps it (a tab restored after a new version can hold an older one): positions the board can draw, and
  // moves that are objects; a bad FEN took Basics down, a move that was a number broke the bot ("create property 'cost'")
  const fenOk = (f: unknown) => typeof f === 'string' && validateFen(f).ok;
  return g && g.id === id && Array.isArray(g.before) && g.before.length > 0 && g.before.every(fenOk) && fenOk(g.fen) &&
    Array.isArray(g.moves) && g.moves.every((m) => !!m && typeof m === 'object') && (!g.mem || typeof g.mem === 'object')
    ? g
    : null;
}

/** A whole game against the beginner bot (Basics, the lesson "Your first full game"), with help: hint, threat, undo. */
export default function BotGame({ lesson, ex, head, onBack, onFinish, onLesson, backLabel = trKey('Lessons'), onLessons, next }: {
  lesson: Lesson;
  ex: Exercise;
  head: ReactNode;
  onBack: () => void;
  onFinish: (stars: number) => void;
  onLesson?: (id: string) => void; // opens a lesson of Basics (the link of a moment)
  backLabel?: string; // the top row's way back (in Play: back to the choice of the tab)
  next?: () => void; // the next lesson, once the game is over (in Play: none)
  onLessons?: () => void; // the game's end, "Lessons": Basics' map (in Basics it is the way back)
}) {
  const record = useBotRecord();
  const level = record.level;
  const safety = safetyOn(record);
  // a game left in the middle (another tab, a reload, the phone closing the app) goes on where it was
  const [kept] = useState(() => keptGame(lesson.id));
  const engineFailed = useEngineFailed(); // the bot cannot answer: said, not "thinking" forever
  const [fen, setFen] = useState(kept?.fen ?? (ex.fen || START));
  const [before, setBefore] = useState<string[]>(kept?.before ?? []); // the position before each move of the game
  // a game kept while the bot was thinking (the learner left the tab, or reloaded, right after a move): the bot answers
  const botToMove = !!kept && kept.fen.split(' ')[1] === 'b';
  const [phase, setPhase] = useState<Phase>(botToMove ? 'bot' : 'play');
  // "Resign" ends the game for good: a first tap only asks (for 3 seconds), as "New game" does in Play
  const [confirmResign, setConfirmResign] = useState(false);
  useEffect(() => {
    if (!confirmResign) return;
    const id = window.setTimeout(() => setConfirmResign(false), 3000);
    return () => clearTimeout(id);
  }, [confirmResign]);
  const [result, setResult] = useState<(Result & { change: -1 | 0 | 1; firstWin: boolean }) | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [last, setLast] = useState<[string, string] | null>(kept?.last ?? null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [dots, setDots] = useState<string[]>([]);
  const [pending, setPending] = useState<{ from: string; to: string; fact: Fact } | null>(null);
  const [undos, setUndos] = useState(kept ? (kept.undos ?? Infinity) : undosOf(level));
  const [hinted, setHinted] = useState(kept?.hinted ?? 0);
  // the game's moves of the learner, each with its cost (found in the background); after the game, its moments
  const moves = useRef<GameMove[]>(kept?.moves ?? []);
  const costs = useRef<Promise<unknown>[]>([]);
  const [review, setReview] = useState<{ moments: Moment[]; praise: Praise | null; id: string } | 'looking' | null>(null);
  const [reviewing, setReviewing] = useState(false); // "find it yourself": the moments as a lesson
  const turn = useRef(0); // a new game or an undo makes the bot's search in progress void
  const gameId = useRef(kept?.gameId ?? `${Date.now()}`);
  const asked = useRef(false); // the safety question came up in this game
  // the opening game (lesson b3): ten moves of yours, a word on each, and the principles kept at the end
  const opening = ex.win === 'opening';
  const [checklist, setChecklist] = useState<ReturnType<typeof openingChecklist> | null>(null);
  // "how to think about a move", in every game after the lesson b4 (Checks, captures, threats); it can be hidden
  const progress = useProgress();
  const [thinkHidden, setThinkHidden] = useStored('basics-think-hidden', false);
  const b4 = LESSONS.find((l) => l.id === 'b4');
  const think = !thinkHidden && !!b4 && lessonState(b4, progress).stars !== null;
  const mem = useRef<BotMemory>(kept?.mem ?? { ply: 0, lastMistake: -99, seen: [] });
  const behind = useRef(0); // the bot's turns in a row far behind (it may resign from 800 on)
  const botEngine = useRef<Engine | null>(null);
  const coach = useRef<Engine | null>(null);
  const coachEngine = () => (coach.current ??= new Engine());
  // the costs of the moves of a game taken up again that were not known yet: found again, for the moments at the end
  useEffect(() => {
    if (!kept || opening) return;
    for (const m of moves.current) if (!m.cost) costs.current.push(moveCost(coachEngine(), m.fen, m.from, m.to).then((c) => { m.cost = c; }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // kept for this tab, on the learner's turn and while the bot thinks (leaving then lost the learner's last move, or
  // the whole game after the first one); a game over (or a new one) leaves nothing
  useEffect(() => {
    if (result || checklist || !before.length) return writeSession(GAME_KEY, null); // (the opening game ends with its checklist)
    if (phase !== 'play' && phase !== 'bot') return;
    const g: KeptGame = { id: lesson.id, fen, before, last, hinted, undos: Number.isFinite(undos) ? undos : null, moves: moves.current, gameId: gameId.current, mem: mem.current };
    writeSession(GAME_KEY, g);
  }, [fen, before, phase, result, checklist, hinted, undos, last, lesson.id]);
  useEffect(
    () => () => {
      turn.current++; // the bot's move on its way is not played here any more (a mate in it counted the loss now, and again when the game was taken up)
      botEngine.current?.terminate();
      coach.current?.terminate();
    },
    [],
  );
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  useMoveSound(fen);

  // the game's end on a tablet upright: its card under the buttons went past the screen's bottom
  const over = phase === 'over' && !!result;
  useEffect(() => {
    if (over) return revealAboveTabs(() => document.querySelector<HTMLElement>('.basics .basics-done'));
  }, [over]);

  const finish = (end: Result) => {
    turn.current++;
    setPhase('over');
    setArrows([]);
    // the opening game is not a game for the bot's level, nor for the counts of games
    const change = opening ? 0 : recordGame(end.result, asked.current);
    // three stars are a win's only: without them there was none before
    setResult({ ...end, change, firstWin: end.result === 'win' && !opening && (readProgress()[ex.id]?.best ?? 0) < 3 });
    if (!opening) {
      // the counts (each a "+1 today", nothing else), and a day of Basics for the streak
      count('bot_game_done');
      count('basics_first_game');
      if (end.result === 'win') count('basics_first_win');
      // by level, to see how often learners win (the aim at 200 and 400: half the games or more)
      const band = level <= 400 ? 'low' : 'high';
      if (end.result !== 'draw') count(`bot_${band}_${end.result}` as 'bot_low_win');
      else if (band === 'low') count('bot_low_draw'); // at 600 and up a draw is rare: not counted
      recordActiveDay();
      void lookBack();
    }
    onFinish(end.result === 'win' ? 3 : end.result === 'draw' ? 2 : 1);
    playSound(end.result === 'loss' ? 'error' : 'success', 0.1);
  };

  /** The game just ended, in the game review of My games (every move graded, a position to practice), as Play's
   *  "Review this game": its moves found again from the positions kept; Back returns here, to a new game. */
  const fromStart = before.length >= 2 && key(before[0]) === key(START);
  const sans = before.map((from, i) => sanBetween(from, before[i + 1] ?? fen)); // the moves so far
  const movesList = useRef<HTMLDivElement>(null);
  useEffect(() => { if (movesList.current) movesList.current.scrollTop = movesList.current.scrollHeight; }, [fen, feedback, confirmResign]);
  const reviewThisGame = () => {
    if (!result || !fromStart) return;
    const g = new Chess(START);
    for (const san of sans) {
      if (san === '?') break;
      g.move(san);
    }
    const game: GameSummary = {
      url: `local:${Date.now()}`,
      endTime: Date.now(),
      timeClass: 'rapid',
      rated: false,
      color: 'w',
      result: result.result,
      reason: result.result === 'win' ? 'win' : result.result === 'draw' ? 'agreed' : g.isCheckmate() ? 'checkmated' : 'resigned',
      opponent: tr(LEVEL_NAMES[level as Level]),
      opponentRating: 0,
      myRating: 0,
      opening: '',
      openingFull: '',
      moveCount: Math.ceil(g.history().length / 2),
      pgn: g.pgn(),
    };
    writeSession('review-game', game); // the review opens the game kept for this tab
    go({ screen: 'review', review: game.url, account: false, sheet: false, privacy: false, overlay: false });
  };

  /** After the game: its moments (each kept in My mistakes) and one move to praise. */
  const lookBack = async () => {
    const id = gameId.current;
    setReview('looking');
    const played = moves.current;
    const coach = coachEngine();
    // an engine that did not start has nothing to say of the game: the line goes ("Looking at your game…" stayed for good)
    const moments = await Promise.race([Promise.all(costs.current).then(() => chooseMoments(coach, played)), coach.gaveUp.then(() => null)]);
    if (id !== gameId.current) return; // a new game started meanwhile
    if (!moments) return setReview(null);
    momentMistakes(moments).forEach(saveMistake); // each moment comes back in My mistakes
    for (const m of moments) if (m.fact.kind === 'losesMaterial') count('explain_fallback'); // no fact found for sure: the plain sentence
    setReview({ moments, praise: praiseOfGame(played, moments), id });
  };

  const botTurn = async (f: string, hist: string[]) => {
    const my = ++turn.current;
    const started = performance.now();
    const engine = (botEngine.current ??= new Engine());
    const a = await engine.analyze(f, 'depth 8', 8);
    if (my !== turn.current) return;
    const lines = a.lines ?? [];
    mem.current.ply = hist.length;
    const r = rng(seedOf(gameId.current, hist.length));
    // far behind for long, from 800 on: the bot resigns (the low levels play on, so mating can be practised)
    const cp = a.mate !== null ? (a.mate > 0 ? 1500 : -1500) : a.cp ?? 0;
    behind.current = cp <= -1500 ? behind.current + 1 : 0;
    if (level >= 800 && behind.current >= 3 && hist.length >= 80) return finish({ result: 'win', reason: () => tr('The bot resigned. You won!') });
    const d = decide(f, lines, level as Level, r, mem.current);
    if (!d) return;
    await sleep(Math.max(0, thinkTime(r, lines, game(f).moves().length) - (performance.now() - started)));
    if (my !== turn.current) return;
    const p = play(f, d.uci.slice(0, 2), d.uci.slice(2, 4))!;
    if (d.why === 'mistake') mem.current.lastMistake = hist.length;
    mem.current.seen.push(key(p.fen));
    const nextBefore = [...hist, f];
    setBefore(nextBefore);
    setFen(p.fen);
    setLast([d.uci.slice(0, 2), d.uci.slice(2, 4)]);
    const end = ending(p.fen, nextBefore);
    if (end) return finish(end);
    // a piece of the learner's taken: said, not only seen
    const taken = p.move.captured;
    // and, when it can be taken back, that too (a queen lost in a trade is not lost: the learner may not see the answer)
    const back = taken && game(p.fen).moves({ verbose: true }).some((m) => m.to === p.move.to && m.captured);
    if (taken)
      setFeedback({
        tone: 'info',
        text: back
          ? () => tr(msg`The bot took your ${tr(PIECE_NAMES[taken])} on ${p.move.to}. You can take back.`, taken)
          : () => tr(msg`The bot took your ${tr(PIECE_NAMES[taken])} on ${p.move.to}.`, taken),
      });
    setPhase('play');
  };

  useEffect(() => {
    if (botToMove && kept) void botTurn(kept.fen, kept.before);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (from: string, to: string) => {
    const p = play(fen, from, to)!;
    const hist = [...before, fen];
    setBefore(hist);
    setFen(p.fen);
    setLast([from, to]);
    setArrows([]);
    setDots([]);
    setFeedback(null);
    setPending(null);
    // what the move cost, found in the background while the bot thinks: for the moments after the game
    const m: GameMove = { ply: before.length, fen, from, to, san: p.move.san, cost: null };
    moves.current = [...moves.current.filter((x) => x.ply < m.ply), m];
    if (!opening) costs.current.push(moveCost(coachEngine(), fen, from, to).then((c) => { m.cost = c; }));
    const end = ending(p.fen, hist);
    if (end) return finish(end);
    if (opening) {
      const n = before.length / 2 + 1; // your move number
      const note = openingNote(fen, from, to, n, openingSoFar(moves.current.slice(0, -1)).movedTo); // the moves before this one
      if (note) setFeedback({ tone: note.tone, text: () => tr(note.text) });
      if (n >= OPENING_MOVES) {
        // ten moves: what was kept of the principles (three stars for all four)
        turn.current++;
        const { castled, queenEarly } = openingSoFar(moves.current);
        const c = openingChecklist(p.fen, castled, queenEarly);
        setChecklist(c);
        setPhase('over');
        onFinish(c.kept === 4 ? 3 : c.kept === 3 ? 2 : 1);
        playSound('success', 0.1);
        return;
      }
    }
    setPhase('bot');
    void botTurn(p.fen, hist);
  };

  const onMove = (from: string, to: string): boolean => {
    if (phase !== 'play') return false;
    if (!legalMove(fen, from, to)) {
      setFeedback({ tone: 'info', text: () => tr(illegalReason(fen, from, to)) });
      setDots(game(fen).moves({ square: from as Square, verbose: true }).map((x) => x.to));
      setTimeout(() => setDots([]), 1800);
      playSound('error');
      return false;
    }
    // the safety question: a move that leaves a piece to be won (or allows mate) is asked about first
    if (safety) {
      const danger = dangerOf(fen, from, to);
      if (danger) {
        asked.current = true;
        count('safety_nudge');
        setPending({ from, to, fact: danger });
        setPhase('confirm');
        setFeedback({ tone: 'info', text: () => explain(danger, { ask: true }) }); // "Sure?" is the status line above it
        // who would take it, drawn (a trade that loses: who would take back); the move itself is tinted (squareStyles)
        const by = danger.kind === 'badTrade' ? cheapestTaker(play(fen, from, to)!.fen, to, 'b')?.square : 'by' in danger ? danger.by.square : null;
        const at = 'square' in danger ? danger.square : 'on' in danger ? danger.on : null;
        setArrows(by && at ? [{ startSquare: by, endSquare: at, color: RED_ARROW }] : []);
        return false;
      }
    }
    apply(from, to);
    return true;
  };

  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(fen, (c) => c === 'w' && phase === 'play', onMove);

  const newGame = () => {
    turn.current++;
    botEngine.current?.cancel();
    gameId.current = `${Date.now()}`;
    mem.current = { ply: 0, lastMistake: -99, seen: [] };
    behind.current = 0;
    asked.current = false;
    setFen(ex.fen || START);
    setBefore([]);
    setPhase('play');
    setResult(null);
    setFeedback(null);
    setLast(null);
    setArrows([]);
    setPending(null);
    moves.current = [];
    costs.current = [];
    setReview(null);
    setReviewing(false);
    setHinted(0);
    setUndos(undosOf(level));
    setChecklist(null);
  };

  /** Back to before the learner's last move (and the bot's answer to it, if it came). */
  const undo = () => {
    if (undos <= 0 || !before.length) return;
    const back = phase === 'bot' ? 1 : 2;
    if (before.length < back) return;
    turn.current++;
    botEngine.current?.cancel();
    setFen(before[before.length - back]);
    setBefore(before.slice(0, before.length - back));
    moves.current = moves.current.filter((x) => x.ply < before.length - back);
    setLast(null);
    setArrows([]);
    setFeedback(null);
    setPhase('play');
    setUndos((u) => u - 1);
  };

  // what is on the board now: an answer of the engine that comes after the next move is about a position that is gone
  // (on a slow phone its arrow was drawn on the new one)
  const shownNow = useRef('');
  shownNow.current = `${phase}|${fen}`;
  const showThreat = async () => {
    const at = shownNow.current;
    setFeedback({ tone: 'info', text: () => tr('Looking…') });
    const t = await threatOf(coachEngine(), fen);
    if (shownNow.current !== at) return;
    if (!t) return setFeedback({ tone: 'info', text: () => tr('You are in check: get out of it first.') });
    if (!t.uci) {
      setArrows([]);
      return setFeedback({ tone: 'info', text: () => tr('No big threat right now. Look for your best move.') });
    }
    setArrows([{ startSquare: t.uci.slice(0, 2), endSquare: t.uci.slice(2, 4), color: RED_ARROW }]);
    const sq = t.uci.slice(2, 4);
    setFeedback({
      tone: 'info',
      text: t.mates
        ? () => tr(msg`The bot threatens checkmate: ${moveWords(t.san)}.`)
        : () => tr(msg`The bot threatens ${moveWords(t.san)}: your ${tr(PIECE_NAMES[t.takes!])} on ${sq} is in danger.`, t.takes!),
    });
  };

  const hint = async () => {
    const at = shownNow.current;
    const level2 = hinted >= 1;
    setHinted((h) => h + 1);
    if (!level2) return setFeedback({ tone: 'info', text: () => tr('Look first for checks, captures and threats: yours and the bot’s.') });
    // the best move the safety question would not ask about (a hint that is then called unsafe confuses): among the
    // engine's best lines, the first one that is safe and close to the best; else the best
    const a = await coachEngine().analyze(fen, 'depth 10', 5);
    if (!a.bestMove || shownNow.current !== at) return;
    const lines = a.lines?.length ? a.lines : [];
    const top = lines.length ? winPercent(lines[0]) : 0;
    const safe = lines.find((l) => l.uci && top - winPercent(l) <= 10 && !dangerOf(fen, l.uci.slice(0, 2), l.uci.slice(2, 4)));
    const uci = safe?.uci ?? a.bestMove;
    setArrows([{ startSquare: uci.slice(0, 2), endSquare: uci.slice(2, 4), color: BLUE_ARROW }]);
    setFeedback({ tone: 'info', text: () => tr('The blue arrow shows a good move.') });
  };

  const squareStyles: Record<string, CSSProperties> = {};
  if (last) for (const s of last) squareStyles[s] = LAST;
  for (const [s, st] of Object.entries(clickStyles)) squareStyles[s] = { ...squareStyles[s], ...st };
  // "Sure?": the move asked about, from and to (the piece is still where it was)
  if (phase === 'confirm' && pending) for (const s of [pending.from, pending.to]) squareStyles[s] = { ...squareStyles[s], background: WRONG_MOVE };
  for (const d of dots) squareStyles[d] = { ...squareStyles[d], ...DOT };
  const moveNo = Math.floor(before.length / 2) + 1;
  const marks = useMemo(() => ({}), []);
  const momentLesson = useMemo(() => (review && review !== 'looking' ? momentsLesson(review.moments, review.id) : null), [review]);

  const status =
    phase === 'over' && checklist
      ? tr(msg`Ten moves: ${`${checklist.kept}/4`} principles kept`)
      : phase === 'over' && result
      ? result.result === 'win'
        ? tr('You won!')
        : result.result === 'draw'
          ? tr('A draw')
          : tr('The bot won')
      : phase === 'bot'
        ? engineFailed ? tr('The engine did not load') : tr('The bot is thinking…')
        : phase === 'confirm'
          ? tr('Sure?')
          : tr('Your move', 'basics');

  // "find it yourself": the moments of the game, one after the other (back: to the end of the game)
  if (reviewing && momentLesson)
    return (
      <>
        <BackToGame onBack={() => setReviewing(false)} />
        <LessonPlayer
          key={momentLesson.exercises[0].id}
          lesson={momentLesson}
          head={head}
          backLabel={trKey('The game')}
          onBack={() => setReviewing(false)}
          onExercise={() => {}}
          onSkip={() => {}}
          onLesson={onLesson}
        />
      </>
    );

  const levelLocked = before.length > 0 && phase !== 'over';

  return (
    <div className="basics screen" data-exercise={ex.id}>
      <header className="stage-head">
        {head}
        <button className="ghost basics-back" onClick={onBack} aria-label={tr(backLabel)} title={tr(backLabel)}>
          ‹<span className="basics-back-label"> {tr(backLabel)}</span>
        </button>
        {/* (in Play every game is one more, not "your first full game") */}
        <span className="basics-title">{onLessons ? tr('Play against the bot') : tr(lesson.title)}</span>
        {/* in a game the level is fixed: a tap on it (or a focus) says why, where it was silently off */}
        <span className="basics-level">
          <select
            className="basics-level-select"
            aria-label={tr('The bot’s level')}
            value={level}
            disabled={levelLocked}
            onChange={(e) => {
              const l = Number(e.target.value) as Level;
              chooseLevel(l);
              setUndos(undosOf(l)); // chosen before the game began: its take-backs are this level's
            }}
          >
            {LEVELS.map((l) => (
              <option key={l} value={l}>{tr(LEVEL_NAMES[l])}</option>
            ))}
          </select>
          {levelLocked && (
            <button
              className="basics-level-why"
              aria-label={`${tr('The bot’s level')}: ${tr(LEVEL_NAMES[level as Level])}. ${tr('The level changes for the next game.')}`}
              onClick={() => setFeedback({ tone: 'info', text: () => tr('The level changes for the next game.') })}
            />
          )}
        </span>
      </header>
      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          <div className="board" translate="no">
            <Chessboard
              options={{
                id: 'basics',
                position: fen,
                boardOrientation: 'white',
                onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
                onSquareClick,
                squareStyles,
                arrows,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) => phase === 'play' && piece.pieceType[0] === 'w',
              }}
            />
            <BoardA11y id="basics" fen={fen} selected={selected} onCancel={clearSelection} marks={marks} hint={feedback?.text()} lastMove={last?.join('-')} reading />
          </div>
        </div>
        <aside ref={panelRef}>
          <div className="panel-info">
            <div className={phase === 'bot' && !engineFailed ? 'status status-checking' : phase === 'confirm' || phase === 'bot' ? 'status status-paused' : phase === 'over' && result?.result !== 'win' ? 'status status-neutral' : 'status status-user'}>
              <span className="status-dot" aria-hidden />
              <span className="status-text">{status}</span>
              <span className="pill">{opening ? tr(msg`Move ${`${Math.min(moveNo, OPENING_MOVES)}/${OPENING_MOVES}`}`) : tr(msg`Move ${moveNo}`)}</span>
              {/* on a phone "On the board" is here: under the buttons it was behind the tab bar */}
              <button className="ghost basics-speak bot-on-board-icon" onClick={() => setFeedback({ tone: 'info', text: () => describePieces(fen) })} aria-label={tr('On the board')} title={tr('On the board')}>
                <span aria-hidden>👁</span>
              </button>
            </div>
            {before.length === 0 && phase === 'play' && !feedback && (
              <div className="card notice basics-intro">
                {/* the lesson's name (on a phone on its side it is whole in the header; in Play the game is not a lesson) */}
                {!onLessons && <strong className="bot-intro-title">{tr(lesson.title)}</strong>}
                <span>{tr(ex.rules ?? lesson.intro)}</span>
                {/* on a phone the level is in the header's list and the status says "Your move": the line was cut */}
                <span className="muted basics-intro-vs">{tr(msg`You play White against ${tr(LEVEL_NAMES[level as Level])}.`)}</span>
              </div>
            )}
            {/* the first tap of Resign: the card says what the second does (the panel was left empty, the button "Resign?") */}
            {confirmResign && phase !== 'over' && (
              <div className="card notice basics-resign-ask" role="status">
                <span>{tr('Tap again to resign. The bot makes mistakes too.')}</span>
              </div>
            )}
            {feedback && phase !== 'over' && (
              <div className={`card ${feedback.tone === 'error' ? 'feedback tone-error' : 'notice'}`}>
                <span>{feedback.text()}</span>
              </div>
            )}
            {/* the game's moves, on a computer only: the panel had half of it empty. In the text's slot, so the buttons stay */}
            {phase !== 'over' && sans.length > 0 && (
              <div className="bot-moves" dir="ltr" translate="no" ref={movesList}>
                {Array.from({ length: Math.ceil(sans.length / 2) }, (_, n) => (
                  <Fragment key={n}>
                    <span className="bot-moves-pair">
                      <span className="move-no">{n + 1}.</span>
                      {sans.slice(2 * n, 2 * n + 2).map((san, i) => (
                        <Fragment key={i}>{' '}<span className={2 * n + i === sans.length - 1 ? 'last' : undefined}>{san}</span></Fragment>
                      ))}
                    </span>{' '}
                  </Fragment>
                ))}
              </div>
            )}
            {phase === 'over' && checklist && (
              <div className="card notice basics-done tone-ok">
                <ul className="basics-checklist">
                  <li className={checklist.center ? 'placement-ok' : 'placement-miss'}><span aria-hidden>{checklist.center ? '✓' : '✗'}</span> {tr('A pawn in the center')}</li>
                  <li className={checklist.pieces >= 3 ? 'placement-ok' : 'placement-miss'}><span aria-hidden>{checklist.pieces >= 3 ? '✓' : '✗'}</span> {tr(msg`Knights and bishops out: ${`${checklist.pieces}/4`}`)}</li>
                  <li className={checklist.castled ? 'placement-ok' : 'placement-miss'}><span aria-hidden>{checklist.castled ? '✓' : '✗'}</span> {tr('Castled')}</li>
                  <li className={checklist.queenHome ? 'placement-ok' : 'placement-miss'}><span aria-hidden>{checklist.queenHome ? '✓' : '✗'}</span> {tr('The queen did not come out early')}</li>
                </ul>
              </div>
            )}
            {phase === 'over' && result && (
              <div className={`card notice basics-done bot-done ${result.result === 'loss' ? '' : 'tone-ok'}`}>
                {/* a win: its three stars, as a lesson's end has (large and first where a phone has the room) */}
                {result.result === 'win' && <div className="lesson-done-stars" aria-hidden><Stars n={3} /></div>}
                <strong className="bot-done-title">
                  <span className={result.result === 'win' ? 'lesson-done-title' : undefined}>{result.reason()}</span>
                  {result.result === 'win' && <span className="lesson-done-inline-stars"><Stars n={3} /></span>}
                  {/* on a phone "Tell us" is here: under the buttons it was behind the tab bar */}
                  <FeedbackLink where={`bot:${level}`} label={tr('Tell us')} className="feedback-in-card" />
                </strong>
                {result.firstWin && <span>{tr('Your first win against the bot!')}</span>}
                {result.change === 1 && <span>{tr(msg`You move up: next game against ${tr(LEVEL_NAMES[level as Level])}.`)}</span>}
                {result.change === -1 && <span>{tr(msg`Next game against ${tr(LEVEL_NAMES[level as Level])}: a little easier.`)}</span>}
                {review === 'looking' && <span className="muted">{tr('Looking at your game…')}</span>}
                {review && review !== 'looking' && review.praise && <span className="basics-praise">👍 {review.praise.text()}</span>}
                {/* the moments, and the game graded move by move as after a game in Play, on one line: as a line of its
                    own (44px for a finger) the link put the card 39px past its slot on a phone, the verdict scrolled away */}
                {(review && review !== 'looking') || (!opening && fromStart) ? (
                  <span className="bot-moments-line">
                    {review && review !== 'looking' && (
                      <span className="muted">
                        {review.moments.length === 0
                          ? tr('No big mistakes in this game.')
                          : review.moments.length === 1
                            ? tr('1 moment to look at again: find a better move.')
                            : tr(msg`${review.moments.length} moments to look at again: find a better move.`)}
                      </span>
                    )}
                    {!opening && fromStart && (
                      <>
                        {' '}
                        <button className="link bot-review-game" onClick={reviewThisGame}>{tr('Review this game ›')}</button>
                      </>
                    )}
                  </span>
                ) : null}
              </div>
            )}
          </div>
          <div className="panel-buttons">
            {/* the game's four buttons in one row on a phone: "Resign" was on a second row, behind the tab bar */}
            <div className={phase === 'over' || (phase === 'confirm' && pending) ? 'buttons' : 'buttons bot-buttons'}>
              {phase === 'over' ? (
                <>
                  {review && review !== 'looking' && review.moments.length > 0 ? (
                    <>
                      <button className="primary basics-moments-go" onClick={() => { count('basics_moments_opened'); setReviewing(true); }}>{tr('Find it yourself')}</button>
                      <button onClick={newGame}>{tr('Play again')}</button>
                      {/* on to the next lesson, in place of "Lessons" (Back in the header goes there) */}
                      {next && <button className="quiet" onClick={next}>{tr('Next lesson')}</button>}
                    </>
                  ) : (
                    <>
                      {/* the game ends its lesson: on to the next one, as at the end of any other */}
                      {next && <button className="primary" onClick={next}>{tr('Next lesson')}</button>}
                      <button className={next ? '' : 'primary'} onClick={newGame}>{tr('Play again')}</button>
                    </>
                  )}
                  {!(next && review && review !== 'looking' && review.moments.length > 0) && <button className="quiet" onClick={onLessons ?? onBack}>{tr('Lessons')}</button>}
                </>
              ) : phase === 'confirm' && pending ? (
                <>
                  <button className="primary" onClick={() => { setPhase('play'); setPending(null); setFeedback(null); setArrows([]); }}>{tr('Think again')}</button>
                  <button onClick={() => apply(pending.from, pending.to)}>{tr('Play it anyway')}</button>
                </>
              ) : (
                <>
                  <button onClick={hint} disabled={phase !== 'play'} title={tr('Hint')}>💡 {tr('Hint')}</button>
                  <button onClick={showThreat} disabled={phase !== 'play'} title={tr('What does the bot threaten?')}>⚠ {tr('Threat?')}</button>
                  <button onClick={undo} disabled={undos <= 0 || before.length < 2 || phase === 'confirm'} title={undos === Infinity ? tr('Take back your move') : tr('Take back your move (once a game)')}>↶ {tr('Undo')}</button>
                  <button
                    className={confirmResign ? 'quiet basics-resign confirm-new' : 'quiet basics-resign'}
                    disabled={before.length < 2} // no game yet: it completed the lesson, and was a loss against the bot
                    onClick={() => {
                      if (!confirmResign) return setConfirmResign(true);
                      setConfirmResign(false);
                      count('bot_resign');
                      finish({ result: 'loss', reason: () => tr('You resigned. Next time, play on: the bot makes mistakes too.') });
                    }}
                  >
                    🏳 {confirmResign ? tr('Resign?') : tr('Resign')}
                  </button>
                </>
              )}
            </div>
            <button className="link basics-on-board" onClick={() => setFeedback({ tone: 'info', text: () => describePieces(fen) })}>👁 {tr('On the board')}</button>
            {/* under the buttons on a computer; on a phone in the end card's title (here it was behind the tab bar) */}
            {phase === 'over' && result && <FeedbackLink where={`bot:${level}`} className="feedback-under" />}
            {think && phase !== 'over' && (
              <p className="basics-think muted">
                {tr('Before you move: what does the bot threaten? Any checks, captures, threats for you? Is your move safe?')}
                <button className="link" onClick={() => setThinkHidden(true)} aria-label={tr('Hide')} title={tr('Hide')}>✕</button>
              </p>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}

/** "Find it yourself" in the history: the phone's Back returns to the end of the game, like the button on the screen
 *  (the game over is not kept, so going on to the lessons lost it). */
function BackToGame({ onBack }: { onBack: () => void }) {
  useBackCloses(onBack);
  return null;
}
