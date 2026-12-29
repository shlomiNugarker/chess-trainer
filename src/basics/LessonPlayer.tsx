import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Chessboard, type Arrow } from 'react-chessboard';
import type { Square } from 'chess.js';
import { BoardA11y, describePieces } from '../BoardA11y';
import { msg, tr, trKey } from '../i18n';
import { BLUE_ARROW, BOARD_THEME, GREEN_ARROW, LAST_MOVE, RED_ARROW, WRONG_MOVE } from '../chessUtils';
import { useClickToMove } from '../useClickToMove';
import { playSound, useMoveSound } from '../sound';
import { useFitBoard } from '../useFitBoard';
import Loading from '../Loading';
import { useSidePanel } from '../useSidePanel';
import { LESSONS, type Exercise, type Lesson } from './lessons';
import { readSession, writeSession } from '../storage';
import { readProgress } from './progress';
import { Stars } from './Stars';
import { defendersOf } from './see';
import { saveMistake } from '../mistakes';
import { count } from '../stats';
import { FeedbackLink } from '../FeedbackLink';
import { revealAboveTabs } from '../revealAboveTabs';
import { isSpeaking, speak, stopSpeaking, useCanSpeak } from '../speech';
import { explain } from './explain';
import { factsOf, type Fact } from './facts';
import { danger, meets, replyFor, whyNot } from './judge';
import { kingReply, pawnWarReply, battleReply, game, illegalReason, isProtected, legalMove, missText, PIECE_NAMES, whiteIsStuck, pawnsReply, piecesOf, play, solveStars, withTurn } from './rules';

const average = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

type Feedback = { tone: 'ok' | 'error' | 'info'; text: () => string } | null; // said at render: it follows a change of language
type Phase = 'play' | 'wait' | 'wrong' | 'solved';
type Line = [string, string];

