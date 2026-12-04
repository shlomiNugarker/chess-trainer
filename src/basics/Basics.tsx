import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Chessboard, type Arrow } from 'react-chessboard';
import type { Square } from 'chess.js';
import { BoardA11y } from '../BoardA11y';
import { msg, tr } from '../i18n';
import { BLUE_ARROW, BOARD_THEME, GREEN_ARROW } from '../chessUtils';
import { useClickToMove } from '../useClickToMove';
import { playSound, useMoveSound } from '../sound';
import { useFitBoard } from '../useFitBoard';
import { useSidePanel } from '../useSidePanel';
import { readSession, writeSession } from '../storage';
import { LESSONS, type Exercise, type Lesson } from './lessons';
import { PIECE_NAMES, battleReply, game, illegalReason, isProtected, legalMove, pawnsReply, piecesOf, play, solveStars, withTurn } from './rules';

/** The stars of each exercise of a lesson, by lesson id (this visit only: the preview keeps no progress). */
type Results = Record<string, number[]>;

const starsText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
const average = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

/** "Basics": learning chess from zero. A preview (stage y0 of the plan): two sample lessons, opened from Learn with ?basics=1. */
export default function Basics({ head }: { head: ReactNode }) {
  const [lessonId, setLessonId] = useState<string | null>(() => readSession<string | null>('basics-lesson', null));
  const [results, setResults] = useState<Results>(() => readSession<Results>('basics-results', {}));
  useEffect(() => writeSession('basics-lesson', lessonId), [lessonId]);
  useEffect(() => writeSession('basics-results', results), [results]);
  const lesson = LESSONS.find((l) => l.id === lessonId);

  if (lesson) {
    const i = LESSONS.indexOf(lesson);
    return (
      <LessonPlayer
        key={lesson.id}
        lesson={lesson}
        head={head}
        next={LESSONS[i + 1] ? () => setLessonId(LESSONS[i + 1].id) : undefined}
        onBack={() => setLessonId(null)}
        onDone={(stars) => setResults((r) => ({ ...r, [lesson.id]: stars }))}
      />
    );
  }

  return (
    <>
      <header className="stage-head">{head}</header>
      <div className="card basics-map" role="main">
        <h2>{tr('Learn to play, step by step')}</h2>
        <p className="muted">{tr('A preview: two sample lessons. Short exercises, a mini-game at the end, and nothing to memorize.')}</p>
        <ol className="basics-lessons">
          {LESSONS.map((l) => (
            <li key={l.id}>
              <button className="basics-lesson" onClick={() => setLessonId(l.id)}>
                <span className="basics-lesson-title">{tr(l.title)}</span>
                <span className="muted">{tr(l.intro)}</span>
                <span className="basics-lesson-stars" aria-label={results[l.id] ? tr(msg`${average(results[l.id])} stars of 3`) : tr('Not started')}>
                  {results[l.id] ? starsText(average(results[l.id])) : '☆☆☆'}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

type Feedback = { tone: 'ok' | 'error' | 'info'; text: () => string } | null; // said at render: it follows a change of language
type Phase = 'play' | 'wait' | 'wrong' | 'solved';

const STAR: CSSProperties = { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' };
const PICKED: CSSProperties = { background: 'rgba(95, 179, 107, 0.55)' };
const HINT_SQUARE: CSSProperties = { boxShadow: 'inset 0 0 0 4px rgba(106, 167, 232, 0.9)' };
const DOT: CSSProperties = { background: 'radial-gradient(circle, rgba(0, 0, 0, 0.22) 24%, transparent 26%)' };
const MAX_PLIES = 60; // a battle that goes on and on ends as a draw

function LessonPlayer({ lesson, head, next, onBack, onDone }: { lesson: Lesson; head: ReactNode; next?: () => void; onBack: () => void; onDone: (stars: number[]) => void }) {
  const [idx, setIdx] = useState(0);
  const ex: Exercise | undefined = lesson.exercises[idx];
  const [fen, setFen] = useState(lesson.exercises[0].fen);
  const [left, setLeft] = useState<string[]>(lesson.exercises[0].stars ?? []);
  const [moves, setMoves] = useState(0);
  const [fails, setFails] = useState(0);
  const [hint, setHint] = useState(0);
  const [phase, setPhase] = useState<Phase>('play');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [dots, setDots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [stars, setStars] = useState<number[]>([]);
  const timers = useRef<number[]>([]);
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  useMoveSound(fen);

  const begin = (i: number) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const e = lesson.exercises[i];
    setIdx(i);
    if (!e) return;
    setFen(e.fen);
    setLeft(e.stars ?? []);
    setMoves(0);
    setFails(0);
    setHint(0);
    setPhase('play');
    setFeedback(null);
    setDots([]);
    setPicked([]);
  };

  /** The same exercise again, from its start (what was learned from the mistake — fails, hints — stays). */
  const retry = () => {
    if (!ex) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setFen(ex.fen);
    setLeft(ex.stars ?? []);
    setMoves(0);
    setPhase('play');
    setFeedback(null);
    setDots([]);
    setPicked([]);
  };

  const solved = (movesUsed: number, failsNow = fails) => {
    if (!ex) return;
    const clean = failsNow === 0 && hint === 0;
    const inBudget = ex.kind !== 'stars' || movesUsed <= (ex.budget ?? movesUsed);
    const nearBudget = ex.kind !== 'stars' || movesUsed <= (ex.budget ?? movesUsed) + 2;
    const s = clean && inBudget ? 3 : failsNow <= 1 && hint <= 1 && nearBudget ? 2 : 1;
    const all = [...stars, s];
    setStars(all);
    setPhase('solved');
    playSound('success', 0.1);
    const text = ex.praise
      ? () => tr(ex.praise!)
      : ex.kind === 'stars' && ex.budget && ex.budget > 1
        ? () => tr(msg`Done, in ${movesUsed} moves.`)
        : () => tr('Done.');
    setFeedback({ tone: 'ok', text });
    if (idx === lesson.exercises.length - 1) onDone(all);
    else if (s === 3 && ex.kind !== 'game') later(1300, () => begin(idx + 1)); // the pace: a clean solve goes on by itself
  };

  const wrong = (text: () => string) => {
    setFails((f) => f + 1);
    setFeedback({ tone: 'error', text });
    setPhase('wrong');
    playSound('error');
  };

  const opponentMoves = (f: string, plies: number) => {
    if (!ex) return;
    const reply = ex.opponent === 'pawns' ? pawnsReply(f) : battleReply(f);
    if (!reply) {
      setFen(withTurn(f, 'w')); // Black cannot move: White goes on
      setPhase('play');
      return;
    }
    const res = play(withTurn(f, 'b'), reply[0], reply[1])!;
    setFen(res.fen);
    const { move } = res;
    const lost = move.captured ? tr(PIECE_NAMES[move.captured]) : '';
    if (ex.opponent === 'pawns' && move.captured) return wrong(() => tr(msg`The pawn took your rook on ${move.to}: pawns capture one square diagonally forward.`));
    if (ex.opponent === 'pawns' && move.promotion) return wrong(() => tr('A pawn reached the last row and became a queen. Stop the pawns before they get there.'));
    if (piecesOf(res.fen, 'w').size === 0) return wrong(() => tr('All your pieces were taken. Keep them protected, and try again.'));
    if (plies >= MAX_PLIES) return wrong(() => tr('A draw: it went on too long. Try again, and go after the black pieces.'));
    if (move.captured) {
      const guarded = isProtected(f, move.to);
      setFeedback({
        tone: 'info',
        text: guarded
          ? () => tr(msg`Black took your ${lost} on ${move.to}. It was protected: you can take back.`)
          : () => tr(msg`Black took your ${lost} on ${move.to}: nothing protected it.`),
      });
    } else setFeedback(null);
    setPhase('play');
  };

  const onMove = (from: string, to: string): boolean => {
    if (!ex || phase !== 'play' || ex.kind === 'pick') return false;
    const m = legalMove(fen, from, to);
    if (ex.only && m && m.piece !== ex.only) {
      setFeedback({ tone: 'info', text: () => tr(msg`In this exercise you move the ${tr(PIECE_NAMES[ex.only!])}.`) });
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
    const after = play(fen, from, to)!;
    const uci = from + to;
    const n = moves + 1;
    setMoves(n);

    if (ex.kind === 'stars') {
      const nextFen = withTurn(after.fen, 'w');
      const nextLeft = left.filter((s) => s !== to);
      setFen(nextFen);
      setLeft(nextLeft);
      if (!nextLeft.length && (!ex.captureAll || piecesOf(nextFen, 'b').size === 0)) solved(n);
      else if (ex.budget === 1) {
        // one move, and it missed: say where, and start again
        setFails((f) => f + 1);
        const target = ex.stars?.[0];
        setFeedback({ tone: 'info', text: target ? () => tr(msg`Not there. The star is on ${target}.`) : () => tr('Not this time. Try again.') });
        setPhase('wait');
        later(1400, retry);
      } else if (nextLeft.length < left.length) setFeedback({ tone: 'ok', text: () => tr(msg`A star! ${nextLeft.length} left.`) });
      else setFeedback(null);
      return true;
    }

    if (ex.kind === 'find' || ex.kind === 'avoid') {
      setFen(after.fen);
      const good = ex.kind === 'find' ? !!ex.answers?.includes(uci) : !ex.refutes?.[uci];
      if (good) {
        solved(1);
        return true;
      }
      const r = ex.refutes?.[uci] ?? ex.refutes?.['*'];
      setPhase('wait');
      // the opponent answers on the board first: the mistake has a result, then a sentence says why
      later(r?.reply ? 650 : 0, () => {
        if (r?.reply) setFen(play(after.fen, r.reply.slice(0, 2), r.reply.slice(2, 4))!.fen);
        wrong(r ? () => tr(r.why) : () => tr('Not this one. Try again.'));
      });
      return true;
    }

    // a mini-game
    setFen(after.fen);
    if (piecesOf(after.fen, 'b').size === 0) {
      solved(n);
      return true;
    }
    setPhase('wait');
    later(600, () => opponentMoves(after.fen, n * 2));
    return true;
  };

  const { onSquareClick: clickToMove, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => !!ex && color === 'w' && phase === 'play' && ex.kind !== 'pick',
    onMove,
  );

  const onSquareClick = (args: Parameters<typeof clickToMove>[0]) => {
    if (!ex || ex.kind !== 'pick') return clickToMove(args);
    if (phase !== 'play' || !args.piece) return;
    const sq = args.square;
    if (ex.picks?.includes(sq)) {
      if (picked.includes(sq)) return;
      const all = [...picked, sq];
      setPicked(all);
      if (all.length === ex.picks.length) solved(1);
      else setFeedback({ tone: 'ok', text: () => tr(msg`Right. ${ex.picks!.length - all.length} more.`) });
    } else {
      setFails((f) => f + 1);
      playSound('error');
      const why = ex.pickWhy?.[sq];
      setFeedback({ tone: 'error', text: why ? () => tr(why) : () => tr('Not this one.') });
    }
  };

  // what the hint shows: first a sentence, then the piece and where it goes
  const hintMove = useMemo((): [string, string] | null => {
    if (!ex || hint < 2) return null;
    if (ex.kind === 'stars') return solveStars(fen, left, ex.captureAll)?.first ?? null;
    if (ex.kind === 'find' && ex.answers?.[0]) return [ex.answers[0].slice(0, 2), ex.answers[0].slice(2, 4)];
    if (ex.kind === 'avoid') {
      const safe = game(fen).moves({ verbose: true }).find((m) => !ex.refutes?.[m.from + m.to]);
      return safe ? [safe.from, safe.to] : null;
    }
    return null;
  }, [ex, hint, fen, left]);
  const askHint = () => {
    if (!ex) return;
    const level = Math.min(hint + 1, 2);
    setHint(level);
    if (level === 1 || ex.kind === 'game') setFeedback({ tone: 'info', text: () => tr(ex.hint ?? ex.goal) });
    else if (ex.kind === 'pick') {
      const nextPick = ex.picks?.find((p) => !picked.includes(p));
      if (nextPick) setFeedback({ tone: 'info', text: () => tr(msg`Look at the piece on ${nextPick}.`) });
    } else setFeedback({ tone: 'info', text: () => tr('The blue arrow shows a good move.') });
  };

  const squareStyles: Record<string, CSSProperties> = { ...clickStyles };
  for (const d of dots) squareStyles[d] = { ...squareStyles[d], ...DOT };
  for (const p of picked) squareStyles[p] = { ...squareStyles[p], ...PICKED };
  if (ex?.kind === 'pick' && hint >= 2) {
    const nextPick = ex.picks?.find((p) => !picked.includes(p));
    if (nextPick) squareStyles[nextPick] = { ...squareStyles[nextPick], ...HINT_SQUARE };
  }

  const arrows: Arrow[] = [];
  if (ex?.arrow && moves === 0 && phase === 'play') arrows.push({ startSquare: ex.arrow[0], endSquare: ex.arrow[1], color: GREEN_ARROW });
  if (hintMove && phase === 'play') arrows.push({ startSquare: hintMove[0], endSquare: hintMove[1], color: BLUE_ARROW });

  const marks = useMemo(() => Object.fromEntries(left.map((s) => [s, tr('star')])), [left]);
  const finished = !ex || (idx === lesson.exercises.length - 1 && phase === 'solved');
  const total = lesson.exercises.length;

  const status = !ex
    ? tr('Lesson complete')
    : phase === 'wait'
      ? '…'
      : phase === 'wrong'
        ? tr('Not quite')
        : phase === 'solved'
          ? starsText(stars[stars.length - 1] ?? 0)
          : tr(ex.goal);
  const pill = ex?.kind === 'stars' && ex.budget && ex.budget > 1 && phase === 'play'
    ? tr(msg`Moves ${`${moves}/${ex.budget}`}`)
    : ex
      ? tr(msg`Exercise ${`${idx + 1}/${total}`}`)
      : '';

  return (
    <div className="basics screen">
      <header className="stage-head">
        {head}
        <button className="ghost basics-back" onClick={onBack}>‹ {tr('Lessons')}</button>
        <span className="basics-title">{tr(lesson.title)}</span>
      </header>
      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          <div className="board">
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
                      <span className="basics-star" style={STAR} aria-hidden>★</span>
                    )}
                  </div>
                ),
                arrows,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) => !!ex && phase === 'play' && ex.kind !== 'pick' && piece.pieceType[0] === 'w' && (!ex.only || piece.pieceType[1].toLowerCase() === ex.only),
              }}
            />
            <BoardA11y id="basics" fen={fen} selected={selected} onCancel={clearSelection} marks={marks} hint={feedback?.text()} />
          </div>
        </div>
        <aside ref={panelRef}>
          <div className="panel-info">
            <div className={phase === 'wrong' ? 'status status-paused' : phase === 'wait' ? 'status status-checking' : 'status status-user'}>
              <span className="status-dot" aria-hidden />
              <span className="status-text" tabIndex={-1}>{status}</span>
              {pill && <span className="pill">{pill}</span>}
            </div>
            {idx === 0 && moves === 0 && phase === 'play' && !feedback && (
              <div className="card notice basics-intro">
                <strong>{tr(lesson.title)}</strong>
                {tr(lesson.intro)}
              </div>
            )}
            {feedback && !finished && (
              <div className={`card ${feedback.tone === 'error' ? 'feedback tone-error' : feedback.tone === 'ok' ? 'notice tone-ok' : 'notice'}`}>
                <span>{feedback.text()}</span>
              </div>
            )}
            {finished && (
              <div className="card notice tone-ok basics-done">
                <strong>{tr('Lesson complete')} {starsText(average(stars))}</strong>
                <span>{tr(msg`You learned: ${tr(lesson.learned)}`)}</span>
              </div>
            )}
          </div>
          <div className="panel-buttons">
            <div className="buttons">
              {finished ? (
                <>
                  {next && <button className="primary" onClick={next}>{tr('Next lesson')}</button>}
                  <button className={next ? '' : 'primary'} onClick={() => { setStars([]); begin(0); }}>{tr('Again')}</button>
                  <button className="ghost" onClick={onBack}>{tr('Lessons')}</button>
                </>
              ) : phase === 'solved' ? (
                <button className="primary" onClick={() => begin(idx + 1)}>{tr('Next')} ›</button>
              ) : phase === 'wrong' ? (
                <button className="primary" onClick={retry}>{tr('Try again', 'basics')}</button>
              ) : (
                <>
                  <button onClick={askHint} disabled={phase !== 'play'}>💡 {tr('Hint')}</button>
                  <button className="ghost" onClick={retry} disabled={phase !== 'play' || (moves === 0 && !picked.length)}>{tr('Start over')}</button>
                </>
              )}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
