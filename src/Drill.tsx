import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { Chessboard, type Arrow } from 'react-chessboard';
import { BoardA11y } from './BoardA11y';
import { Engine, winPercent } from './engine';
import { DAILY_REVIEWS, MAX_BOX, SOLUTION_SHOWN, altTolerance, deleteMistake, dueMistakes, loadMistakes, practiceMistakes, recordReview, restoreMistake, todaysMistakes, type DrillFirst, type Mistake } from './mistakes';
import { REPERTOIRES, repName } from './repertoire';
import { formatDate, msg, requireExplanations, tr } from './i18n';
import { gamePage, isLocalGame } from './chesscom';
import { BOARD_THEME, GREEN_ARROW, WRONG_MOVE, sanToUci, uciToArrow } from './chessUtils';
import { useClickToMove } from './useClickToMove';
import { playSound, useMoveSound } from './sound';
import { useFitBoard } from './useFitBoard';
import { useSidePanel } from './useSidePanel';
import { revealAboveTabs } from './revealAboveTabs';
import { count } from './stats';
import { LINKED_TITLES } from './basics/titles';

/** The hint's mark on the piece to move (the puzzles' own). */
const HINT_SQUARE = 'rgba(106, 167, 232, 0.55)';

type Answer = { ok: boolean; shown?: boolean; text: () => string }; // said at render: it follows a change of language