const STAR: CSSProperties = { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' };
const STAR_ON_ARROW: CSSProperties = { ...STAR, zIndex: 21 }; // an arrow (20) ends on the star: its head covered it
const PICKED: CSSProperties = { background: 'rgba(95, 179, 107, 0.55)' };
const HINT_SQUARE: CSSProperties = { boxShadow: 'inset 0 0 0 4px rgba(106, 167, 232, 0.9)' };
const BotGame = lazy(() => import('./BotGame')); // a game against the bot inside a lesson: its code when it opens
const DOT: CSSProperties = { background: 'radial-gradient(circle, rgba(0, 0, 0, 0.22) 24%, transparent 26%)' };
const LAST: CSSProperties = { background: LAST_MOVE };
const MAX_PLIES = 60; // a battle that goes on and on ends as a draw

/** "Only the rook moves here", said as soon as another piece is tapped. */
const ONLY: Record<string, string> = {
  r: trKey('In this exercise, move only the rook.'),
  n: trKey('In this exercise, move only the knight.'),
  b: trKey('In this exercise, move only the bishop.'),
  q: trKey('In this exercise, move only the queen.'),
  k: trKey('In this exercise, move only the king.'),
  p: trKey('In this exercise, move only the pawns.'),
};

/** A white piece taken in the battle: said with the piece's own word (the sentence agrees with it in every language). */
function takenText(piece: string, square: string, guarded: boolean): string {
  if (guarded)
    return piece === 'r'
      ? tr(msg`Black took your rook on ${square}. It was protected: take back!`)
      : piece === 'p'
        ? tr(msg`Black took your pawn on ${square}. It was protected: take back!`)
        : tr(msg`Black took your piece on ${square}. It was protected: take back!`);
  return piece === 'r'
    ? tr(msg`Your rook on ${square} was taken: nothing protected it.`)
    : piece === 'p'
      ? tr(msg`Your pawn on ${square} was taken: nothing protected it.`)
      : tr(msg`Your piece on ${square} was taken: nothing protected it.`);
}

/**
 * What a wrong move lacks that every right answer has: a check, or a capture ("That move does not give check."), so a
 * move nothing was written for still says something more than "not this one". Null when there is no such thing.
 */
function missing(ex: Exercise, before: string, to: string, after: string): string | null {
  if (!Array.isArray(ex.answers) || !ex.answers.length) return null;
  const outs = ex.answers.map((a) => ({ a, res: play(before, a.slice(0, 2), a.slice(2, 4)) }));
  if (outs.some((o) => !o.res)) return null;
  if (outs.every((o) => game(o.res!.fen).inCheck()) && !game(after).inCheck()) return tr('That move does not give check.');
  const board = game(before);
  if (outs.every((o) => !!board.get(o.a.slice(2, 4) as Square)) && !board.get(to as Square)) return tr('That move captures nothing.');
  return null;
}

/** Where a line begins: its position, after the opponent's first move when there is one. */
const lineStart = (ex: Exercise) => (ex.pre ? play(ex.fen, ex.pre.slice(0, 2), ex.pre.slice(2, 4))!.fen : game(ex.fen).fen());

const AT_KEY = 'basics-at';
const EXAM_KEY = 'basics-exam';

/** A lesson of the map (not the placement test, a mixed review or the moments of a game): it can be resumed. */
const resumable = (lesson: Lesson, exam: boolean) => !exam && LESSONS.some((l) => l.id === lesson.id);

/**
 * Where a lesson opens: where it was left in this session, or else at its first exercise never solved when some
 * are (the stars of the ones before are their best ones); from the start when it was finished or never begun.
 */
function resumeAt(lesson: Lesson, exam: boolean): { idx: number; stars: number[]; answers?: boolean[]; gap?: boolean } {
  if (exam) {
    // the placement test left in the middle: on from the next position, with the answers given
    const e = readSession<{ id: string; answers: boolean[] } | null>(EXAM_KEY, null);
    const ok = e && e.id === lesson.id && Array.isArray(e.answers) && e.answers.every((a) => typeof a === 'boolean');
    return ok && e.answers.length > 0 && e.answers.length < lesson.exercises.length ? { idx: e.answers.length, stars: [], answers: e.answers } : { idx: 0, stars: [] };
  }
  if (!resumable(lesson, exam)) return { idx: 0, stars: [] };
  const n = lesson.exercises.length;
  const p = readProgress();
  const first = lesson.exercises.findIndex((e) => !p[e.id]);
  // an exercise never solved, and a later one that was: the lesson was begun when its order was another one (lesson 1
  // begins with the king since 29.12.2026), and a place kept as a number is not the exercise that was left there
  const gapBefore = (i: number) => first >= 0 && first < i && lesson.exercises.slice(i).some((e) => p[e.id]);
  const at = readSession<{ id: string; idx: number; stars: number[] } | null>(AT_KEY, null);
  if (at && at.id === lesson.id && Number.isInteger(at.idx) && at.idx > 0 && at.idx < n && Array.isArray(at.stars) && at.stars.length === at.idx && !gapBefore(at.idx))
    return { idx: at.idx, stars: at.stars };
  const gap = first >= 0 && lesson.exercises.slice(first).some((e) => p[e.id]);
  if (first <= 0) return { idx: 0, stars: [], gap };
  return { idx: first, stars: lesson.exercises.slice(0, first).map((e) => p[e.id].best), gap };
}

/**
 * A lesson: its exercises one after the other, on one board. `onExercise` is told the stars of each one solved (the
 * progress keeps the best); `next` opens the next lesson (none: the next ones are not built yet).
 */
/** The exercises whose answer is a move (its hint: the piece, then the arrow). */
const MOVE_KINDS: string[] = ['stars', 'find', 'line', 'avoid'];
/** The move a hint shows: the first of a way to the stars, one that meets the rule or is the answer, the line's next. */
function answerMove(ex: Exercise, fen: string, left: string[], step: number): Line | null {
  if (ex.kind === 'stars') return solveStars(fen, left, ex.captureAll, ex.only)?.first ?? null;
  if (ex.kind === 'find' && typeof ex.answers === 'string') {
    const rule = ex.answers;
    const m = game(fen).moves({ verbose: true }).find((x) => meets(fen, x.from, x.to, rule));
    return m ? [m.from, m.to] : null;
  }
  if (ex.kind === 'find' && ex.answers?.[0]) return [ex.answers[0].slice(0, 2), ex.answers[0].slice(2, 4)];
  if (ex.kind === 'line' && ex.line?.[step]) return [ex.line[step].slice(0, 2), ex.line[step].slice(2, 4)];
  if (ex.kind === 'avoid') {
    const safe = game(fen).moves({ verbose: true }).find((m) => !ex.refutes?.[m.from + m.to]);
    return safe ? [safe.from, safe.to] : null;
  }
  return null;
}

export default function LessonPlayer({ lesson, head, next, nextLesson, onBack, onExercise, onSkip, exam, backLabel = trKey('Lessons'), onLesson }: {
  lesson: Lesson;
  head: ReactNode;
  next?: () => void;
  nextLesson?: Lesson; // said on the end card: what comes next
  onBack: () => void;
  backLabel?: string; // where Back goes ("Lessons"; the moments of a game: "The game")
  onLesson?: (id: string) => void; // opens another lesson (the link of a moment of a game)
  onExercise: (id: string, stars: number) => void;
  onSkip: () => void; // "already know this": the lesson counts as done
  /** The placement test: one answer per position (right or wrong, the next one comes), no hint; told the answers at the end. */
  exam?: (right: boolean[]) => void;
}) {
  // a lesson left in the middle (another tab, a reload, the phone closing the app) opens where it was left
  const [start] = useState(() => resumeAt(lesson, !!exam));
  const [idx, setIdx] = useState(start.idx);
  const ex: Exercise | undefined = lesson.exercises[idx];
  const [fen, setFen] = useState(lesson.exercises[start.idx].fen);
  const [left, setLeft] = useState<string[]>(lesson.exercises[start.idx].stars ?? []);
  const [moves, setMoves] = useState(0);
  const [fails, setFails] = useState(0);
  const [hint, setHint] = useState(0); // the most help asked for in this exercise (it costs stars)
  const [hintShown, setHintShown] = useState(0); // the help on the board now: gone after the next move
  const [phase, setPhase] = useState<Phase>('play');
  const [waiting, setWaiting] = useState<() => string>(() => () => '');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [dots, setDots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  // a wrong square or piece tapped, tinted while its message shows ("That is a1." marked nothing): until the next tap
  const [missed, setMissed] = useState<string | null>(null);
  const [stars, setStars] = useState<number[]>(start.stars);
  const [firstWrong, setFirstWrong] = useState<{ san: string; fen: string; right?: string } | null>(null); // the first wrong move of this exercise, for My mistakes: where it was played, and (a line) the line's move there
  // "Already know this?": a few exercises of the lesson; all of them right at once, and the lesson is done
  const [test, setTest] = useState<number[] | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [testOver, setTestOver] = useState<number | null>(null); // the exercise where a quick check ended without passing: said there, and the lesson begins
  /** Where the lesson begins after a quick check not passed: its first exercise never solved (it went on from the mistake, to
   *  "Lesson complete" with the first ones never seen). */
  const firstUnsolved = () => Math.max(0, lesson.exercises.findIndex((e) => !readProgress()[e.id]));
  const testable = lesson.exercises.map((e, i) => (e.kind !== 'game' ? i : -1)).filter((i) => i >= 0).slice(-3);
  const [starNote, setStarNote] = useState<string | null>(null); // why fewer than three stars
  const [last, setLast] = useState<Line | null>(null); // the last move on the board, by either side
  const [shown, setShown] = useState<Line | null>(null); // an arrow that explains a mistake (who guards, who took)
  const [flash, setFlash] = useState(false); // the star blinks after a try that missed it
  const [answers, setAnswers] = useState<boolean[]>(start.answers ?? []); // the placement test: right or wrong, position by position
  useEffect(() => {
    if (exam) writeSession(EXAM_KEY, answers.length && answers.length < lesson.exercises.length ? { id: lesson.id, answers } : null);
  }, [exam, lesson, answers]);
  const [step, setStep] = useState(0); // a line: the index of your next move in it
  const [stepFen, setStepFen] = useState(lesson.exercises[start.idx].fen); // a line: the position of your next move (a retry starts there)
  // where this lesson is, for the next time it opens in this session
  useEffect(() => {
    if (resumable(lesson, !!exam)) writeSession(AT_KEY, { id: lesson.id, idx, stars });
  }, [lesson, exam, idx, stars]);
  const timers = useRef<number[]>([]);
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  useMoveSound(fen);
  // read aloud (a button, never by itself): what the text slot says now
  const canSpeak = useCanSpeak();
  const infoRef = useRef<HTMLDivElement>(null);
  useEffect(() => stopSpeaking, []);
  // opened from a button that is gone now (the welcome's answer, a lesson on the map): the focus would fall to the page's
  // top; it goes to what the exercise asks, so the keyboard and a screen reader start there
  useEffect(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    infoRef.current?.querySelector<HTMLElement>('.status-text')?.focus({ preventScroll: true });
  }, [lesson.id]);
  const readAloud = () => {
    if (isSpeaking()) return stopSpeaking();
    let text = infoRef.current?.innerText ?? '';
    // the links of the card ("Already know this?") are not what is being taught
    for (const b of infoRef.current?.querySelectorAll('button') ?? []) if (b.innerText.trim()) text = text.replace(b.innerText, ' ');
    text = text.replace(/[★☆]|🔊/gu, ' ').replace(/\s*\n\s*/g, '. ').replace(/([.?!:])(\s*\.)+/g, '$1').trim();
    if (!text) return;
    count('speak_used');
    // a question: its answers are on the buttons, and a child who does not read cannot choose without hearing them
    const answers = ex?.kind === 'choice' && phase === 'play' ? (ex.options ?? []).map((o) => `${tr(o.label)}.`).join(' ') : '';
    speak(`${text} ${answers}`.trim());
  };

  const clearBoard = (keepFeedback = false) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setMoves(0);
    setPhase('play');
    if (!keepFeedback) setFeedback(null);
    setDots([]);
    setPicked([]);
    setMissed(null);
    setLast(null);
    setShown(null);
    setFlash(false);
    setHintShown(0);
  };

  const begin = (i: number) => {
    const e = lesson.exercises[i];
    setIdx(i);
    if (!e) return;
    clearBoard();
    setFirstWrong(null);
    setFen(e.fen);
    setLeft(e.stars ?? []);
    setFails(0);
    setHint(0);
    setStep(0);
    setStepFen(e.fen);
    if (e.kind === 'line' && e.pre) {
      // a puzzle starts with the opponent's move, played on the board: you see what happened
      const pre = e.pre;
      setPhase('wait');
      setWaiting(() => () => tr('Black is moving…'));
      later(700, () => {
        const res = play(e.fen, pre.slice(0, 2), pre.slice(2, 4))!;
        setFen(res.fen);
        setStepFen(res.fen);
        setLast([pre.slice(0, 2), pre.slice(2, 4)]);
        setPhase('play');
      });
    }
  };
  /**
   * On to the next exercise. In a lesson taken up with a gap (`resumeAt`), to the next one never solved: the ones
   * between keep their best stars, and are not asked again.
   */
  const goOn = () => {
    const p = readProgress();
    const to = start.gap ? lesson.exercises.findIndex((e, i) => i > idx && !p[e.id]) : idx + 1;
    if (to <= idx + 1) return begin(idx + 1);
    setStars((s) => [...s, ...lesson.exercises.slice(idx + 1, to).map((e) => p[e.id].best)]);
    begin(to);
  };
  // a lesson (or a review) that opens with a puzzle: its first move is played as for any other
  useEffect(() => {
    if (lesson.exercises[start.idx].kind === 'line') begin(start.idx);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * The same exercise again, from its start (what was learned from the mistake — fails, hints — stays). `keepFeedback`:
   * the board goes back by itself, and why the move missed stays until the next move, hint or illegal try.
   */
  const retry = (keepFeedback = false) => {
    if (!ex) return;
    clearBoard(keepFeedback);
    if (ex.kind === 'line') {
      // a line goes on from your move that missed, not from its start
      setFen(stepFen);
      return;
    }
    setFen(ex.fen);
    setLeft(ex.stars ?? []);
  };

  /** "Start over": a line from its first move (after a wrong one, "Try again" goes on from where it was). */
  const startOver = () => {
    retry();
    if (ex?.kind !== 'line') return;
    const start = lineStart(ex);
    setStep(0);
    setStepFen(start);
    setFen(start);
  };

  /** Once more for three stars: the last result is taken back, and the exercise starts clean. */
  const redo = () => {
    setStars((s) => s.slice(0, -1));
    begin(idx);
  };

  /** After a quick check not passed, its answer read: the lesson, with the best stars of the exercises before. */
  const toLesson = () => {
    const first = firstUnsolved();
    const p = readProgress();
    setTestOver(null);
    setStars(lesson.exercises.slice(0, first).map((e) => p[e.id]?.best ?? 1));
    begin(first);
  };

  /** The placement test: an answer given, the next position comes (or the end, with all the answers). */
  const examAnswer = (right: boolean, unknown = false) => {
    const all = [...answers, right];
    setAnswers(all);
    setPhase('wait');
    setWaiting(() => () => (right ? tr('Right.') : unknown ? tr('That is fine. On we go…') : tr('Not quite')));
    if (unknown) setFeedback(null);
    else if (right) playSound('success', 0.1);
    else playSound('error');
    // the last one stays a little longer: its answer is seen on the board before the result
    const last = idx === lesson.exercises.length - 1;
    later(unknown || (right && !last) ? 900 : 1800, () => (last ? exam?.(all) : begin(idx + 1)));
  };

  const solved = (movesUsed: number) => {
    if (!ex) return;
    if (exam) {
      setFeedback(null);
      return examAnswer(true);
    }
    const clean = fails === 0 && hint === 0;
    const counted = ex.kind === 'stars' || ex.kind === 'game'; // the moves count where there is a budget
    const inBudget = !counted || movesUsed <= (ex.budget ?? movesUsed);
    const nearBudget = !counted || movesUsed <= (ex.budget ?? movesUsed) + 2;
    const s = clean && inBudget ? 3 : fails <= 1 && hint <= 1 && nearBudget ? 2 : 1;
    const all = [...stars, s];
    setStarNote(s === 3 ? null : hint > 0 ? trKey('with a hint') : fails > 0 ? trKey('after a mistake') : trKey('more moves than needed'));
    setStars(all);
    setPhase('solved');
    playSound('success', 0.1);
    const over = counted && ex.budget && movesUsed > ex.budget ? ex.budget : 0;
    const text = over
      ? () => tr(msg`Done in ${movesUsed} moves. It can be done in ${over}.`)
      : ex.say?.praise
        ? ex.say.praise
        : ex.praise
        ? () => tr(ex.praise!)
        : ex.kind === 'stars' && ex.budget && ex.budget > 1
          ? () => tr(msg`Done, in ${movesUsed} moves.`)
          : () => tr('Done.');
    setFeedback({ tone: 'ok', text });
    if (ex.showAfter) setShown(null);
    onExercise(ex.id, s);
    if (test) {
      // the test: a clean answer goes on to the next one; the last one done, the lesson is
      const at = test.indexOf(idx);
      if (s < 3) {
        setTest(null); // not at once: the lesson begins (and it says where)
        setTestOver(idx);
      }
      else if (at === test.length - 1) {
        setTest(null);
        setSkipped(true);
        count('basics_skip_passed');
        onSkip();
        return;
      } else {
        later(1300, () => begin(test[at + 1]));
        return;
      }
    }
    if (idx === lesson.exercises.length - 1) return;
    // the pace: a clean solve goes on by itself (not a mini-game's win, nor an exercise that shows something after),
    // after time enough to read the praise (a long one gets more, up to 4 seconds)
    const praiseLen = text().length;
    if (s === 3 && ex.kind !== 'game' && !ex.showAfter && !ex.say) later(Math.min(4000, 1300 + Math.max(0, praiseLen - 30) * 35), goOn); // a moment: its why is read first
  };

  const wrong = (text: () => string, arrow: Line | null = null) => {
    if (exam) {
      setFeedback({ tone: 'error', text });
      setShown(arrow);
      return examAnswer(false);
    }
    if (test) setTestOver(idx);
    setTest(null); // a mistake ends the test: the lesson begins (and it says where)
    setFails((f) => f + 1);
    setFeedback({ tone: 'error', text });
    setShown(arrow);
    setPhase('wrong');
    playSound('error');
  };

  const wait = (text: () => string) => {
    setWaiting(() => text);
    setPhase('wait');
  };

  const opponentMoves = (f: string, plies: number, facts: Fact[] = []) => {
    if (!ex) return;
    const reply = { pawns: pawnsReply, battle: battleReply, pawnWar: pawnWarReply, king: kingReply }[(ex.opponent ?? 'battle') as 'battle'](f); // (the bot plays in BotGame)
    const stuck = () => wrong(() => tr('You have no move left: a draw. Keep the way open for one of your pawns.'));
    if (!reply) {
      setFen(withTurn(f, 'w')); // Black cannot move: White goes on
      if (whiteIsStuck(f)) return stuck();
      setPhase('play');
      return;
    }
    const res = play(withTurn(f, 'b'), reply[0], reply[1])!;
    setFen(res.fen);
    setLast(reply);
    const { move } = res;
    if (ex.opponent === 'pawns' && move.captured) return wrong(() => tr(msg`The pawn took your ${tr(PIECE_NAMES[move.captured!])} on ${move.to}: pawns capture one square diagonally forward.`, move.captured), reply);
    if (ex.opponent === 'pawns' && move.promotion) return wrong(() => tr('A pawn reached the last row and became a queen. Stop the pawns before they get there.'), reply);
    if (ex.opponent === 'pawnWar' && move.promotion) return wrong(() => tr('A black pawn reached the last row first. Stop the pawns that run, or run faster.'), reply);
    if (piecesOf(res.fen, 'w').size === 0) return wrong(() => tr('All your pieces were taken. Keep them protected, and try again.'), reply);
    if (ex.opponent !== 'king' && whiteIsStuck(res.fen)) return stuck();
    if (plies >= MAX_PLIES) return wrong(() => tr('A draw: it went on too long. Try again, and go after the black pieces.'));
    if (move.captured && ex.opponent === 'pawnWar') {
      // a pawn war goes on after a pawn is lost: it is a race, not a battle
      setFeedback({ tone: 'info', text: () => takenText(move.captured!, move.to, isProtected(f, move.to)) });
    } else if (move.captured) {
      const captured = move.captured;
      // what the learner's move allowed, as found before Black answered (facts.ts): said when Black took that piece
      const fact = facts.find((x) => ((x.kind === 'hangsMoved' || x.kind === 'leftHanging') && x.square === move.to) || (x.kind === 'badTrade' && x.on === move.to));
      const fix = fails >= 1; // what to do instead: after a second mistake
      if (fact) return wrong(() => explain(fact, { fix }), reply);
      // a piece lost for nothing ends the game: playing on, a piece down, teaches nothing; take it again with why
      if (!isProtected(f, move.to)) return wrong(() => takenText(captured, move.to, false), reply);
      setFeedback({ tone: 'info', text: () => takenText(captured, move.to, true) });
    } else setFeedback(null);
    setPhase('play');
  };

  const onMove = (from: string, to: string): boolean => {
    if (!ex || phase !== 'play' || ex.kind === 'pick' || ex.kind === 'choice') return false;
    const m = legalMove(fen, from, to);
    if (ex.only && m && m.piece !== ex.only) {
      setFeedback({ tone: 'info', text: () => tr(ONLY[ex.only!]) });
      return false;
    }
    // the placement test: a move that is not allowed while in check is the wrong answer (what the position asks)
    if (!m && exam && game(fen).inCheck()) {
      wrong(() => tr(illegalReason(fen, from, to)));
      return false;
    }
    if (!m) {
      setFeedback({ tone: 'info', text: () => tr(illegalReason(fen, from, to)) });
      setDots(game(fen).moves({ square: from as Square, verbose: true }).map((x) => x.to));
      later(1800, () => setDots([]));
      playSound('error');
      return false;
    }
    setDots([]);
    setShown(null);
    setHintShown(0); // a hint is for one move: the next one is the learner's
    const after = play(fen, from, to)!;
    const uci = from + to;
    const n = moves + 1;
    setMoves(n);
    setLast([from, to]);

    if (ex.kind === 'stars') {
      const nextFen = withTurn(after.fen, 'w');
      const nextLeft = left.filter((s) => s !== to);
      setFen(nextFen);
      setLeft(nextLeft);
      if (!nextLeft.length && (!ex.captureAll || piecesOf(nextFen, 'b').size === 0)) solved(n);
      else if (ex.budget === 1) {
        // one move, and it missed: say where (in words, not square names), make the star blink, and start again. The
        // sentence stays: it was gone with the piece's return, 1.6 seconds later, just when it could be used
        setFails((f) => f + 1);
        const target = ex.stars?.[0];
        setFeedback({ tone: 'error', text: target ? () => tr(missText(m.piece, from, to, target)) : () => tr('Not this time. Try again.') });
        setFlash(true);
        wait(() => tr('One more try…'));
        later(1600, () => retry(true));
      } else if (nextLeft.length < left.length) setFeedback({ tone: 'ok', text: () => tr(msg`A star! ${nextLeft.length} left.`) });
      // the moves for three stars are used up: it is not over, say so (or "2/2" without the star looks like a dead end)
      else if (ex.budget && n === ex.budget) setFeedback({ tone: 'info', text: () => tr('The moves for three stars are used up. Go on: you can still finish it.') });
      else setFeedback(null);
      return true;
    }

    if (ex.kind === 'find' || ex.kind === 'avoid') {
      setFen(after.fen);
      const rule = typeof ex.answers === 'string' ? ex.answers : null;
      const good = ex.kind === 'avoid' ? !ex.refutes?.[uci] : rule ? meets(fen, from, to, rule) || !!ex.also?.includes(uci) : !!ex.answers?.includes(uci);
      if (good) {
        // found only after two mistakes or the full hint: it comes back in My mistakes (positions with both kings:
        // the practice screen plays them as they are)
        const kings = game(ex.fen).findPiece({ type: 'k', color: 'w' }).length && game(ex.fen).findPiece({ type: 'k', color: 'b' }).length;
        if (kings && ex.kind === 'find' && lesson.id !== 'game' && (fails >= 2 || hint >= 2)) // a moment of a game is saved already
          saveMistake({ fen: ex.fen, played: firstWrong?.san ?? after.move.san, correct: after.move.san, source: 'basics', repertoire: 'basics', ...(rule ? { rule } : {}) });
        solved(1);
        return true;
      }
      setFirstWrong((w) => w ?? { san: after.move.san, fen });
      const r = ex.refutes?.[uci] ?? ex.refutes?.['*'];
      const second = fails >= 1; // the fix is said only after a second mistake: first, what happened and why
      const before = fen;
      // nothing written for this move: a piece it loses is said (as in a line), else "not this one", and the hint
      // with a second mistake
      const loses = !r && !rule && danger(before, from, to);
      const why = r
        ? () => tr(r.why)
        : rule
          ? () => whyNot(before, from, to, rule)
          : loses
            ? () => whyNot(before, from, to, 'safe')
            : () => (missing(ex, before, to, after.fen) ?? tr('Not this one. Try again.')) + (second && ex.hint ? ` ${tr(ex.hint)}` : '');
      if (exam) {
        wrong(why);
        return true;
      }
      // the opponent's answer: written in the exercise, or (a safe move asked) the one that takes what was left
      const reply: Line | null = r?.reply ? [r.reply.slice(0, 2), r.reply.slice(2, 4)] : !r && (rule === 'safe' || loses) ? replyFor(after.fen, danger(before, from, to)) : null;
      wait(() => tr('Black is moving…'));
      // the opponent answers on the board first: the mistake has a result, then a sentence says why
      later(reply ? 650 : 0, () => {
        if (reply) {
          setFen(play(after.fen, reply[0], reply[1])!.fen);
          setLast(reply);
        }
        const said = ex.say?.why; // a moment of a game: why the move played was not good
        wrong(r ? () => (said ? said() : tr(r.why)) + (second && r.fix ? ` ${tr(r.fix)}` : '') : why, reply);
      });
      return true;
    }

    if (ex.kind === 'line') {
      const line = ex.line ?? [];
      setFen(after.fen);
      // the move of the line, or any mate (a puzzle that mates may mate another way)
      if (uci === line[step]?.slice(0, 4) || game(after.fen).isCheckmate()) {
        const n = step + 1;
        if (n >= line.length || game(after.fen).isCheckmate()) {
          if (fails >= 2 || hint >= 2) {
            // missed twice: it comes back in My mistakes, at the move that was missed (help only: at the line's first)
            const start = lineStart(ex);
            const san = firstWrong?.right ?? game(start).move({ from: line[0].slice(0, 2), to: line[0].slice(2, 4), promotion: 'q' }).san;
            saveMistake({ fen: firstWrong?.fen ?? start, played: firstWrong?.san ?? san, correct: san, source: 'basics', repertoire: 'basics' });
          }
          solved(1);
          return true;
        }
        // right, and the line goes on: said, so that the answer that comes is not taken for a punishment
        setFeedback({ tone: 'ok', text: () => tr('Right! Black answers; go on.') });
        wait(() => tr('Black is moving…'));
        later(600, () => {
          const m = line[n];
          const res = play(after.fen, m.slice(0, 2), m.slice(2, 4))!;
          setFen(res.fen);
          setStepFen(res.fen);
          setLast([m.slice(0, 2), m.slice(2, 4)]);
          setStep(n + 1);
          setPhase('play');
        });
        return true;
      }
      const right = line[step];
      setFirstWrong((w) => w ?? { san: after.move.san, fen, right: right && play(fen, right.slice(0, 2), right.slice(2, 4))?.move.san });
      const f = danger(fen, from, to);
      // a piece lost: said; else what the exercise says of a wrong move (or "not this one"), and the hint after a second
      const r = ex.refutes?.[uci] ?? ex.refutes?.['*'];
      const why = f
        ? () => whyNot(fen, from, to, 'safe')
        : () => (r ? tr(r.why) : tr('Not this one. Try again.')) + (fails >= 1 && ex.hint ? ` ${tr(ex.hint)}` : '');
      if (exam) {
        wrong(why);
        return true;
      }
      const reply = replyFor(after.fen, f);
      wait(() => tr('Black is moving…'));
      later(reply ? 650 : 0, () => {
        if (reply) {
          setFen(play(after.fen, reply[0], reply[1])!.fen);
          setLast(reply);
        }
        wrong(why, reply);
      });
      return true;
    }

    // a mini-game
    setFen(after.fen);
    const win = ex.win ?? 'captureAll';
    const won = win === 'mate' ? game(after.fen).isCheckmate() : win === 'promote' ? !!after.move.promotion : piecesOf(after.fen, 'b').size === 0;
    if (won) {
      solved(n);
      return true;
    }
    // stalemate needs a king: in a game without kings, Black having no move only passes the turn
    if (game(after.fen).findPiece({ type: 'k', color: 'b' }).length && game(after.fen).isStalemate()) {
      wrong(() => tr('Stalemate! The king has no move and is not in check: a draw. Leave it a square.'));
      return true;
    }
    wait(() => tr('Black is moving…'));
    // took a protected piece: if Black takes back on that square, the trade is said (a rook for a pawn)
    const facts = factsOf(fen, from, to); // before Black answers: what this move allows
    later(600, () => opponentMoves(after.fen, n * 2, facts));
    return true;
  };

  const { onSquareClick: clickToMove, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => !!ex && color === 'w' && phase === 'play' && ex.kind !== 'pick' && ex.kind !== 'choice',
    onMove,
  );

  const onSquareClick = (args: Parameters<typeof clickToMove>[0]) => {
    if (!ex) return;
    if (ex.kind !== 'pick') {
      // a piece that does not move in this exercise: said at once, and not picked up
      const type = args.piece?.pieceType;
      if (ex.only && phase === 'play' && type?.[0] === 'w' && type[1].toLowerCase() !== ex.only) {
        clearSelection();
        setFeedback({ tone: 'info', text: () => tr(ONLY[ex.only!]) });
        return;
      }
      return clickToMove(args);
    }
    if (phase !== 'play') return;
    // an empty square, where a piece is asked for: said (it did nothing), and in the placement test not an answer
    if (!args.piece && !ex.pickSquares) {
      setMissed(null);
      setFeedback({ tone: 'info', text: () => tr('Tap a piece.') });
      return;
    }
    const sq = args.square;
    setMissed(null);
    // one of White's own, where a black piece is asked for: not an answer
    if (!ex.pickSquares && !ex.pickBy && args.piece?.pieceType[0] === 'w') {
      setFeedback({ tone: 'info', text: () => tr('Tap a black piece.') });
      return;
    }
    if (ex.picks?.includes(sq)) {
      if (picked.includes(sq)) return;
      const all = [...picked, sq];
      setPicked(ex.showAll ? ex.picks : all);
      setShown(null);
      if (all.length === ex.picks.length || ex.pickOne) solved(1);
      else setFeedback({ tone: 'ok', text: () => tr(msg`Right. ${ex.picks!.length - all.length} more.`) });
    } else {
      // "which of yours are unprotected?": the king is never taken, so it is not a wrong answer either; say so
      if (ex.pickBy === 'unprotected' && game(fen).get(sq as Square)?.type === 'k') {
        setShown(null);
        setFeedback({ tone: 'info', text: () => tr('The king is never taken: the question is about your other pieces.') });
        return;
      }
      const why = ex.pickWhy?.[sq] ?? ex.pickWrong;
      if (exam) return wrong(why ? () => tr(why) : () => tr('Not this one.'));
      setFails((f) => f + 1);
      playSound('error');
      setMissed(sq);
      // who guards it, drawn: written in the exercise, or (your own pieces, "which are unprotected?") found
      const guard = ex.pickGuard?.[sq] ?? (ex.pickBy === 'unprotected' ? defendersOf(fen, sq)[0]?.square : undefined);
      setShown(guard ? [guard, sq] : null); // who guards it, drawn
      setFeedback({ tone: 'error', text: why ? () => tr(why) : ex.pickSquares ? () => tr(msg`That is ${sq}: column ${sq[0]}, row ${sq[1]}.`) : () => tr('Not this one.') });
    }
  };

  /** A question answered: the right one is solved; a wrong one says why (and the question comes back with "Try again"). */
  const choose = (id: string) => {
    if (!ex || phase !== 'play') return;
    if (id === ex.answer) return solved(1);
    const why = ex.options?.find((o) => o.id === id)?.why;
    wrong(why ? () => tr(why) : () => tr('Not this one. Try again.'));
  };

  // what the hint shows: first a sentence, then the piece and where it goes
  const hintMove = useMemo((): Line | null => (ex && hintShown >= 2 ? answerMove(ex, fen, left, step) : null), [ex, hintShown, fen, left, step]);
  // no sentence written for it (67 exercises): the first press showed the exercise's own words again, of no help to one
  // who is stuck. A move to find: the piece first (a first hint), then its arrow (the full one, as always: a position
  // found with it comes back in My mistakes); a square to tap: the square
  const stepped = !!ex && !ex.hint && !ex.hintPiece && MOVE_KINDS.includes(ex.kind);
  const askHint = () => {
    if (!ex || test) return;
    const level = Math.min(hintShown + 1, ex.hintPiece || stepped ? 3 : 2);
    const pickOnBoard = !ex.hint && level === 1 && ex.kind === 'pick';
    const shown = (stepped || pickOnBoard) && level === 1 ? 2 : level;
    setHintShown(shown);
    setHint((h) => Math.max(h, Math.min(level, 2)));
    const lookAt = (sq: string) => setFeedback({ tone: 'info', text: () => (game(fen).get(sq as Square) ? tr(msg`Look at the piece on ${sq}.`) : tr(msg`Look at the square ${sq}.`)) });
    if (stepped && shown === 2) {
      const from = answerMove(ex, fen, left, step)?.[0];
      return from ? lookAt(from) : setFeedback({ tone: 'info', text: () => tr(ex.goal) });
    }
    if (ex.kind === 'pick' && (pickOnBoard || level >= 2)) {
      const nextPick = ex.picks?.find((p) => !picked.includes(p));
      if (nextPick) lookAt(nextPick);
      return;
    }
    if (level === 1 || ex.kind === 'game' || ex.kind === 'choice') setFeedback({ tone: 'info', text: () => tr(ex.hint ?? ex.goal) });
    else if (ex.hintPiece && level === 2) {
      // the piece to move first, the arrow after
      const from = ex.kind === 'find' && Array.isArray(ex.answers) ? ex.answers[0]?.slice(0, 2) : undefined;
      if (from) setFeedback({ tone: 'info', text: () => tr(msg`Look at the piece on ${from}.`) });
    } else setFeedback({ tone: 'info', text: () => tr('The blue arrow shows a good move.') });
  };

  const squareStyles: Record<string, CSSProperties> = {};
  if (last) for (const s of last) squareStyles[s] = LAST;
  for (const [s, st] of Object.entries(clickStyles)) squareStyles[s] = { ...squareStyles[s], ...st };
  for (const d of dots) squareStyles[d] = { ...squareStyles[d], ...DOT };
  for (const p of picked) squareStyles[p] = { ...squareStyles[p], ...PICKED };
  if (missed && phase === 'play') squareStyles[missed] = { ...squareStyles[missed], background: WRONG_MOVE };
  if (ex?.kind === 'pick' && hintShown >= 2) {
    const nextPick = ex.picks?.find((p) => !picked.includes(p));
    if (nextPick) squareStyles[nextPick] = { ...squareStyles[nextPick], ...HINT_SQUARE };
  }

  const arrows: Arrow[] = [];
  if (ex?.arrow && moves === 0 && phase === 'play') arrows.push({ startSquare: ex.arrow[0], endSquare: ex.arrow[1], color: GREEN_ARROW });
  // a moment of a game: the move played there, while the card speaks of it
  if (ex?.say?.move && moves === 0 && phase === 'play' && !feedback) arrows.push({ startSquare: ex.say.move[0], endSquare: ex.say.move[1], color: RED_ARROW });
  // a counting question: who attacks (red) and who protects (green), drawn while it is asked
  if (ex && phase !== 'solved') {
    for (const [a, b] of ex.attacks ?? []) arrows.push({ startSquare: a, endSquare: b, color: RED_ARROW });
    for (const [a, b] of ex.guards ?? []) arrows.push({ startSquare: a, endSquare: b, color: GREEN_ARROW });
  }
  const arrowHint = hintShown >= (ex?.hintPiece || stepped ? 3 : 2);
  if (hintMove && phase === 'play' && arrowHint) arrows.push({ startSquare: hintMove[0], endSquare: hintMove[1], color: BLUE_ARROW });
  if (hintMove && phase === 'play' && !arrowHint) squareStyles[hintMove[0]] = { ...squareStyles[hintMove[0]], ...HINT_SQUARE };
  if (shown) arrows.push({ startSquare: shown[0], endSquare: shown[1], color: ex?.kind === 'pick' ? BLUE_ARROW : RED_ARROW });
  if (ex?.showAfter && phase === 'solved') for (const [a, b] of ex.showAfter) arrows.push({ startSquare: a, endSquare: b, color: BLUE_ARROW });

  const marks = useMemo(() => Object.fromEntries(left.map((s) => [s, tr('star')])), [left]);
  // keys that read the exercise aloud, on the board (with P and Shift+row/column of BoardA11y): S the stars, G the goal
  const readKeys = {
    s: () => (left.length ? `${tr(msg`Stars left: ${left.length}`)}: ${left.join(', ')}.` : tr('No stars left.')),
    g: () => (ex ? tr(ex.goal) : ''),
  };
  const sayPieces = () => setFeedback({ tone: 'info', text: () => describePieces(fen) });
  const checkOver = testOver === idx && !test; // a quick check just ended here, not passed
  const finished = skipped || !ex || (idx === lesson.exercises.length - 1 && phase === 'solved' && !test && !checkOver);
  // the last answer tapped twice ("to be sure"): the second tap, half a second later, landed on "Again", in its place on
  // the end card, and the lesson began anew, its card gone. The end card's buttons wait a moment; a key press (no
  // pointer: detail 0) is never held back
  const cardAt = useRef(0);
  useEffect(() => { if (finished) cardAt.current = performance.now(); }, [finished]);
  // the same, shorter, whenever the buttons change under the finger: an answer judged ("Try again" came at once, and its
  // press wiped the why unread), or the next exercise come by itself ("Next" was its "Hint", which costs a star)
  const changedAt = useRef(0);
  const judged = phase === 'wrong' || phase === 'solved' ? phase : '';
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) changedAt.current = performance.now();
    first.current = false;
  }, [idx, judged]);
  const holdSecondTap = (e: MouseEvent) => {
    const now = performance.now();
    if (e.detail > 0 && ((finished && now - cardAt.current < 600) || now - changedAt.current < 400)) { e.preventDefault(); e.stopPropagation(); }
  };
  // a lesson's first exercise, before a move: its name, what it teaches, and "Already know this?" (a test of its last 3)
  const opening = !exam && lesson.id !== 'mix' && lesson.id !== 'game' && idx === 0 && moves === 0 && phase === 'play' && !feedback && !test && ex?.kind !== 'game';
  const skipOffer = opening && testable.length === 3;
  const mixFrom = lesson.id === 'mix' && ex?.motif ? LESSONS.find((l) => l.exercises.some((e) => e.motif === ex.motif)) : undefined;
  const skipToTest = () => { count('basics_skip_tried'); setTest(testable); begin(testable[0]); };
  // a moment of a game found: its "To the lesson" link, under the buttons, was behind the tab bar on a phone
  const lessonLink = useRef<HTMLButtonElement>(null);
  const linkShown = !!ex?.lesson && phase === 'solved';
  useEffect(() => {
    if (linkShown) return revealAboveTabs(() => lessonLink.current);
  }, [linkShown]);
  // the lesson's end on a tablet upright: its card under the buttons went past the screen's bottom ("You learned")
  useEffect(() => {
    if (finished) return revealAboveTabs(() => document.querySelector<HTMLElement>('.basics .lesson-done'));
  }, [finished]);
  // the next lesson's block on the end card, as much of it as fits (the card whole in its slot, no scroll inside):
  // 0 its title and what it teaches, 1 its title only, 2 none
  const [nextCut, setNextCut] = useState(0);
  useLayoutEffect(() => {
    if (!finished) return setNextCut(0);
    const i = infoRef.current;
    if (i && nextCut < 2 && i.querySelector('.lesson-done-next') && i.scrollHeight > i.clientHeight + 1) setNextCut(nextCut + 1);
  });
  const total = lesson.exercises.length;
  const lastStars = stars[stars.length - 1] ?? 0;
  // the mini-game's win, said on the lesson's last card too (another exercise's praise said the same as "You learned")
  const ending = lesson.exercises[total - 1].praise;

  const status: ReactNode = !ex
    ? tr('Lesson complete')
    : phase === 'wait'
      ? waiting()
      : phase === 'wrong'
        ? tr('Not quite')
        : phase === 'solved'
          ? <>
              <Stars n={lastStars} />
              {starNote && <span className="star-note">{tr(starNote)}</span>}
            </>
          : tr(ex.goal);
  // the moves, where they count; which exercise it is, the bar in the header says
  const pill = !exam && ex?.kind === 'stars' && ex.budget && ex.budget > 1 && phase === 'play' ? tr(msg`Moves ${`${moves}/${ex.budget}`}`) : '';
  const stepAt = test ? test.indexOf(idx) : idx;
  const stepsLabel = test
    ? tr(msg`Quick check: ${`${stepAt + 1}/3`}`)
    : lesson.id === 'game'
      ? tr(msg`Moment ${`${idx + 1}/${total}`}`)
      : tr(msg`Exercise ${`${idx + 1}/${total}`}`);

  // a game against the bot inside a lesson (the opening game of b3): the bot's own screen
  if (ex?.opponent === 'bot') return <Suspense fallback={<Loading />}><BotGame key={ex.id} lesson={lesson} ex={ex} head={head} onBack={onBack} next={next}
      // its stars with the lesson's: the lesson is finished, so the next time it opens from its start, not on this game
      onFinish={(s) => { onExercise(ex.id, s); setStars((all) => [...all.slice(0, idx), s]); }} /></Suspense>;

  return (
    <div className="basics screen" data-exercise={ex?.id}>
      <header className="stage-head">
        {head}
        <button className="ghost basics-back" onClick={onBack} aria-label={tr(backLabel)} title={tr(backLabel)}>
          ‹<span className="basics-back-label"> {tr(backLabel)}</span>
        </button>
        <span className="basics-title">{tr(lesson.title)}</span>
        {/* how far the lesson is: a part for each exercise (in the quick check, for each of its three) */}
        {!exam && total > 1 && (
          <span className="basics-steps" role="img" aria-label={stepsLabel}>
            {(test ?? lesson.exercises).map((_, i) => (
              <span key={i} className={i < stepAt || (i === stepAt && phase === 'solved') || finished ? 'done' : i === stepAt ? 'now' : ''} />
            ))}
          </span>
        )}
        {/* a phone: "On the board" is here, and the hint has its place under the board */}
        {!finished && (
          <button className="ghost basics-on-board-icon" onClick={sayPieces} aria-label={tr('On the board')} title={tr('On the board')}>
            <span aria-hidden>👁</span>
          </button>
        )}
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
                squareRenderer: ({ square, children }) => (
                  <div style={{ position: 'relative', width: '100%', height: '100%', ...squareStyles[square] }}>
                    {children}
                    {left.includes(square) && (
                      <span className={flash ? 'basics-star flash' : 'basics-star'} style={arrows.length ? STAR_ON_ARROW : STAR} aria-hidden>★</span>
                    )}
                  </div>
                ),
                arrows,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) => !!ex && phase === 'play' && ex.kind !== 'pick' && ex.kind !== 'choice' && piece.pieceType[0] === 'w' && (!ex.only || piece.pieceType[1].toLowerCase() === ex.only),
              }}
            />
            {/* a new exercise says its goal; then what happens (a mistake, a hint, a star) */}
            <BoardA11y
              id="basics"
              fen={fen}
              selected={selected}
              onCancel={clearSelection}
              marks={marks}
              // the same miss twice: the same words, marked apart, or a screen reader says them once
              hint={feedback ? `${feedback.text()}${fails % 2 ? '\u200b' : ''}` : (ex && moves === 0 && phase === 'play' ? tr(ex.goal) : undefined)}
              reading
              keys={readKeys}
            />
          </div>
        </div>
        <aside ref={panelRef}>
          <div className="panel-info" ref={infoRef}>
            <div className={phase === 'wrong' ? 'status status-paused' : phase === 'wait' ? 'status status-checking' : 'status status-user'}>
              <span className="status-dot" aria-hidden />
              <span className="status-text" tabIndex={-1}>{status}</span>
              {pill && <span className="pill">{pill}</span>}
              {canSpeak && (
                <button className="ghost basics-speak" onClick={readAloud} aria-label={tr('Read aloud')} title={tr('Read aloud')}>
                  <span aria-hidden>🔊</span>
                </button>
              )}
            </div>
            {exam && phase === 'play' && moves === 0 && !feedback && (
              <div className="card notice basics-intro">
                <strong>{tr(msg`Placement test: ${`${idx + 1}/${total}`}`)}</strong>
                {tr('One answer each, no hints.')}
                {/* a question's answers are the buttons: "I don't know" is here */}
                {ex?.kind === 'choice' && <button className="link basics-skip basics-exam-skip" onClickCapture={holdSecondTap} onClick={() => examAnswer(false, true)}>{tr('I don’t know, next')} ›</button>}
              </div>
            )}
            {ex?.say?.played && moves === 0 && phase === 'play' && !feedback && (
              // a moment of a game: the move played there (the board shows the position before it)
              <div className="card notice basics-intro">
                {idx === 0 && <strong>{tr(lesson.title)}</strong>}
                <span>{tr(msg`In the game you played the move of the red arrow (${ex.say.played}). Find a better move.`)}</span>
              </div>
            )}
            {/* the mixed practice: where the puzzle comes from (its slot was empty under the status line), the way to it */}
            {mixFrom && !feedback && phase !== 'solved' && (
              <div className="card notice basics-intro basics-mix-from">
                {onLesson ? (
                  <button className="link basics-lesson-link" onClick={() => onLesson(mixFrom.id)}>{tr(msg`From the lesson: ${tr(mixFrom.title)}`)} ›</button>
                ) : (
                  <span>{tr(msg`From the lesson: ${tr(mixFrom.title)}`)}</span>
                )}
              </div>
            )}
            {opening && (
              <div className="card notice basics-intro">
                {/* on a phone the lesson's name is in the header above the board: here it took a line of the slot */}
                <strong className="basics-intro-title">{tr(lesson.title)}</strong>
                {tr(lesson.intro)}
                {skipOffer && <button className={ex?.kind === 'choice' ? 'link basics-skip' : 'link basics-skip basics-skip-card'} onClick={skipToTest}>{tr('Already know this? Show it in 3 exercises')}</button>}
              </div>
            )}
            {test && phase === 'play' && moves === 0 && !feedback && (
              <div className="card notice basics-intro">
                <strong>{tr(msg`Quick check: ${`${test.indexOf(idx) + 1}/3`}`)}</strong>
                {tr('All three right, without a hint, and the lesson is done.')}
              </div>
            )}
            {ex?.kind === 'game' && moves === 0 && phase === 'play' && !feedback && (
              // a lesson that opens with a game: its title and first sentence on the same card as the rules (two
              // cards did not fit the text slot)
              <div className="card notice basics-intro">
                <strong className={idx === 0 ? 'basics-intro-title' : undefined}>{idx === 0 ? tr(lesson.title) : tr('Mini-game!')}</strong>
                {idx === 0 && <span className={ex.rules ? 'basics-intro-lead' : undefined}>{tr(lesson.intro)}</span>}
                {ex.rules && <span>{tr(ex.rules)}</span>}
              </div>
            )}
            {feedback && !finished && (
              <div className={`card ${feedback.tone === 'error' ? 'feedback tone-error' : feedback.tone === 'ok' ? 'notice tone-ok' : 'notice'}`}>
                <span>{feedback.text()}</span>
                {/* a quick check not passed: after the why, where the lesson starts (a card of its own did not fit a low phone) */}
                {checkOver && <span className="check-over" role="status">{tr(msg`Not this time: the lesson starts from exercise ${`${firstUnsolved() + 1}`} of ${`${lesson.exercises.length}`}.`)}</span>}
              </div>
            )}
            {finished && (
              <div className="card notice tone-ok basics-done lesson-done">
                {/* the stars large and first, then the title; the next lesson at the end (it filled the empty room above
                    the buttons; a low phone drops it first) */}
                {!skipped && <div className="lesson-done-stars" aria-hidden><Stars n={average(stars)} /></div>}
                <strong>
                  <span className="lesson-done-title">{lesson.id === 'game' ? tr('That was every moment') : tr('Lesson complete')}</span>{' '}
                  {!skipped && <span className="lesson-done-inline-stars"><Stars n={average(stars)} /></span>}
                  {/* on a phone the status row is hidden at the end (it only repeated the stars): read aloud is here */}
                  {/* on a phone "Tell us" is here: under the buttons it was behind the tab bar */}
                  {!exam && <FeedbackLink where={`basics:${lesson.id}`} label={tr('Tell us')} className="feedback-in-card" />}
                  {canSpeak && (
                    <button className="ghost basics-speak basics-speak-done" onClick={readAloud} aria-label={tr('Read aloud')} title={tr('Read aloud')}>
                      <span aria-hidden>🔊</span>
                    </button>
                  )}
                </strong>
                {skipped && <span>{tr('You already know this one: three right answers in a row.')}</span>}
                {ending && !skipped && (!lesson.learned || lesson.exercises[total - 1].kind === 'game') && <span>{tr(ending)}</span>}
                {ex?.say && feedback && <span>{feedback.text()}</span>}
                {lesson.learned && <span>{tr(msg`You learned: ${tr(lesson.learned)}`)}</span>}
                {!next && lesson.track === 'a' && <span className="muted">{tr('More lessons are coming soon.')}</span>}
                {next && nextLesson && nextCut < 2 && (
                  <div className="lesson-done-next">
                    <span className="muted">{tr('Next:')}</span>
                    <b>{tr(nextLesson.title)}</b>
                    {nextCut === 0 && <span className="lesson-done-next-intro">{tr(nextLesson.intro)}</span>}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="panel-buttons">
            <div className={`buttons${ex?.kind === 'choice' && !finished && phase !== 'solved' && phase !== 'wrong' ? ' basics-choices' : ''}${finished && next ? ' lesson-done-buttons' : ''}`} onClickCapture={holdSecondTap}>
              {finished ? (
                <>
                  {next && <button className="primary" onClick={next}>{nextLesson ? tr(msg`Next lesson: ${tr(nextLesson.title)}`) : tr('Next lesson')}</button>}
                  <button className={next ? '' : 'primary'} onClick={() => { setStars([]); setSkipped(false); begin(0); }}>{tr('Again')}</button>
                  <button className="quiet" onClick={onBack}>{tr(backLabel)}</button>
                </>
              ) : checkOver && (phase === 'solved' || phase === 'wrong') ? (
                <button className="primary" onClick={toLesson}>{tr('To the lesson')} ›</button>
              ) : phase === 'solved' ? (
                <>
                  <button className="primary" onClick={goOn}>{tr('Next')} ›</button>
                  {/* a question already answered teaches nothing the second time: no "again" for one */}
                  {lastStars < 3 && ex?.kind !== 'choice' && <button onClick={redo}>{tr('Again, for 3 stars')}</button>}
                </>
              ) : phase === 'wrong' ? (
                <button className="primary" onClick={() => retry()}>{tr('Try again', 'basics')}</button>
              ) : exam && ex?.kind !== 'choice' ? (
                <>
                  <button onClick={() => examAnswer(false, true)} disabled={phase !== 'play'}>{tr('I don’t know, next')} ›</button>
                  <button className="basics-on-board-btn" onClick={sayPieces} title={tr('The pieces on the board, in words (on the board: P)')}>👁 {tr('On the board')}</button>
                </>
              ) : ex?.kind === 'choice' ? (
                // a question: its answers are the buttons
                ex.options?.map((o) => (
                  <button key={o.id} onClick={() => choose(o.id)} disabled={phase !== 'play'}>{tr(o.label)}</button>
                ))
              ) : (
                <>
                  {/* the quick check promises "three right, no hint": a hint there ended it, and it was said only after */}
                  {!test && <button onClick={askHint} disabled={phase !== 'play'}>💡 {tr('Hint')}</button>}
                  <button className={skipOffer ? 'basics-retry-start' : undefined} onClick={startOver} disabled={phase !== 'play' || (moves === 0 && !picked.length && !step)}>{tr('Start over')}</button>
                  {/* on a phone, before the first move, "Start over" has nothing to do: "I know this" is in its place (the
                      card's link was under the fold of the text slot). A question's answers are its buttons: its link stays */}
                  {skipOffer && <button className="quiet basics-skip-btn" onClick={skipToTest} title={tr('Already know this? Show it in 3 exercises')}>{tr('I know this')}</button>}
                  <button className="basics-on-board-btn" onClick={sayPieces} title={tr('The pieces on the board, in words (on the board: P)')}>👁 {tr('On the board')}</button>
                </>
              )}
            </div>
            {/* a moment of a game: the lesson that teaches it, under the buttons (the text slot above may be full) */}
            {ex?.lesson && onLesson && phase === 'solved' && (
              <button ref={lessonLink} className="link basics-lesson-link" onClick={() => onLesson(ex.lesson!)}>
                {tr(msg`To the lesson: ${tr(LESSONS.find((l) => l.id === ex.lesson)?.title ?? '')}`)} ›
              </button>
            )}
            {/* "Something unclear? Tell us": under the buttons on a computer (in the end card it pushed its last line out of
                view); on a phone "Tell us" is in the card's title, as under the buttons it was behind the tab bar */}
            {finished && !exam && <FeedbackLink where={`basics:${lesson.id}`} className="feedback-under" />}
          </div>
        </aside>
      </main>
    </div>
  );
}
