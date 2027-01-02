import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Chess } from 'chess.js';
import { glide } from './motion';
import { Chessboard, type Arrow } from 'react-chessboard';
import { BoardA11y } from './BoardA11y';
import { explanationsNote, movesOf, REPERTOIRES, lineMoves, lineText, moveLabel, posKey, repName } from './repertoire';
import { FeedbackLink } from './FeedbackLink';
import { addCustomLine, importPgn, loadCustom, removeCustomLine, useRepertoire, withCustom, type CustomLine, type ImportResult } from './customLines';
import { hasExplanations, msg, requireExplanations, tr, useLang } from './i18n';
import { SOLUTION_SHOWN, saveMistake, todaysMistakes, useMistakeCount } from './mistakes';
import { dialogOpen } from './useDialog';
import { BLUE_ARROW, BOARD_THEME, GREEN_ARROW, LAST_MOVE, WRONG_MOVE, ltr, uciToArrow } from './chessUtils';
import { useClickToMove } from './useClickToMove';
import { playSound, useMoveSound } from './sound';
import { dayStreak, daysLabel, daysUsed } from './daily';
import { useScrollToMove } from './useScrollToMove';
import { useSwipeStep } from './useSwipeStep';
import { revealAboveTabs } from './revealAboveTabs';
import { useFitBoard } from './useFitBoard';
import { useSidePanel } from './useSidePanel';
import { readSession, readStored, useStored, writeSession } from './storage';
import { hasAnyMastery, hasMastered, isMastered, linesToRefresh, loadMastery, needsRefresh, recordRun, refreshDays } from './mastery';
import { count } from './stats';
import { InstallCard } from './InstallCard';
import { setHidden, useHiddenRepertoires } from './hiddenReps';
import { OpeningPicker } from './OpeningPicker';
import Welcome, { type WelcomeAnswer } from './basics/Welcome';
import { BEGINNER, shortName } from './openingGroups';
import { LineSheet, OpeningSheet } from './LearnSheets';
import { linkMissing, openedFromLink, shareUrl } from './sharedLine';
import { fromPage } from './arrival';
import { ARTICLES } from './articles';
import { go as goNav, replace as replaceNav, useNav } from './nav';
import StepIcon from './StepIcon';

const START = new Chess().fen();

/**
 * A button that goes away when pressed ("Got it" on a card, "Back to study"): the keyboard goes on from `to` (the
 * button the screen comes back with, or the next step), after the screen changed; it fell to the top of the page.
 */
const focusLater = (...to: RefObject<HTMLButtonElement | null>[]) =>
  requestAnimationFrame(() => to.map((r) => r.current).find((b) => b && !b.disabled)?.focus());

/** In "test me" mode: what happened on the user's last try. */
type QuizState = {
  wrong?: { san: string; to: string; correctUci: string };
  mistakes: number;
  /** A hint at this move of the line: 1 the piece, 2 also where it goes (it counts as a mistake, once a move). */
  hint?: { ply: number; level: 1 | 2 };
};
const HINT_SQUARE = 'rgba(106, 167, 232, 0.55)';

/**
 * Study a repertoire line move by move on a board, with the idea of the line and a note on key moves.
 * "Test me" replays the line: the user plays their side, the app plays the other.
 */
type Props = {
  onTrain: (repertoireId: string, focus?: string[]) => void; // focus: the opponent's moves of the line chosen
  onDrill: () => void;
  switcher?: ReactNode;
  /** The first visit's answer, to Basics: the first lesson (a beginner) or the placement test (knows the rules). */
  onBasics?: (answer: Exclude<WelcomeAnswer, 'player'>) => void;
  /** From the first visit's guide to the lessons of Basics. */
  onLessons?: () => void;
  /** The puzzle offered under the first question: opens it in Practice. */
  onPuzzle?: (id: string) => void;
};

const dueCount = () => todaysMistakes().length;
const shortNameOf = (id: string) => shortName(REPERTOIRES.find((r) => r.id === id)!);