/** `first`: what comes first (a game, opened from its review, or a position: mistakes.ts); `head`: Practice's switch, in the header row. */
export default function Drill({ first, head, onLesson, onPuzzles }: { first?: DrillFirst; head?: ReactNode; onLesson?: (id: string) => void; onPuzzles?: () => void }) {
  const [queue, setQueue] = useState<Mistake[]>(() => todaysMistakes(0, Date.now(), first));
  const [index, setIndex] = useState(0);
  const [fen, setFen] = useState(queue[0]?.fen ?? new Chess().fen());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [checking, setChecking] = useState(false);
  const [solved, setSolved] = useState(0);
  // 1: the piece to move is marked; 2: and its arrow (as in the puzzles). Found with a hint, a position is not known yet
  const [hint, setHint] = useState(0);
  const [wrongAt, setWrongAt] = useState<string | null>(null); // where the wrong answer was played: marked beside the right move
  // the position just removed, with where it was in the round, until the next step (for "Undo")
  // (with the answer shown then, and the board: "Undo" puts back the screen as it was, so the count stays right)
  const [removed, setRemoved] = useState<{ m: Mistake; queue: Mistake[]; index: number; answer: Answer | null; fen: string } | null>(null);
  const engine = useRef<Engine | null>(null);

  useEffect(() => () => engine.current?.terminate(), []);

  const current = queue[index];

  /** Is `san` as good as the stored answer? Only engine-found mistakes accept alternatives. */
  const acceptable = async (m: Mistake, san: string, after: string) => {
    if (san === m.correct) return { ok: true, text: () => tr('Correct!') };
    // a puzzle takes any move that mates (puzzleData.ts, isCorrect), and so does its position here
    if (m.source === 'puzzle' && san.endsWith('#')) return { ok: true, text: () => tr('Correct!') };
    // a Basics exercise answered by a rule: any move that meets it (another mate, another way out of check)
    if (m.source === 'basics' && m.rule) {
      const g = new Chess(m.fen, { skipValidation: true });
      const mv = g.move(san);
      const { meets } = await import('./basics/judge'); // the facts behind "safe" load only here
      return meets(m.fen, mv.from, mv.to, m.rule) ? { ok: true, text: () => tr('Correct!') } : { ok: false, text: () => '' };
    }
    if (m.source !== 'engine' || san === m.played) return { ok: false, text: () => '' }; // the mistake itself is never right
    const e = (engine.current ??= new Engine());
    // no engine (it did not load): the move is judged by the answer kept, not left "checking" forever
    const judged = Promise.all([e.analyze(m.fen, 'movetime 300'), e.analyze(after, 'movetime 300')]);
    const both = await Promise.race([judged, e.gaveUp.then(() => null)]);
    if (!both) return { ok: false, text: () => '' };
    const [pre, post] = both;
    const drop = winPercent(pre) - (100 - winPercent(post));
    return drop < altTolerance(m.drop)
      ? { ok: true, text: () => tr(msg`${san} is good too! The engine's move was ${m.correct}.`) }
      : { ok: false, text: () => '' };
  };

  const onPieceDrop = ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
    if (!current || answer || checking || !targetSquare) return false;
    // a position from Basics may have no kings: chess.js refuses to load it without skipValidation
    const g = new Chess(current.fen, { skipValidation: true });
    let san: string;
    try {
      // the board always promotes to a queen: the answer's own piece when it is the answer's move (a puzzle solved by
      // promoting to a rook or a knight could never be answered)
      let right: string | undefined;
      try {
        const r = new Chess(current.fen, { skipValidation: true }).move(current.correct);
        if (r.from === sourceSquare && r.to === targetSquare) right = r.promotion;
      } catch {
        // an answer that does not read: judged as before
      }
      san = g.move({ from: sourceSquare, to: targetSquare, promotion: right ?? 'q' }).san;
    } catch {
      return false;
    }
    setFen(g.fen());
    setChecking(true);
    acceptable(current, san, g.fen()).then((res) => {
      setChecking(false);
      count('mistake_reviewed');
      // found with a hint: right, but not known yet; it stays at its first step, to come back soon
      recordReview(current, res.ok && !hint);
      if (res.ok) {
        setSolved((n) => n + 1);
        playSound('success', 0.1);
        setAnswer(hint ? { ok: true, text: () => tr('Correct, with a hint. This position stays in practice.') } : res);
      } else {
        playSound('error');
        setWrongAt(targetSquare);
        setFen(current.fen); // back to the puzzle, with the right move drawn
        setQueue((q) => [...q, current]); // failed cards come back later in this session
        setAnswer({
          ok: false,
          text: () => tr(msg`No. You played ${san}; the right move is ${current.correct}.`),
        });
      }
    });
    return true;
  };

  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => !!current && !answer && !checking && color === current.fen.split(' ')[1],
    (from, to) => onPieceDrop({ sourceSquare: from, targetSquare: to }),
  );
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  useMoveSound(fen);

  const showHint = () => {
    if (!current || answer || checking) return;
    setHint((h) => Math.min(h + 1, 2));
  };

  const reveal = () => {
    if (!current || answer) return;
    count('mistake_reviewed');
    recordReview(current, false);
    setQueue((q) => [...q, current]);
    setAnswer({ ok: false, shown: true, text: () => tr(msg`The right move: ${current.correct}.`) });
  };

  const next = () => {
    const i = index + 1;
    setIndex(i);
    setAnswer(null);
    setHint(0);
    setRemoved(null);
    setFen(queue[i]?.fen ?? new Chess().fen());
  };

  /** Out of practice for good (a position saved by mistake, or one not worth practicing). */
  const remove = () => {
    if (!current || checking) return;
    const same = (x: Mistake) => x.fen === current.fen && x.repertoire === current.repertoire;
    // as it is saved now: answered in this round, it has its new review date ("Undo" must not make it due again)
    const saved = loadMistakes().find(same) ?? current;
    deleteMistake(current);
    const rest = [...queue.slice(0, index), ...queue.slice(index).filter((x) => !same(x))];
    setRemoved({ m: saved, queue, index, answer, fen });
    setQueue(rest);
    setAnswer(null);
    setHint(0);
    setFen(rest[index]?.fen ?? new Chess().fen());
  };

  const undo = () => {
    if (!removed) return;
    restoreMistake(removed.m);
    setQueue(removed.queue);
    setIndex(removed.index);
    setAnswer(removed.answer);
    setHint(0);
    setFen(removed.fen);
    setRemoved(null);
  };

  // answered on a phone: the verdict and "Next" come in under the board, below the tab bar; bring them up
  const answerRow = useRef<HTMLDivElement>(null);
  const answerCard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // the card with the verdict too: under the buttons on a phone, its "To the lesson" link was behind the tab bar
    if (answer) return revealAboveTabs(() => answerCard.current ?? answerRow.current);
  }, [answer]);

  const removedNote = removed && (
    <p className="removed-note" role="status">
      {tr('Position removed from practice.')}{' '}
      <button className="link" onClick={undo}>{tr('Undo')}</button>
    </p>
  );

  if (!current) {
    const all = practiceMistakes();
    const inHidden = loadMistakes().length - all.length;
    const nextDue = all.length ? Math.min(...all.map((m) => m.due)) : null;
    const waiting = dueMistakes().length; // due, but past today's practice
    const keepGoing = () => {
      const more = todaysMistakes(DAILY_REVIEWS * 100).slice(0, DAILY_REVIEWS);
      setQueue(more);
      setIndex(0);
      setAnswer(null);
      setHint(0);
      setRemoved(null);
      setFen(more[0].fen);
    };
    return (
      <>
      <header className="stage-head drill-head">{head}</header>
      <div className="card drill-empty" role="main">
        {removedNote}
        <div className="empty-mark" aria-hidden>♞</div>
        <h2>
          {solved
            ? solved === 1 ? tr('Well done! You solved 1 exercise.') : tr(msg`Well done! You solved ${solved} exercises.`)
            : !all.length && !inHidden
              ? tr('No saved mistakes yet') // a first visit: nothing was done, so nothing to celebrate
              : tr('Nothing to review today 🎉')}
        </h2>
        {waiting > 0 && (
          <>
            <p className="muted">
              {tr(msg`That's today's practice. ${waiting} more positions are waiting: a few each day is what makes them stick.`)}
            </p>
            <button onClick={keepGoing}>{tr(msg`Keep going (${Math.min(waiting, DAILY_REVIEWS)} more)`)}</button>
          </>
        )}
        {waiting === 0 && (all.length > 0 || !inHidden) && <p className="muted">
          {all.length
            ? all.length === 1
              ? tr(msg`You have 1 position saved. Next review: ${formatDate(nextDue!)}.`)
              : tr(msg`You have ${all.length} positions saved. Next review: ${formatDate(nextDue!)}.`)
            : tr('Mistakes from the lessons, from opening training and from the games you analyze in My games end up here, to practice a few each day.')}
        </p>}
        {inHidden > 0 && (
          <p className="muted">
            {inHidden === 1
              ? tr('1 position is saved in an opening you have hidden. It comes back when you show the opening in Learn.')
              : tr(msg`${inHidden} positions are saved in openings you have hidden. They come back when you show the opening in Learn.`)}
          </p>
        )}
        {onPuzzles && <button className="primary" onClick={onPuzzles}>{tr('To the puzzles')}</button>}
      </div>
      </>
    );
  }

  const toMove = current.fen.split(' ')[1] as 'w' | 'b';
  const side = toMove === 'w' ? tr('White') : tr('Black');
  // the answer's squares: computed on every render now (the hint), so an answer that does not read leaves no hint
  // rather than breaking the screen
  const right = (() => { try { return sanToUci(current.fen, current.correct); } catch { return ''; } })();
  const arrows: Arrow[] = right && ((answer && !answer.ok) || (hint >= 2 && !answer)) ? [uciToArrow(right, GREEN_ARROW)] : [];
  const squareStyles = answer && !answer.ok && !answer.shown && wrongAt ? { ...clickStyles, [wrongAt]: { backgroundColor: WRONG_MOVE } } : hint && !answer && right ? { ...clickStyles, [right.slice(0, 2)]: { ...clickStyles[right.slice(0, 2)], backgroundColor: HINT_SQUARE } } : clickStyles;
  const rep = REPERTOIRES.find((r) => r.id === current.repertoire);
  if (rep) requireExplanations(); // the opening's name, in Hebrew loaded on demand (i18n.ts)

  return (
    <>
    <header className="stage-head drill-head">{head}</header>
    <main>
      <div className="board-wrap" dir="ltr" ref={boardRef}>
        <div className="board" translate="no">
        <Chessboard
          options={{
            id: 'drill',
            position: fen,
            boardOrientation: toMove === 'w' ? 'white' : 'black',
            onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
            onSquareClick,
            squareStyles,
            arrows,
            ...BOARD_THEME,
            allowDrawingArrows: false,
            canDragPiece: ({ piece }) => !answer && !checking && piece.pieceType[0] === toMove,
          }}
        />
        <BoardA11y id="drill" fen={fen} selected={selected} onCancel={clearSelection}
          hint={answer ? answer.text() : !hint || checking || !right ? undefined : hint === 1
            ? tr(msg`Hint: the piece on ${right.slice(0, 2)}`)
            : tr(msg`Hint: from ${right.slice(0, 2)} to ${right.slice(2, 4)}`)} />
        </div>
      </div>
      <aside ref={panelRef}>
        {/* the status and the answer, of a fixed height (it scrolls inside): the buttons under it never move */}
        <div className="panel-info">
        <div className={checking ? 'status status-checking' : answer && !answer.ok ? 'status status-paused' : 'status status-user'}>
          <span className="status-dot" aria-hidden />
          <span className="status-text">
            {checking
              ? tr('Checking…')
              : answer
                ? answer.ok
                  ? tr('Solved ✓')
                  : answer.shown
                    ? tr('That is the solution')
                    : tr('Not the right move')
                : tr(msg`Find the best move for ${side}`)}
          </span>
          {/* the position answered no longer counts as left */}
          <span className="pill">{tr(msg`${queue.length - index - (answer ? 1 : 0)} left`)}</span>
        </div>

        {/* the verdict first, then where the position is from */}
        {answer && (
          <div ref={answerCard} className={answer.ok ? 'card notice tone-ok' : 'card feedback tone-error'}>
            <strong>{answer.text()}</strong>
            {!answer.ok && <p className="muted">{tr('The green arrow shows the move. This position comes back at the end of the round.')}</p>}
            {current.lesson && onLesson && LINKED_TITLES[current.lesson] && (
              <button className="link drill-lesson" onClick={() => onLesson(current.lesson!)}>
                {tr(msg`To the lesson: ${tr(LINKED_TITLES[current.lesson])}`)} ›
              </button>
            )}
          </div>
        )}

        <div className="muted drill-meta">
          {current.source === 'basics'
            ? tr('From a lesson in Basics')
            : current.repertoire === 'basics'
            ? tr('From a game against the bot')
            : current.source === 'puzzle'
            ? tr('From a puzzle')
            : rep
              ? tr(msg`From training: ${repName(rep)}`)
              : isLocalGame(current.gameUrl)
                ? tr('From one of your games against the computer')
                : current.gameUrl?.startsWith('https://lichess.org/')
                ? tr('From one of your Lichess games')
                : tr('From one of your Chess.com games')}
          {current.puzzleId && (
            <>
              {' · '}
              <a href={`https://lichess.org/training/${current.puzzleId}`} target="_blank" rel="noreferrer">Lichess</a>
            </>
          )}
          {gamePage(current.gameUrl) && (
            <>
              {' · '}
              <a href={gamePage(current.gameUrl)} target="_blank" rel="noreferrer">{tr('Game')}</a>
            </>
          )}
          {' · '}{current.box === 0 ? tr('New position') : tr(msg`Step ${current.box} of ${MAX_BOX}`)}
        </div>
        <div className="muted">
          {current.source === 'basics'
            ? tr(msg`In the lesson you first tried ${current.played}.`)
            : current.source === 'puzzle'
            ? current.played === '—'
              ? tr('In the puzzle you skipped this position.') // a skip in a rush: no move was tried
              : current.played === SOLUTION_SHOWN
              ? tr('In the puzzle you asked for the solution here.')
              : tr(msg`In the puzzle you tried ${current.played}.`)
            : current.repertoire === 'basics'
            ? tr(msg`In the game you played ${current.played}.`)
            : current.played === SOLUTION_SHOWN
            ? tr('In the test you asked for a hint here.')
            : tr(msg`Last time here you played ${current.played}.`)}
        </div>

        {removedNote}
        </div>

        <div className="panel-buttons">
        <div className="buttons" ref={answerRow}>
          {answer ? (
            <button className="primary" onClick={next}>{tr('Next')}</button>
          ) : (
            <>
              <button onClick={showHint} disabled={checking || hint >= 2 || !right}>💡 {hint ? tr('Another hint') : tr('Hint')}</button>
              <button onClick={reveal} disabled={checking}>{tr('Show answer')}</button>
            </>
          )}
          {/* the next position can be removed too, right after one was (Undo brings back the last one) */}
          {/* on a phone "Remove" only: with the hint the three did not fit one row (English, Spanish), and the second row
              pushed the position's text down; the whole name stays for screen readers */}
          <button className="quiet remove-position" onClick={remove} disabled={checking}>
            <span className="remove-long">{tr('Remove from practice')}</span><span className="remove-short" aria-hidden>{tr('Remove')}</span>
          </button>
        </div>
        </div>
      </aside>
    </main>
    </>
  );
}