export default function Learn({ onTrain, onDrill, switcher, onBasics, onLessons, onPuzzle }: Props) {
  const [storedRepId, setRepId] = useStored('learn-repertoire', REPERTOIRES[0].id);
  const { hidden, visible, toggle: toggleHidden } = useHiddenRepertoires();
  const [sheet, setSheet] = useState<'opening' | 'line' | null>(null); // the opening or the line picker
  const [removedBranch, setRemovedBranch] = useState<{ repId: string; branch: CustomLine; idx: number } | null>(null); // for "Undo"
  const [pickedForYou, setPickedForYou] = useState(false); // "Not sure? Recommend for me": say what was chosen
  const [fromLink, setFromLink] = useState(openedFromLink); // opened from a shared link: say it is that line
  const [missingNote, setMissingNote] = useState(linkMissing === 'opening'); // a link to nothing the app has
  const pickedText = () =>
    tr(msg`Chosen for you: ${shortNameOf(BEGINNER[0])} as White, ${shortNameOf(BEGINNER[1])} against ${'1.e4'} and ${shortNameOf(BEGINNER[2])} against ${'1.d4'}. You can change it any time from the opening button.`);
  // a hidden repertoire is not studied here: fall back to the first one shown
  const repId = visible.some((r) => r.id === storedRepId) ? storedRepId : visible[0].id;
  const rep = useRepertoire(repId); // includes the branches added from your games
  const [storedLine, setLineIdx] = useStored('learn-line', 0);
  const lineIdx = storedLine < rep.lines.length ? storedLine : 0;
  const line = rep.lines[lineIdx];
  const moves = useMemo(() => lineMoves(line.moves), [line]);
  // moves played on the board; after another tab or a reload, where this line was, a test in progress too (with the
  // mistakes it already has: a reload does not wipe one out)
  const [kept] = useState(() => {
    const k = readSession<{ rep: string; line: string; ply: number; test?: number } | null>('learn-ply', null);
    return k?.rep === rep.id && k.line === line.id ? k : null;
  });
  const [ply, setPly] = useState(() => (kept ? Math.max(0, Math.min(kept.ply, moves.length)) : 0));
  const [quiz, setQuiz] = useState<QuizState | null>(() => (kept && typeof kept.test === 'number' && kept.ply < moves.length ? { mistakes: kept.test } : null));
  const nextBtn = useRef<HTMLButtonElement>(null);
  const testBtn = useRef<HTMLButtonElement>(null);
  useEffect(
    () => writeSession('learn-ply', { rep: rep.id, line: line.id, ply, ...(quiz && ply < moves.length && { test: quiz.mistakes }) }),
    [rep.id, line.id, ply, quiz, moves.length],
  );
  const done = !!quiz && ply >= moves.length; // finished the line in test mode
  const [masteryVersion, setMasteryVersion] = useState(0); // bump to re-read the store
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mastery = useMemo(() => loadMastery(rep.id), [rep.id, masteryVersion]);
  const masteredCount = rep.lines.filter((l) => isMastered(mastery[l.id])).length;
  const [importOpen, setImportOpen] = useState(false);
  // opened from the opening list: the card is far down the panel on a phone (under the guide and the move's note), so
  // it comes into view, ready for the paste; and what the import says comes into view under it
  const importCard = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!importOpen) return;
    importCard.current?.scrollIntoView({ block: 'nearest', behavior: glide() });
    importCard.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [importOpen]);
  const [shared, setShared] = useState<'copied' | string | null>(null); // after Share: copied, or the link to copy by hand
  const [pgnText, setPgnText] = useState('');
  const [imported, setImported] = useState<ImportResult[]>([]);
  const [guideDismissed, setGuideDismissed] = useStored('guide-dismissed', false);
  const anyMastery = useMemo(() => hasAnyMastery(), [masteryVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // a first visit asks which openings you play (once, on every device of the account: the answer syncs)
  const [openingsChosen, setOpeningsChosen] = useStored('openings-chosen', false);
  const showPicker = !openingsChosen && !anyMastery && hidden.length === 0 && !openedFromLink;
  const showGuide = !guideDismissed && !anyMastery && !showPicker;
  // before the picker, "do you already play?" (Welcome.tsx): not after anything was done in Basics, but a game against the
  // bot tried from My games (its star, a16.1) is no answer
  const asksFirst = showPicker && !!onBasics && !Object.keys(readStored<object>('basics', {})).some((id) => id !== 'a16.1');
  // the answer "I already play", and the whole list opened from the three, are entries of the browser's history: Back (or
  // the phone's gesture) returns to the step before; it left the app
  const pick = useNav().pick ?? null;
  const showWelcome = asksFirst && !pick;
  // an entry of that choice reached after it was made (Forward, or made on another device): there is no choice there now
  useEffect(() => {
    if (pick && !showPicker) replaceNav({ pick: null });
  }, [pick, showPicker]);
  // not before the app was of use: a line passed without a mistake, or puzzles on two days
  const offerInstall = useMemo(() => hasMastered() || daysUsed() >= 2, [masteryVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // "today": the streak and the positions to review, when there are any (the daily puzzles are on the Practice tab)
  const due = useMistakeCount(dueCount);
  const streakDays = useMemo(() => dayStreak(), []); // it changes on another screen
  // mastered lines whose time to be tested again has come, in the openings shown (this one first)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const toRefresh = useMemo(() => linesToRefresh(visible.map(withCustom), rep.id), [visible, rep, masteryVersion]);
  const refreshNext = toRefresh.find((x) => x.repId !== rep.id || x.lineIdx !== lineIdx);
  const nextToLearn = [...rep.lines.keys()]
    .map((k) => (lineIdx + 1 + k) % rep.lines.length)
    .find((i) => i !== lineIdx && !isMastered(mastery[rep.lines[i].id]));

  const fen = ply === 0 ? START : moves[ply - 1].after;
  const userTurn = fen.split(' ')[1] === rep.userColor;
  const current = ply > 0 ? moves[ply - 1] : null;
  const next = moves[ply];
  const lang = useLang();
  const text = lineText(rep, line); // name, idea and notes in the current language
  const sharedText =
    linkMissing === 'line'
      ? tr(msg`The shared line is no longer in the app. Here is its opening: ${shortName(rep)}.`)
      : fromPage()
        ? tr(msg`From the page you read: ${shortName(rep)} — ${text.name}.`)
        : tr(msg`A line shared with you: ${shortName(rep)} — ${text.name}.`);
  const note = current ? text.notes[moveLabel(ply - 1, current.san)] : undefined;

  const go = (p: number) => {
    if (p > 0) count('line_viewed'); // once per device: the first step of a new user (stats.ts)
    setPly(Math.max(0, Math.min(moves.length, p)));
  };
  const pickLine = (repertoireId: string, idx: number, atPly = 0) => {
    if (quiz && !done) count('test_left'); // another line in the middle of a test
    setFromLink(false); // another line: the note was about the shared one
    setRemovedBranch((r) => (r && repertoireId === r.repId && atPly === 0 ? r : null)); // the undo goes with the opening it was for
    setRepId(repertoireId);
    setLineIdx(idx);
    setPly(atPly);
    setQuiz(null);
    setSheet(null);
  };

  // arrow keys step through the line (not while testing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || quiz || dialogOpen() || (e.target as HTMLElement).closest?.('input, select, textarea')) return; // defaultPrevented: the arrows between tabs (focusKeeper)
      if (e.key === 'ArrowRight') {
        count('line_viewed'); // as `go` does
        setPly((p) => Math.min(moves.length, p + 1));
      }
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quiz, moves.length]);

  /** Test mode: play the next move of the line; finishing the line records the run. */
  const advance = (mistakes: number) => {
    const np = ply + 1;
    setPly(np);
    if (np === moves.length) {
      count('test_done');
      if (!mistakes) count('test_clean');
      if (needsRefresh(mastery[line.id])) count('refresh_done');
      if (!mistakes && !isMastered(mastery[line.id])) count('line_first_mastered'); // once per device: the first line passed
      recordRun(rep.id, line.id, mistakes);
      if (!mistakes) playSound('success', 0.15);
      setMasteryVersion((v) => v + 1);
    }
  };

  // test mode: the app plays the other side's moves of the line
  useEffect(() => {
    if (!quiz || done || quiz.wrong || userTurn) return;
    const t = setTimeout(() => advance(quiz.mistakes), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz, done, userTurn, ply]);

  /** Other lines of this repertoire that reach this same position (also by transposition) and go on differently. */
  const branches = useMemo(() => {
    const here = posKey(fen);
    const out: { lineIdx: number; atPly: number; san: string; name: string }[] = [];
    rep.lines.forEach((l, i) => {
      if (i === lineIdx) return;
      const ms = movesOf(l);
      for (let k = 0; k < ms.length; k++) {
        if (posKey(ms[k].before) !== here) continue;
        if (ms[k].san !== next?.san) out.push({ lineIdx: i, atPly: k, san: ms[k].san, name: lineText(rep, l).name });
        break;
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, lineIdx, next, rep, lang]);

  const onMove = (from: string, to: string) => {
    if (!next) return false;
    // studying: the move of the arrow, played on the board, steps on like "Next" (any other one goes back, nothing counts)
    if (!quiz) {
      if (from + to !== next.from + next.to) return false;
      go(ply + 1);
      return true;
    }
    if (done || quiz.wrong || !userTurn) return false;
    let san: string;
    try {
      san = new Chess(fen).move({ from, to, promotion: 'q' }).san;
    } catch {
      return false;
    }
    if (san === next.san) {
      advance(quiz.mistakes);
      return true;
    }
    saveMistake({ fen, played: san, correct: next.san, source: 'book', repertoire: rep.id });
    count('test_wrong');
    playSound('error');
    setQuiz({ ...quiz, mistakes: quiz.mistakes + 1, wrong: { san, to, correctUci: next.from + next.to + (next.promotion ?? '') } });
    return false; // the piece goes back; the right move is shown
  };

  /** Test mode: a hint at the user's move (the piece, then where it goes). The line is not passed clean then, and the
   *  position comes back in "My mistakes", as after a wrong move. */
  const hintLevel = quiz?.hint && quiz.hint.ply === ply ? quiz.hint.level : 0;
  const giveHint = () => {
    if (!quiz || !next || done || quiz.wrong || !userTurn || hintLevel >= 2) return;
    if (!hintLevel) {
      saveMistake({ fen, played: SOLUTION_SHOWN, correct: next.san, source: 'book', repertoire: rep.id });
    }
    setQuiz({ ...quiz, mistakes: quiz.mistakes + (hintLevel ? 0 : 1), hint: { ply, level: hintLevel ? 2 : 1 } });
  };

  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => (quiz ? !done && !quiz.wrong && color === rep.userColor : next?.color === color),
    onMove,
  );
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>(`${repId}:${lineIdx}:${ply}:${!!quiz}:${showGuide}`);
  const movesRef = useScrollToMove<HTMLOListElement>(`${lineIdx}:${ply}`);
  useMoveSound(fen);

  // the end of a test: on a phone its card (what next) is under the board, so it is scrolled into view above the tab bar
  const doneCard = useRef<HTMLDivElement>(null);
  // a sideways swipe on the move's note steps through the line (not in a test: the board is the user's then)
  const noteCard = useRef<HTMLDivElement>(null);
  useSwipeStep(noteCard, () => go(ply - 1), () => go(ply + 1), !quiz);
  useEffect(() => {
    if (done) return revealAboveTabs(() => doneCard.current);
  }, [done]);
  // a wrong move in a test locks the board until "Try again": on a phone that button must not sit under the tab bar
  const wrongCard = useRef<HTMLDivElement>(null);
  const isWrong = !!quiz?.wrong;
  useEffect(() => {
    if (isWrong) return revealAboveTabs(() => wrongCard.current);
  }, [isWrong]);

  const startQuiz = () => {
    count('test_started');
    setPly(0);
    setQuiz({ mistakes: 0 });
  };
  /** A link that opens this line in Learn: the share menu of the phone, or copied; if neither works, shown to copy by hand. */
  const share = async () => {
    const url = shareUrl(rep.id, line.id);
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: `${repName(rep)} — ${text.name}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared('copied');
      setTimeout(() => setShared(null), 2500);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setShared(url); // AbortError: the share menu was closed
    }
  };
  /** Opens a line to refresh and starts its test at once. */
  const startRefresh = (x: { repId: string; lineIdx: number }) => {
    count('test_started');
    pickLine(x.repId, x.lineIdx);
    setQuiz({ mistakes: 0 });
  };

  const arrows: Arrow[] = [];
  if (quiz?.wrong) arrows.push(uciToArrow(quiz.wrong.correctUci, GREEN_ARROW));
  else if (!quiz && next) arrows.push(uciToArrow(next.from + next.to, BLUE_ARROW)); // study: show what comes next

  const squareStyles: Record<string, React.CSSProperties> = { ...clickStyles };
  if (current) {
    squareStyles[current.from] = { background: LAST_MOVE };
    squareStyles[current.to] = { background: LAST_MOVE };
  }
  if (quiz?.wrong) squareStyles[quiz.wrong.to] = { background: WRONG_MOVE };
  if (hintLevel && next && !quiz?.wrong) {
    squareStyles[next.from] = { background: HINT_SQUARE };
    if (hintLevel >= 2) squareStyles[next.to] = { background: HINT_SQUARE };
  }

  const lastPly = ply - 1;
  const whose = (i: number) => (i % 2 === 0 ? 'w' : 'b') === rep.userColor;
  // "Play this opening" from a line: the computer plays that line's moves while they are in the book, then its own
  const lineFocus = moves.filter((_, i) => !whose(i)).map((m) => m.san);

  // the first visit: do you already play? A beginner goes to Basics, a player to the openings
  if (showWelcome)
    return (
      <div className="learn">
        {/* a first visit from a link to a line that is not here: said before the first question, not after it */}
        {missingNote && (
          <div className="card picked-note" role="status">
            <p>{tr('The shared line was not found: the link may be cut, or from a newer version of the app.')}</p>
          </div>
        )}
        <Welcome onAnswer={(a) => (a === 'player' ? goNav({ pick: 'three' }) : onBasics!(a))} onPuzzle={onPuzzle} />
      </div>
    );

  // past the first question, the openings' names and notes: in Hebrew loaded on demand (i18n.ts), awaited here so no
  // English name shows first
  requireExplanations();

  // the first visit: which openings do you play — the whole screen, before the board
  if (showPicker)
    return (
      <div className="learn">
        {/* the way back to Basics: a learner who only looks at the openings is not shut in the list of them */}
        <header className="stage-head picker-head">
          {/* the step before, for who does not use the phone's Back */}
          {(pick === 'all' || asksFirst) && (
            <button className="ghost picker-back" onClick={() => goNav({ pick: pick === 'all' && asksFirst ? 'three' : null })}>
              <span aria-hidden>‹</span> <span className="picker-back-name">{tr('Back')}</span>
            </button>
          )}
          {switcher}
        </header>
        <OpeningPicker
          list={pick === 'all'}
          onList={() => goNav({ pick: 'all' })}
          onDone={(next, recommended) => {
            goNav({ pick: null });
            setHidden(next);
            setOpeningsChosen(true);
            count('openings_chosen');
            // which way: the three recommended, every one, or the learner's own
            count(recommended ? 'openings_recommended' : next.length === 0 ? 'openings_all' : 'openings_own');
            setPickedForYou(!!recommended);
            window.scrollTo(0, 0); // the list was long: start the study screen at its top
          }}
        />
      </div>
    );

  return (
    <div className="learn screen">

      {/* what you study: the opening and its line, each one tap away (a list opens below) */}
      <header className="learn-header stage-head">
        {switcher}
        <button className="picker-btn opening-btn" aria-haspopup="dialog" onClick={() => setSheet('opening')}>
          <span className="picker-btn-label">{tr('Opening')}</span>
          {/* on a phone the two buttons share a row: the name without "(White)" (the board shows the side) */}
          <span className="picker-btn-value">
            <span className="name-full">{repName(rep)}</span>
            <span className="name-short">{shortName(rep)}</span>
          </span>
          <span className="picker-btn-meta progress-pill" title={tr('Lines you passed in a test with no mistakes')}>
            ✓ {masteredCount}/{rep.lines.length}
          </span>
          <span className="picker-btn-arrow" aria-hidden>▾</span>
        </button>
        <button className="picker-btn line-btn" aria-haspopup="dialog" onClick={() => setSheet('line')}>
          <span className="picker-btn-label">{tr('Line')}</span>
          <span className="picker-btn-value">
            {isMastered(mastery[line.id]) ? '✓ ' : ''}
            {text.name}
          </span>
          <span className="picker-btn-meta">{lineIdx + 1}/{rep.lines.length}</span>
          <span className="picker-btn-arrow" aria-hidden>▾</span>
        </button>
        {!showGuide && !quiz && (streakDays > 0 || due > 0 || toRefresh.length > 0) && (
          <div className="today today-head" role="group" aria-label={tr('Today')}>
            {streakDays > 0 && <span className="pill">🔥 {daysLabel(streakDays)}</span>}
            {due > 0 && (
              <button onClick={() => onDrill()}>↻ {due === 1 ? tr('Review 1 position') : tr(msg`Review ${due} positions`)}</button>
            )}
            {toRefresh.length > 0 && (
              <button className="refresh-lines" onClick={() => startRefresh(toRefresh[0])}>
                🔁 {toRefresh.length === 1 ? tr('Refresh 1 line') : tr(msg`Refresh ${toRefresh.length} lines`)}
              </button>
            )}
          </div>
        )}
      </header>

      {sheet === 'opening' && (
        <OpeningSheet
          current={rep.id}
          hidden={hidden}
          visible={visible}
          onPick={(id) => pickLine(id, 0)}
          onToggle={toggleHidden}
          onImport={() => {
            setSheet(null);
            setImportOpen(true);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'line' && <LineSheet rep={rep} current={lineIdx} onPick={(i, at) => pickLine(rep.id, i, at)} onClose={() => setSheet(null)} />}

      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          <div className="board" translate="no">
            <Chessboard
              options={{
                id: 'learn',
                position: fen,
                boardOrientation: rep.userColor === 'w' ? 'white' : 'black',
                onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
                onSquareClick,
                arrows,
                squareStyles,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) =>
                  quiz ? !done && !quiz.wrong && piece.pieceType[0] === rep.userColor : piece.pieceType[0] === next?.color,
              }}
            />
            {/* in a test, a wrong move and the result are said too (a screen reader heard only the moves) */}
            <BoardA11y id="learn" fen={fen} selected={selected} onCancel={clearSelection} lastMove={current?.san}
              hint={quiz?.wrong
                ? `${tr('You played')} ${quiz.wrong.san}. ${tr(msg`The line plays ${next ? next.san : ''} here. The green arrow shows it. The position was saved for review.`)}`
                : done && quiz
                  ? quiz.mistakes
                    ? tr('Almost! Go through the line once more without mistakes to mark it ✓')
                    : tr('Line mastered ✓')
                  : undefined} />
          </div>
        </div>

        <aside ref={panelRef}>
          {/* the screen's text, of a fixed height (it scrolls inside): the buttons under it never move */}
          <div className="panel-info">
          {quiz ? (
            <div className={quiz.wrong ? 'status status-paused' : userTurn || done ? 'status status-user' : 'status status-opponent'}>
              <span className="status-dot" aria-hidden />
              <span className="status-text">
                {done
                  ? quiz.mistakes
                    ? quiz.mistakes === 1
                      ? tr('Line finished! 1 mistake')
                      : tr(msg`Line finished! ${quiz.mistakes} mistakes`)
                    : tr('Line finished! No mistakes ✓')
                  : quiz.wrong
                    ? tr('Not the move of the line')
                    : userTurn
                      ? tr('Play the next move of the line')
                      : tr('Opponent is moving…')}
              </span>
              {userTurn && !done && !quiz.wrong && (
                <button className="ghost small test-hint" onClick={giveHint} disabled={hintLevel >= 2}>
                  💡 {hintLevel ? tr('Another hint') : tr('Hint')}
                </button>
              )}
              <span className="pill">{tr('Test')} · {Math.min(ply, moves.length)}/{moves.length}</span>
            </div>
          ) : (
            <div ref={noteCard} className="card learn-move">
              <div className="learn-move-head">
                {current ? <strong className="move-label">{moveLabel(ply - 1, current.san)}</strong> : <strong>{tr('Starting position')}</strong>}
                {current && <span className="pill">{whose(ply - 1) ? tr('Your move') : tr('Opponent')}</span>}
              </div>
              {/* a phone's first visit: the guide is under the screen's edge, so what to do is said here, in a line */}
              {showGuide && !current && <p className="learn-first">{tr('Press Next: every move comes with its reason.')}</p>}
              <p>{note ?? (current ? '' : text.idea)}</p>
              {/* how to go on: for the first moves; then only which move is next (it was longer than most explanations) */}
              {next && (
                <p className="muted">
                  {tr('Next:')} {ltr(moveLabel(ply, next.san))}
                  {ply < 3 && <> — {tr('the blue arrow shows it: play it on the board, or press Next.')}</>}
                </p>
              )}
              {!next && <p className="muted">{tr('End of the line.')}</p>}
            </div>
          )}

          {/* what a hint costs, before it is used and after: it was said nowhere, and the test ended with a mistake never made */}
          {quiz && !done && !quiz.wrong && (
            <p className="muted hint-cost">{hintLevel ? tr('The hint was counted as a mistake.') : tr('A hint counts as a mistake in the test.')}</p>
          )}
          {/* the start of a test: which line it is (several begin alike), and who plays what */}
          {quiz && !quiz.wrong && ply < 2 && (
            <div className="card test-start">
              <strong>{text.name}</strong>
              <p className="muted">
                {rep.userColor === 'w' ? tr('You play White, the computer answers for Black.') : tr('You play Black, the computer answers for White.')}
              </p>
            </div>
          )}

          {quiz?.wrong && (
            <div ref={wrongCard} className="card feedback tone-error">
              <strong>{tr('You played')} {ltr(quiz.wrong.san)}</strong>
              <p>
                {tr(msg`The line plays ${next ? next.san : ''} here. The green arrow shows it. The position was saved for review.`)}
              </p>
              <div className="buttons">
                <button className="primary" onClick={() => setQuiz({ ...quiz, wrong: undefined })}>{'↩\uFE0E'} {tr('Try again')}</button>
              </div>
            </div>
          )}

          {done && quiz && (
            <div ref={doneCard} className={quiz.mistakes ? 'card notice tone-warn learn-done' : 'card notice tone-ok learn-done'}>
              <strong>
                {quiz.mistakes
                  ? tr('Almost! Go through the line once more without mistakes to mark it ✓')
                  : nextToLearn === undefined
                    ? tr(msg`You master all lines of ${repName(rep)} 🎉 — now practice them in a game.`)
                    : tr('Line mastered ✓')}
              </strong>
              {!quiz.mistakes && (
                <p className="muted">{tr(msg`It comes back for a test in ${daysLabel(refreshDays(mastery[line.id]))}: a clean run on another day makes the wait longer.`)}</p>
              )}
              <p className="learn-done-idea">{text.idea}</p>
              <FeedbackLink where={`learn:${rep.id}/${line.id}`.slice(0, 60)} label={tr('An explanation unclear? Tell us')} />
              <div className="buttons">
                <button className={quiz.mistakes ? 'primary' : 'ghost'} onClick={startQuiz}>↻ {tr('Again')}</button>
                {!quiz.mistakes && refreshNext && (
                  <button className="primary next-refresh" onClick={() => startRefresh(refreshNext)}>
                    {tr('Next line to refresh ›')}
                  </button>
                )}
                {nextToLearn !== undefined && !(refreshNext && !quiz.mistakes) && (
                  <button className={quiz.mistakes ? 'ghost' : 'primary'} onClick={() => pickLine(rep.id, nextToLearn)}>
                    {tr('Next line to learn ›')}
                  </button>
                )}
                {nextToLearn === undefined && !quiz.mistakes && (
                  <button className="primary" onClick={() => onTrain(rep.id, lineFocus)}>♟ {tr('Play this opening')}</button>
                )}
              </div>
            </div>
          )}

          </div>

          {/* the button rows: on a phone they stay right under the board, the rest scrolls under them */}
          <div className="panel-buttons">
          {quiz ? (
            <div className="actions actions-2">
              <button
                onClick={() => {
                  if (!done) count('test_left'); // back to study before the end of the line
                  setQuiz(null);
                  focusLater(testBtn);
                }}
              >
                <span className="icon" aria-hidden>📖</span>{tr('Back to study')}
              </button>
              <button onClick={() => onTrain(rep.id, lineFocus)}>
                <span className="icon" aria-hidden>♟</span>{tr('Play this opening')}
              </button>
            </div>
          ) : (
            <>
              <div className="stepper">
                <button onClick={() => go(0)} disabled={ply === 0} aria-label={tr('To the start')}><StepIcon to="start" flip /></button>
                <button onClick={() => go(ply - 1)} disabled={ply === 0}>‹ {tr('Previous')}</button>
                <button ref={nextBtn} className={next ? 'primary' : undefined} onClick={() => go(ply + 1)} disabled={!next}>{tr('Next')} ›</button>
                <button onClick={() => go(moves.length)} disabled={!next} aria-label={tr('To the end')}><StepIcon to="end" flip /></button>
              </div>
              <div className="actions actions-2">
                {/* at the end of the line "Next" has nowhere to go: the test is the next step, so it is the main button */}
                <button ref={testBtn} className={next ? undefined : 'primary'} onClick={startQuiz}>
                  <span className="icon" aria-hidden>🎯</span>{tr('Test me on this line')}
                </button>
                <button onClick={() => onTrain(rep.id, lineFocus)}>
                  <span className="icon" aria-hidden>♟</span>{tr('Play this opening')}
                </button>
              </div>
            </>
          )}
          </div>

          {/* a phone has no room for Today in the header row: it comes first under the buttons */}
            {!showGuide && !quiz && (streakDays > 0 || due > 0 || toRefresh.length > 0) && (
              <div className="today today-phone" role="group" aria-label={tr('Today')}>
                {streakDays > 0 && <span className="pill">🔥 {daysLabel(streakDays)}</span>}
                {due > 0 && (
                  <button onClick={() => onDrill()}>↻ {due === 1 ? tr('Review 1 position') : tr(msg`Review ${due} positions`)}</button>
                )}
                {toRefresh.length > 0 && (
                  <button className="refresh-lines" onClick={() => startRefresh(toRefresh[0])}>
                    🔁 {toRefresh.length === 1 ? tr('Refresh 1 line') : tr(msg`Refresh ${toRefresh.length} lines`)}
                  </button>
                )}
              </div>
            )}
          {/* right after the move's text, which it is about: under the guide it was below a phone's screen */}
          {!hasExplanations() && <p className="muted lang-note">{explanationsNote()}</p>}
          {/* occasional cards: under the buttons, so they never move the board or the buttons */}
          {/* "Not sure? Recommend for me": which openings were chosen. On a first visit inside the guide (one card, so on a
              phone the board still fits above the tab bar), otherwise a card of its own */}
          {pickedForYou && !showGuide && (
            <div className="card picked-note" role="status">
              <p>{pickedText()}</p>
              <button className="ghost small" onClick={() => { setPickedForYou(false); focusLater(nextBtn, testBtn); }}>{tr('Got it')}</button>
            </div>
          )}
          {missingNote && (
            <div className="card picked-note" role="status">
              <p>{tr('The shared line was not found: the link may be cut, or from a newer version of the app.')}</p>
              <button className="ghost small" onClick={() => { setMissingNote(false); focusLater(nextBtn, testBtn); }}>{tr('Got it')}</button>
            </div>
          )}
          {/* on a phone first under the buttons until a move is shown (it was in the guide, below the screen's edge): who
              came from a friend's link may not play at all, and saw no first question */}
          {fromLink && !quiz && (
            <div className="card picked-note shared-note" role="status">
              <p>
                {sharedText}
                {showGuide && onBasics && <button className="link" onClick={() => onBasics('beginner')}>{tr('New to chess? Start here')}</button>}
              </p>
              <button className="ghost small" onClick={() => { setFromLink(false); focusLater(nextBtn, testBtn); }}>{tr('Got it')}</button>
            </div>
          )}
          {/* not in a test: on a phone it filled the panel and pushed what the test asks ("Play the next move of the line")
              and its hint out of view, until a wrong move; it comes back after the test */}
          {showGuide && !quiz && (
            <div className="card guide">
              {/* "Got it" beside the title: on a phone the board and its step buttons still fit above the tab bar */}
              <div className="guide-head">
                <strong>{tr('How to learn here')}</strong>
                <button className="ghost small" onClick={() => { setGuideDismissed(true); setPickedForYou(false); focusLater(nextBtn, testBtn); }}>{tr('Got it')}</button>
              </div>
              {pickedForYou && <p className="guide-picked" role="status">{tr(msg`Chosen for you: ${shortNameOf(BEGINNER[0])}, ${shortNameOf(BEGINNER[1])} and ${shortNameOf(BEGINNER[2])}.`)}</p>}
              <ol>
                <li><b>{tr('Learn')}</b> — {tr('step through a line move by move and read why each move is played.')}</li>
                <li><b>{tr('Test me')}</b> — {tr('play the line yourself until there are no mistakes (✓).')}</li>
                <li><b>{tr('Play')}</b> — {tr('train against the computer; every step off the line is stopped and corrected.')}</li>
                <li><b>{tr('Practice')}</b> — {tr('daily puzzles, and a few minutes a day on the positions you got wrong.')}</li>
              </ol>
              {onLessons && <button className="link to-lessons" onClick={onLessons}>{tr('Too advanced? To the lessons')}</button>}
            </div>
          )}

          {removedBranch && (
            // removed by mistake: it comes back with its progress (the marks are kept by the branch's moves)
            <p className="removed-note" role="status">
              {tr('Branch removed.')}{' '}
              <button
                className="link"
                onClick={() => {
                  const { repId: r, branch, idx } = removedBranch;
                  addCustomLine(r, branch.moves.split(' '), branch.dev, branch.from);
                  setRemovedBranch(null);
                  pickLine(r, idx);
                }}
              >
                {tr('Undo')}
              </button>
            </p>
          )}
          {!showGuide && !quiz && offerInstall && <InstallCard />}
            {line.custom && (
              <button
                className="link remove-branch"
                onClick={() => {
                  const kept = loadCustom(rep.id).find((c) => c.moves === line.moves);
                  removeCustomLine(rep.id, line.moves);
                  if (kept) setRemovedBranch({ repId: rep.id, branch: kept, idx: lineIdx });
                  pickLine(rep.id, 0);
                }}
              >
                {tr('Remove this branch')}
              </button>
            )}
          {importOpen && (
            <section className="card import-card" ref={importCard}>
              <h3>{tr(msg`Import a line into ${repName(rep)}`)}</h3>
              <p className="muted">
                {tr('Paste a PGN (several games are fine) or moves like 1.e4 c6 2.d4 d5. Only the main line is used; each line is checked against your repertoire and added as a ★ branch.')}
              </p>
              <textarea
                dir="ltr"
                rows={4}
                value={pgnText}
                onChange={(e) => {
                  setPgnText(e.target.value);
                  setImported((r) => (r.some((x) => !x.ok) ? r.filter((x) => x.ok) : r)); // what was wrong was about the old text
                }}
                placeholder="1.e4 c6 2.d4 d5 3.Nc3 dxe4 ..."
              />
              <div className="buttons">
                <button
                  className="primary"
                  disabled={!pgnText.trim()}
                  onClick={() => {
                    const r = importPgn(rep.id, pgnText);
                    setImported(r);
                    if (r.some((x) => x.ok)) setPgnText('');
                  }}
                >
                  {tr('Import')}
                </button>
                <button className="ghost" onClick={() => setImportOpen(false)}>{tr('Close')}</button>
              </div>
              {imported.length > 0 && (
                <ul className="import-results" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
                  {imported.map((r, i) => (
                    <li key={i} className={r.ok ? 'ok' : 'warn'}>{r.ok ? '✓' : '✕'} {r.text}</li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <ol className="moves" translate="no" dir="ltr" ref={movesRef}>
            {moves.map((_, i) =>
              i % 2 === 0 ? (
                <li key={i}>
                  <span className="move-no">{i / 2 + 1}.</span>
                  {[i, i + 1].map((j) =>
                    moves[j] ? (
                      <button
                        key={j}
                        className={`move${j === lastPly ? ' last' : ''}${whose(j) ? ' mine' : ''}${text.notes[moveLabel(j, moves[j].san)] ? ' noted' : ''}`}
                        onClick={() => !quiz && go(j + 1)}
                        disabled={!!quiz}
                        // one stop of Tab for the whole list (the move shown); the arrow keys go along it
                        tabIndex={j === Math.max(lastPly, 0) ? 0 : -1}
                      >
                        {quiz && j >= ply ? '•••' : moves[j].san}
                      </button>
                    ) : (
                      <span key={j} />
                    ),
                  )}
                </li>
              ) : null,
            )}
          </ol>

          {!quiz && branches.length > 0 && (
            <div className="card branches">
              <h3>{tr('From here in other lines')}</h3>
              <div className="chips">
                {branches.map((b) => (
                  <button key={b.lineIdx} className="chip" onClick={() => pickLine(rep.id, b.lineIdx, b.atPly)}>
                    {ltr(moveLabel(b.atPly, b.san))} · {b.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!quiz && text.idea && current && (
            <div className="card idea">
              <h3>{tr('The idea of the line')}</h3>
              <p>{text.idea}</p>
            </div>
          )}

          {!quiz && !line.custom && (
            <p className="share-line">
              <button className="link" onClick={() => void share()}>🔗 {tr('Share this line')}</button>
              {shared === 'copied' && <span className="muted" role="status">{tr('Link copied')}</span>}
              {shared && shared !== 'copied' && (
                <input dir="ltr" readOnly value={shared} aria-label={tr('Share this line')} onFocus={(e) => e.target.select()} />
              )}
              {lang === 'he' && ARTICLES[rep.id] && <a href={`/openings/${ARTICLES[rep.id]}`}>{tr('Read about this opening')}</a>}
            </p>
          )}
        </aside>
      </main>
    </div>
  );
}
