import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { Chessboard, type Arrow } from 'react-chessboard';
import { BoardA11y } from './BoardA11y';
import {
  applyUci,
  isCorrect,
  loadPuzzles,
  loadStats,
  markSeen,
  pickNext,
  pickRush,
  recordResult,
  recordRush,
  RUSH_SECONDS,
  RUSH_STRIKES,
  rushNext,
  rushStart,
  solverColor,
  THEME_GROUPS,
  themeLabel,
  themeNames,
  weakestTheme,
  type Puzzle,
  type PuzzleMode,
} from './puzzleData';
import { Sheet } from './LearnSheets';
import { dayKey } from './statsCore';
import { hiddenIds, visibleOf } from './hiddenReps';
import { repName } from './repertoire';
import { SOLUTION_SHOWN, saveMistake } from './mistakes';
import { DAILY_GOAL, dayStreak, recordPuzzleDay, usePuzzlesToday, daysLabel } from './daily';
import { readSession, useStored, writeSession } from './storage';
import { msg, requireExplanations, tr, trKey } from './i18n';
import { BOARD_THEME, GREEN_ARROW, LAST_MOVE, WRONG_MOVE, badgeSpot, ltr, uciToArrow } from './chessUtils';
import { WELCOME_PUZZLE } from './basics/welcomePuzzle';
import { goTo } from './nav';
import { useClickToMove } from './useClickToMove';
import { playSound, useMoveSound } from './sound';
import { useFitBoard } from './useFitBoard';
import { revealAboveTabs } from './revealAboveTabs';
import { useSidePanel } from './useSidePanel';
import { count } from './stats';

/**
 * intro: the opponent's first move is about to be played · solving: your turn · opponent: their reply is coming
 * solved: done (clean, or after a mistake) · shown: the solution was played out for you
 */
type Status = 'intro' | 'solving' | 'opponent' | 'solved' | 'shown';

/** After a wrong try at the first puzzle, in place of what it cost. */
const FIRST_NUDGE = trKey('Look for a check the king cannot get away from.');

const PICKER = THEME_GROUPS.flatMap((g) => g.themes);

const HINT_SQUARE = 'rgba(106, 167, 232, 0.55)';

/** The repertoires the user plays (not hidden), for "from my openings". */
const myOpenings = () => visibleOf(hiddenIds());

/** `head`: what goes first in the header row (Practice's switch between puzzles and My mistakes); `onMistakes` goes there. */
export default function Puzzles({ head, onMistakes }: { head?: ReactNode; onMistakes?: () => void }) {
  const [all, setAll] = useState<Puzzle[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [storedMode, setMode] = useStored<PuzzleMode>('puzzle-mode', 'level');
  const [storedTheme, setTheme] = useStored<string>('puzzle-theme', 'fork');
  // "Mates" was a mode of its own: now a theme of the picker (any mate)
  const mode: PuzzleMode = storedMode === 'mates' ? 'theme' : storedMode === 'rush' ? 'level' : storedMode;
  const theme = storedMode === 'mates' ? 'mate' : storedTheme;
  // stored once as the theme, so "Back to puzzles" and every next puzzle stay on mates
  useEffect(() => {
    if (storedMode !== 'mates') return;
    setTheme('mate');
    setMode('theme');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [picker, setPicker] = useState(false);
  /** A rush under way (three minutes, three mistakes) or just over; never kept over a reload. */
  type Rush = { startAt: number; strikes: number; score: number; target: number; used: string[]; missed: { fen: string; played: string; correct: string; id: string }[]; added?: number; over: boolean };
  const [rush, setRush] = useState<Rush | null>(null);
  const [rushAsk, setRushAsk] = useState(false); // what a rush is, before its clock runs
  const [now, setNow] = useState(() => Date.now());
  const [stats, setStats] = useState(loadStats);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [fen, setFen] = useState(new Chess().fen());
  const [ply, setPly] = useState(0); // index of the next move in puzzle.moves
  const [status, setStatus] = useState<Status>('intro');
  const [first, setFirst] = useState(false); // the welcome's puzzle, the first one of a newcomer: a task, not a rating
  const [failed, setFailed] = useState(false); // a mistake or "show solution" — rated as not solved
  const [wrong, setWrong] = useState<string | null>(null); // the right move's UCI after a second wrong try
  const [missed, setMissed] = useState(0); // wrong tries at this move: the first one gets another chance
  const [wrongAt, setWrongAt] = useState<string | null>(null); // the square of the last wrong try: marked until the next tap
  const [rightSoFar, setRightSoFar] = useState(false); // a right move in the middle: said, so the answer is not taken for a mistake
  const [hint, setHint] = useState(0); // 1: the piece to move is marked; 2: and where it goes
  const [hintLast, setHintLast] = useState(false); // the hint came after the last wrong try: the status line speaks of it
  const [usedHint, setUsedHint] = useState(false); // solved after a hint: rated half, like a draw
  const [delta, setDelta] = useState<number | null>(null);
  const today = usePuzzlesToday(); // follows every puzzle, and midnight when the app stays open
  const [goalJustMet, setGoalJustMet] = useState(false);
  const [lastMove, setLastMove] = useState<{ uci: string; san: string } | null>(null); // san: announced to a screen reader
  const timers = useRef<number[]>([]);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const start = useCallback((p: Puzzle | undefined) => {
    clearTimers();
    setPuzzle(p ?? null);
    setWrong(null);
    setWrongAt(null);
    setMissed(0);
    setRightSoFar(false);
    setHint(0);
    setUsedHint(false);
    setFailed(false);
    setDelta(null);
    setGoalJustMet(false);
    setLastMove(null);
    if (!p) return;
    setFirst(p.id === WELCOME_PUZZLE.id && loadStats().played === 0);
    setFen(p.fen);
    setPly(0);
    setStatus('intro');
    later(() => {
      const first = applyUci(p.fen, p.moves[0]); // the opponent's move that sets up the puzzle
      setFen(first.fen);
      setLastMove({ uci: p.moves[0], san: first.san });
      setPly(1);
      setStatus('solving');
    }, 600);
  }, []);

  useEffect(() => {
    let alive = true;
    loadPuzzles()
      .then((list) => {
        if (!alive) return;
        setAll(list);
        const s = loadStats();
        // after a reload, the puzzle that was on the board (not yet finished) again, from its start
        const kept = readSession<string | null>('puzzle', null);
        start(list.find((p) => p.id === kept) ?? pickNext(list, mode, s.rating, s.seen, myOpenings(), undefined, theme));
      })
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
    // first load only; changing the mode picks a new puzzle through changeMode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the puzzle on the board until it is finished (solved, shown, or failed: its answer was shown), for a reload
  useEffect(() => {
    // not a rush's puzzle: a rush is never kept over a reload, and its puzzle does not belong to the mode it comes back in
    if (puzzle) writeSession('puzzle', rush || status === 'solved' || status === 'shown' || failed ? null : puzzle.id);
  }, [puzzle, status, failed, rush]);

  const rate = (p: Puzzle, score: number) => {
    if (rush) return; // a rush changes no rating
    count(score > 0 ? 'puzzle_solved' : 'puzzle_missed');
    const r = recordResult(p, score, !first);
    setStats(r.stats);
    setDelta(r.delta);
  };

  /** Fails the puzzle once: the rating goes down, and later tries no longer count. */
  const fail = (p: Puzzle) => {
    if (failed) return;
    setFailed(true);
    rate(p, 0);
  };

  const finish = (p: Puzzle) => {
    if (rush && !rush.over) {
      playSound('success', 0.1);
      const next = { ...rush, score: rush.score + 1, target: rushNext(rush.target) };
      setRush(next);
      setStatus('solved');
      // a puzzle solved in a rush is solved: it counts for today's goal (not for the rating; no message in the middle of the rush)
      recordPuzzleDay();
      later(() => rushPuzzle(next), 250);
      return;
    }
    setStatus('solved');
    setWrong(null);
    playSound('success', 0.15);
    if (!failed) rate(p, usedHint ? 0.5 : 1);
    // the daily goal: puzzles solved, also with help or after a wrong try — not one whose solution was shown
    const n = recordPuzzleDay();
    setGoalJustMet(n === DAILY_GOAL);
  };

  const onMove = (from: string, to: string) => {
    if (!puzzle || status !== 'solving' || rush?.over) return false; // a rush that ended leaves its last puzzle as it was
    const uci = from + to;
    let san: string;
    try {
      san = new Chess(fen).move({ from, to, promotion: 'q' }).san;
    } catch {
      return false;
    }
    if (!isCorrect(puzzle, ply, fen, uci)) {
      playSound('error');
      if (rush && !rush.over) {
        rushMiss(puzzle, san);
        return false;
      }
      const right = puzzle.moves[ply];
      // like Lichess: the first wrong try counts as a miss but gives another chance; the second one shows the move
      setMissed(missed + 1);
      if (missed >= 1) setWrong(right);
      setWrongAt(to);
      setHintLast(false);
      if (!failed) {
        // the position comes back in "My mistakes"
        saveMistake({ fen, played: san, correct: applyUci(fen, right).san, source: 'puzzle', repertoire: 'puzzle', puzzleId: puzzle.id });
      }
      fail(puzzle);
      return false;
    }
    // the solution's own move (keeps an under-promotion), or another move that mates
    const played = uci === puzzle.moves[ply].slice(0, 4) ? puzzle.moves[ply] : uci + (san.includes('=') ? 'q' : '');
    const mine = applyUci(fen, played);
    const after = mine.fen;
    setFen(after);
    setLastMove({ uci: played, san: mine.san });
    setWrong(null);
    setWrongAt(null);
    setMissed(0);
    setHint(0);
    const next = ply + 1;
    if (next >= puzzle.moves.length || new Chess(after).isCheckmate()) {
      setPly(next);
      finish(puzzle);
      return true;
    }
    setStatus('opponent');
    setRightSoFar(true);
    later(() => {
      const reply = applyUci(after, puzzle.moves[next]);
      setFen(reply.fen);
      setLastMove({ uci: puzzle.moves[next], san: reply.san });
      setPly(next + 1);
      setStatus('solving');
    }, rush ? 450 : 700); // long enough to read "Right!" before the answer (the rush keeps its pace)
    return true;
  };

  // ---- the rush ----
  const rushPuzzle = (r: Rush) => {
    if (!all) return;
    const p = pickRush(all, r.target, new Set(r.used));
    if (!p) return endRush(r);
    // the clock's start as it is now: a pause while hidden may have moved it since `r` was made
    setRush((cur) => ({ ...r, startAt: cur && !cur.over ? cur.startAt : r.startAt, used: [...r.used, p.id] }));
    start(p);
  };
  const askRush = () => {
    if (all && (!rush || rush.over)) setRushAsk(true); // one is running: its chip does nothing
  };
  const startRush = () => {
    if (!all || (rush && !rush.over)) return;
    setRushAsk(false);
    const r: Rush = { startAt: Date.now() + 600, strikes: 0, score: 0, target: rushStart(loadStats().rating), used: [], missed: [], over: false };
    setNow(Date.now());
    rushPuzzle(r);
  };
  const endRush = (r: Rush) => {
    clearTimers();
    setRush({ ...r, over: true });
    setStats(recordRush(r.score, dayKey(Date.now())));
    count('rush_done');
  };
  /** A wrong move or a skip: a strike; the third ends the rush. */
  const rushMiss = (p: Puzzle, played: string) => {
    if (!rush || rush.over) return;
    const missed = [...rush.missed, { fen, played, correct: applyUci(fen, p.moves[ply]).san, id: p.id }];
    const r = { ...rush, strikes: rush.strikes + 1, missed };
    if (r.strikes >= RUSH_STRIKES) return endRush(r);
    setRush(r);
    rushPuzzle(r);
  };
  const leftMs = rush ? Math.max(0, rush.startAt + RUSH_SECONDS * 1000 - now) : 0;
  // the clock: by the time itself (not by counting ticks), paused while the page is hidden
  useEffect(() => {
    if (!rush || rush.over || document.hidden) return; // hidden: no tick and no time-out (the pause moves startAt back)
    if (leftMs <= 0) return endRush(rush);
    const t = window.setTimeout(() => setNow(Date.now()), 250);
    return () => clearTimeout(t);
  });
  useEffect(() => {
    if (!rush || rush.over) return;
    let hiddenAt = 0;
    const on = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt) setRush((r) => (r && !r.over ? { ...r, startAt: r.startAt + Date.now() - hiddenAt } : r));
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [rush?.over, rush === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const addMissed = () => {
    if (!rush) return;
    for (const m of rush.missed) saveMistake({ fen: m.fen, played: m.played, correct: m.correct, source: 'puzzle', repertoire: 'puzzle', puzzleId: m.id });
    setRush({ ...rush, missed: [], added: rush.missed.length });
  };

  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => status === 'solving' && !rush?.over && !!puzzle && color === solverColor(puzzle),
    onMove,
  );
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  useMoveSound(fen);

  /** The first hint marks the piece to move, a second one also where it goes. */
  const showHint = () => {
    if (!puzzle || status !== 'solving' || hint >= 2) return;
    if (!usedHint) count('puzzle_hint'); // once a puzzle
    setHint(hint + 1);
    setHintLast(true);
    setWrongAt(null);
    setUsedHint(true); // solving it now counts half
  };

  /** Plays the rest of the solution move by move. */
  const showSolution = () => {
    if (!puzzle || (status !== 'solving' && status !== 'opponent')) return;
    count('puzzle_solution');
    if (!failed && !rush) {
      // the position comes back in "My mistakes", as after a wrong move (one was saved then): the one to find a move in,
      // after the answer to a right move when that answer has not come yet
      const at = status === 'opponent' ? applyUci(fen, puzzle.moves[ply + 1]).fen : fen;
      const right = puzzle.moves[status === 'opponent' ? ply + 2 : ply];
      if (right) saveMistake({ fen: at, played: SOLUTION_SHOWN, correct: applyUci(at, right).san, source: 'puzzle', repertoire: 'puzzle', puzzleId: puzzle.id });
    }
    clearTimers();
    clearSelection();
    fail(puzzle);
    setStatus('shown');
    setWrong(null);
    setWrongAt(null);
    setMissed(0);
    setHint(0);
    let f = fen;
    const from = status === 'opponent' ? ply + 1 : ply; // the user's own move is on the board already: its answer comes next
    puzzle.moves.slice(from).forEach((m, i) => {
      later(() => {
        const x = applyUci(f, m);
        f = x.fen;
        setFen(f);
        setLastMove({ uci: m, san: x.san });
        setPly(from + i + 1);
      }, 500 * (i + 1));
    });
  };

  const nextPuzzle = (m: PuzzleMode = mode, t: string = theme) => {
    if (!all) return;
    if (puzzle && (status === 'intro' || status === 'solving') && !failed && ply <= 1) markSeen(puzzle.id); // skipped untried
    const s = loadStats();
    setStats(s);
    start(pickNext(all, m, s.rating, s.seen, myOpenings(), puzzle?.id, t));
  };

  const changeMode = (m: PuzzleMode) => {
    setRush(null);
    setMode(m);
    nextPuzzle(m);
  };
  const chooseTheme = (t: string) => {
    count('puzzle_theme');
    setPicker(false);
    setRush(null);
    setTheme(t);
    setMode('theme');
    nextPuzzle('theme', t);
  };

  // `short`: on a low phone, where the four modes share one row
  const modes: { id: PuzzleMode; label: string; short: string }[] = [
    { id: 'level', label: tr('For my level'), short: tr('My level') },
    { id: 'openings', label: tr('From my openings'), short: tr('Openings') },
  ];

  // solved on a phone: the rating card and "Next puzzle" come in under the board, below the tab bar; bring them up
  const nextRow = useRef<HTMLDivElement>(null);
  const finished = status === 'solved' || status === 'shown';
  useEffect(() => {
    // the day's goal just met: its line, at the card's end, was half behind the tab bar
    if (finished) return revealAboveTabs(() => (goalJustMet ? document.querySelector<HTMLElement>('.daily-done') : null) ?? nextRow.current);
  }, [finished, goalJustMet]);
  // a rush is over: its card (the score, "Add the missed to My mistakes") came in behind the tab bar
  const rushOver = !!rush?.over;
  useEffect(() => {
    if (rushOver) return revealAboveTabs(() => document.querySelector<HTMLElement>('.rush-over'));
  }, [rushOver]);

  const streakDays = dayStreak();
  const rushing = !!rush && !rush.over; // the other modes wait: one tap on them ended a rush with no result
  // the modes: in the header row on a computer; on a phone a row of their own under the buttons (the header row has
  // room for the switch and today's goal only, and the modes would sit out of sight)
  const modeChips = (where: 'head' | 'panel') => (
      <div className={where === 'head' ? 'chips' : 'chips puzzle-modes'} role="group" aria-label={tr('Puzzles')}>
        {modes.map((m) => (
          <button key={m.id} className={m.id === mode && !rush ? 'chip active' : 'chip'} aria-pressed={m.id === mode && !rush} aria-label={m.label} disabled={rushing} onClick={() => changeMode(m.id)}>
            <span className="mode-full">{m.label}</span>
            <span className="mode-short">{m.short}</span>
          </button>
        ))}
        <button className={mode === 'theme' && !rush ? 'chip active' : 'chip'} aria-pressed={mode === 'theme' && !rush} aria-haspopup="dialog" aria-label={mode === 'theme' ? `${tr('Theme')}: ${themeLabel(theme)}` : tr('Theme')} disabled={rushing} onClick={() => setPicker(true)}>
          <span className="mode-full">{mode === 'theme' ? `${tr('Theme')}: ${themeLabel(theme)}` : tr('Theme')} ▾</span>
          <span className="mode-short">{mode === 'theme' ? themeLabel(theme) : tr('Theme')}</span>
        </button>
        <button className={rush ? 'chip active rush-chip' : 'chip rush-chip'} aria-pressed={!!rush} aria-haspopup="dialog" onClick={askRush}>
          ⚡ {tr('Rush')}
        </button>
      </div>
  );
  const header = (
    <header className="learn-header puzzle-header stage-head">
      {head}
      {!first && modeChips('head')}
      {!first && <span className="pill puzzle-rating" title={tr('Your puzzle rating')}>
        {tr('Rating')} <b>{stats.rating}</b>
      </span>}
      <span className={today >= DAILY_GOAL ? 'pill daily-pill done' : 'pill daily-pill'} title={tr(msg`Daily goal: ${DAILY_GOAL} puzzles`)}>
        🎯 {tr('Today')} {Math.min(today, DAILY_GOAL)}/{DAILY_GOAL}
      </span>
      {streakDays > 0 && <span className="pill streak-pill">🔥 {daysLabel(streakDays)}</span>}
    </header>
  );

  const weak = weakestTheme(stats);
  const rushSheet = rushAsk && (
    <Sheet title={`⚡ ${tr('Rush')}`} onClose={() => setRushAsk(false)} className="rush-sheet">
      <p>{tr('Three minutes, three mistakes: solve as many puzzles as you can. They get harder as you go.')}</p>
      <p className="muted">{tr('A skipped puzzle counts as a mistake. Your rating does not change.')}</p>
      {!!stats.rush?.best && <p>{tr(msg`Your best: ${stats.rush.best}`)}</p>}
      <button className="primary sheet-wide rush-start" onClick={startRush}>{tr('Start')}</button>
    </Sheet>
  );
  const themePicker = picker && (
    <Sheet title={tr('Choose a theme')} onClose={() => setPicker(false)} className="theme-sheet">
      {weak && (
        <div className="picker-recommend">
          <p>{tr(msg`Your weakest theme: ${themeLabel(weak.theme)} (${Math.round((100 * weak.solved) / weak.tried) + '%'} of ${weak.tried})`)}</p>
          <button className="recommend-btn" onClick={() => chooseTheme(weak.theme)}>{tr('Practice it')}</button>
        </div>
      )}
      {THEME_GROUPS.map((g) => (
        <div key={g.id} className="sheet-group">
          <span className="picker-label">{tr(g.label)}</span>
          {g.themes.map((t) => {
            const [tried, ok] = stats.themes?.[t] ?? [0, 0];
            return (
              <button key={t} className={mode === 'theme' && theme === t ? 'sheet-row active' : 'sheet-row'} onClick={() => chooseTheme(t)}>
                <span className="sheet-row-name">{themeLabel(t)}</span>
                {tried >= 5 && <span className="sheet-row-meta">{Math.round((100 * ok) / tried)}% · {ok}/{tried}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </Sheet>
  );

  if (loadError) {
    return (
      <>
      {header}
      {themePicker}
      <div className="card drill-empty">
        <div className="empty-mark" aria-hidden>🧩</div>
        <h2>{tr('Could not load the puzzles')}</h2>
        <p className="muted">{tr('The first time needs an internet connection; after that they work offline too.')}</p>
        <button className="primary" onClick={() => location.reload()}>{tr('Try again')}</button>
      </div>
      </>
    );
  }
  if (!all || !puzzle) {
    return (
      <>
        {header}
        {themePicker}
        <div className="card drill-empty">
          <div className="empty-mark" aria-hidden>🧩</div>
          <p className="muted">{all ? tr('No puzzles in this mode.') : tr('Loading puzzles…')}</p>
        </div>
      </>
    );
  }

  const me = solverColor(puzzle);
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) for (const sq of [lastMove.uci.slice(0, 2), lastMove.uci.slice(2, 4)]) squareStyles[sq] = { backgroundColor: LAST_MOVE };
  if (hint && status === 'solving') squareStyles[puzzle.moves[ply].slice(0, 2)] = { backgroundColor: HINT_SQUARE };
  if (hint >= 2 && status === 'solving') squareStyles[puzzle.moves[ply].slice(2, 4)] = { backgroundColor: HINT_SQUARE };
  // the piece jumped back: where it was tried stays marked, as in Play and Learn (nothing on the board said so)
  if (wrongAt && status === 'solving' && !selected) squareStyles[wrongAt] = { backgroundColor: WRONG_MOVE };
  Object.assign(squareStyles, clickStyles);
  const arrows: Arrow[] = wrong ? [uciToArrow(wrong, GREEN_ARROW)] : [];
  const done = finished;
  // from the start and between the moves too: a line that comes and goes moved the modes under it
  const solutionCosts = !rush && !done && !failed && !first;
  const hinted = status === 'solving' && hint > 0 && hintLast;
  const missedNow = status === 'solving' && missed > 0 && !hinted;
  const themes = themeNames(puzzle, mode === 'theme' && !rush ? theme : undefined);
  // solved: another like it, by the first of its themes the picker has
  const moreLike = done && !rush && !first ? PICKER.find((t) => puzzle.themes.includes(t) && !(mode === 'theme' && theme === t)) : undefined;
  const side = me === 'w' ? tr('White') : tr('Black');
  // "From my openings": which of them the puzzle comes from (one the user plays first)
  if (mode === 'openings') requireExplanations(); // the opening's name, in Hebrew loaded on demand (i18n.ts)
  const fromRep = mode === 'openings' ? myOpenings().find((r) => puzzle.openings.includes(r.id) && r.userColor === me) : undefined;
  // a mate the user chose to look for: how many moves is part of the task (elsewhere it would give the puzzle away)
  const mateTheme = mode === 'theme' && (theme === 'mate' || theme.startsWith('mateIn') || theme === 'backRankMate');
  const mateIn = mateTheme && !rush ? Number(puzzle.themes.find((t) => /^mateIn\d$/.test(t))?.slice(6) ?? 0) : 0;
  // a theme the user chose: part of the task (as a mate is); elsewhere it would give the puzzle away
  const taskTheme = mode === 'theme' && !mateTheme && !rush ? themeLabel(theme) : null;
  // the status line's words; said by the board's live region too when it is a verdict (a wrong move, solved, the
  // solution shown, the rush over): a screen reader heard only the moves
  const statusText =
    rush?.over
      ? tr('The rush is over')
      : status === 'solved'
      ? failed
        ? tr('Solved — after a wrong move') // a wrong move first (a miss for the rating), help or not
        : usedHint
          ? tr('Solved with a hint — half credit')
          : tr('Solved ✓')
      : status === 'shown'
        ? tr('That is the solution')
        : hinted
          ? hint === 1
            ? tr('Move the marked piece')
            : tr('Move it to the marked square')
        : missedNow
          ? wrong
            ? tr(msg`Not that move — the right one: ${applyUci(fen, wrong).san}`)
            : tr('Not that move — try another one')
          : status === 'opponent' && rightSoFar
          ? tr('Right! The opponent answers…')
          : status === 'solving' && rightSoFar
          ? tr(msg`Right! Now the next move for ${side}`)
          : status === 'solving'
          ? first && me === 'w'
            ? tr('White to move: mate in one')
            : mateIn
            ? tr(msg`Find mate in ${mateIn} for ${side}`)
            : tr(msg`Find the best move for ${side}`)
          : tr('Opponent is moving…');
  // a verdict, for the live region: once, as it happens (with the rating's change after a puzzle)
  // (ltr: in Hebrew the minus stood after its number)
  const ratingText = first
    ? status === 'solved' ? tr('Checkmate! You solved your first puzzle.') : ''
    : delta === null ? '' : tr(msg`Your rating: ${stats.rating} (${ltr(delta >= 0 ? `+${delta}` : delta)})`);
  const verdict = rush?.over
    ? tr(msg`Rush over: ${rush.score} solved`)
    : done || missedNow
      ? [statusText, done && !rush ? ratingText : ''].filter(Boolean).join('. ')
      : undefined;
  const themeRecord = mode === 'theme' && !rush ? stats.themes?.[theme] : undefined;
  const clock = `${Math.floor(leftMs / 60000)}:${String(Math.floor((leftMs % 60000) / 1000)).padStart(2, '0')}`;

  return (
    <>
      {header}
      {themePicker}
      {rushSheet}
      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          <div className="board review-board" translate="no">
            <Chessboard
              options={{
                id: 'puzzle',
                position: fen,
                boardOrientation: me === 'w' ? 'white' : 'black',
                onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
                onSquareClick,
                squareStyles,
                arrows,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) => status === 'solving' && piece.pieceType[0] === me,
              }}
            />
            <BoardA11y id="puzzle" fen={fen} selected={selected} onCancel={clearSelection} lastMove={lastMove?.san}
              hint={verdict ?? (!hint || status !== 'solving' ? undefined : hint === 1
                ? tr(msg`Hint: the piece on ${puzzle.moves[ply].slice(0, 2)}`)
                : tr(msg`Hint: from ${puzzle.moves[ply].slice(0, 2)} to ${puzzle.moves[ply].slice(2, 4)}`))} />
            {/* solved with no wrong move: a check mark on the last move, in the look of the game review's marks */}
            {status === 'solved' && !failed && !rush && lastMove && (
              <div className="board-badge" style={badgeSpot(lastMove.uci.slice(2, 4), me)} aria-hidden>
                <span className="cls-icon cls-best cls-icon-lg">✓</span>
              </div>
            )}
          </div>
        </div>
        <aside ref={panelRef} data-puzzle-id={puzzle.id}>
          {/* the status and what the puzzle says, of a fixed height (it scrolls inside): the buttons under it never move */}
          <div className="panel-info">
          {/* a wrong try shows in the status line too: on a phone the card with the details is not shown (it would sit
              under the tab bar), the status line under the board always is */}
          <div className={rush?.over ? 'status status-opponent' : missedNow ? 'status status-paused' : status === 'solved' && !failed ? 'status status-solved' : done ? 'status status-neutral' : status === 'solving' ? 'status status-user' : 'status status-opponent'}>
            <span className="status-dot" aria-hidden />
            <span className="status-text">
              {statusText}
              {/* on a low phone the theme's chip, just below, says it (the task on two lines pushed the rest 14px out) */}
              {taskTheme && status === 'solving' && !missedNow && !hinted && !rightSoFar && <span className="task-theme"> · {taskTheme}</span>}
            </span>
            {rush ? (
              <span key={rush.strikes} className={rush.strikes && !rush.over ? 'pill rush-clock strike' : 'pill rush-clock'} aria-live="off">
                ⚡ {rush.over ? '' : `${clock} · `}{'✕'.repeat(rush.strikes)}{'○'.repeat(RUSH_STRIKES - rush.strikes)} · {rush.score}
              </span>
            ) : first ? null : (
              <span className="pill">{tr(msg`Puzzle ${puzzle.rating}`)}</span>
            )}
          </div>

          {!wrong && missed > 0 && status === 'solving' && (
            <div className="card feedback tone-error puzzle-feedback">
              {/* the status line above says "Not that move": the card only adds what it means */}
              <p className="muted">{first ? tr(FIRST_NUDGE) : tr('It already counts as a miss, and the position was saved to "My mistakes". A hint or the solution is below.')}</p>
            </div>
          )}
          {wrong && status === 'solving' && (
            <div className="card feedback tone-error puzzle-feedback">
              <p className="muted">
                {tr(msg`The green arrow shows the right move: ${applyUci(fen, wrong).san}. Play it to go on. The position was saved to "My mistakes".`)}
              </p>
            </div>
          )}

          {rush?.over && (
            <div className={rush.score > 0 ? 'card notice tone-ok rush-over' : 'card notice rush-over'}>
              <strong>{tr(msg`Rush over: ${rush.score} solved`)}</strong>
              <p>{tr(msg`Your best: ${stats.rush?.best ?? rush.score} · today: ${stats.rush?.today ?? rush.score}`)}</p>
              {/* "Again" is in the button row below the box, beside "Back to puzzles": the card stays short on a phone */}
              {rush.missed.length > 0 && (
                <div className="buttons">
                  <button onClick={addMissed}>{tr(msg`Add the ${rush.missed.length} missed to My mistakes`)}</button>
                </div>
              )}
              {!!rush.added && (
                <p className="branch-added">✓ {tr('Added to My mistakes')} · <button className="link" onClick={onMistakes}>{tr('Practice ›')}</button></p>
              )}
            </div>
          )}
          {done && !rush && (
            <div className={status === 'solved' && !failed ? 'card notice tone-ok' : 'card notice'}>
              {ratingText && <strong>{ratingText}</strong>}
              {themes.length > 0 && <p className="solved-themes">{tr(msg`Theme: ${themes.join(' · ')}`)}</p>}
              {themeRecord && <p className="muted">{tr(msg`In this theme: ${themeRecord[1]} of ${themeRecord[0]}`)}</p>}
              {moreLike && (
                <p className="more-like">
                  <button className="link" onClick={() => chooseTheme(moreLike)}>{tr(msg`More like this: ${themeLabel(moreLike)}`)} ›</button>
                </p>
              )}
              {goalJustMet && (
                <p className="daily-done">
                  {tr(msg`🎯 Daily goal reached! 🔥 ${daysLabel(streakDays)} in a row.`)}
                </p>
              )}
            </div>
          )}

          </div>

          <div className="panel-buttons">
          <div className="buttons" ref={nextRow}>
            {rush ? (
              rush.over ? (
                <>
                  <button className="primary" onClick={startRush}>⚡ {tr('Again')}</button>
                  <button className="quiet" onClick={() => changeMode(mode)}>{tr('Back to puzzles')}</button>
                </>
              ) : (
                <>
                  <button className="quiet" onClick={() => puzzle && rushMiss(puzzle, '—')} disabled={status !== 'solving'}>{tr('Skip')}</button>
                  <button className="quiet" onClick={() => endRush(rush)}>{tr('End the rush')}</button>
                </>
              )
            ) : done ? (
              <>
                <button className="primary" onClick={() => nextPuzzle()}>{tr('Next puzzle ›')}</button>
                {/* a newcomer's first puzzle: the way on to the lessons, where the welcome's question waits */}
                {first && <button className="find-level" onClick={() => goTo('learn')}>{tr('Find my level')}</button>}
                {goalJustMet && !first && <button className="try-rush" onClick={askRush}>⚡ {tr('Try a rush')}</button>}
              </>
            ) : (
              <>
                <button onClick={showHint} disabled={status !== 'solving' || hint >= 2 || !!wrong}>
                  💡 {hint ? tr('Another hint') : tr('Hint')}
                </button>
                <button onClick={showSolution} disabled={status === 'intro'}>
                  {tr('Show solution')}
                </button>
                <button className="quiet" onClick={() => nextPuzzle()}>{tr('Skip')}</button>
              </>
            )}
          </div>
          </div>

          {/* the solution costs rating like a wrong move: said before it is asked for, not after */}
          {/* with the opening the puzzle comes from, on one line (two did not fit a low phone: the panel scrolled) */}
          {/* after a wrong move, on a phone (its card with the details is not shown there): what it cost, in the same line */}
          {failed && !done && !rush && delta !== null && (
            <p className="muted small-print miss-note">{first ? tr(wrong ? 'The green arrow shows the right move.' : FIRST_NUDGE) : tr(msg`Counted as a miss (${ltr(delta)}) · saved to My mistakes`)}</p>
          )}
          {(fromRep || solutionCosts) && (
            <p className="muted small-print solution-note">
              {fromRep && <span className="puzzle-from">{tr(msg`From your opening: ${repName(fromRep)}`)}</span>}{' '}
              {solutionCosts && <span>{fromRep ? `· ${tr('The solution counts as a miss')}` : tr('Hint: half credit · Solution: counts as a miss')}</span>}
            </p>
          )}
          {!first && !rushing && modeChips('panel')}
          {!first && <div className="muted puzzle-stats">
            {/* on a phone the rating and the days in a row are here: the header row keeps the switch and today's goal in view */}
            <span className="phone-only">
              {tr('Rating')} {stats.rating} · {streakDays > 0 && `🔥 ${daysLabel(streakDays)} · `}
            </span>
            {stats.played > 0 && (
              <>
                {tr(msg`Solved ${stats.solved} of ${stats.played}`)}
                {stats.best > 1 && <span className="best-streak">{` · ${tr(msg`Best streak: ${stats.best}`)}`}</span>}
                {' · '}
              </>
            )}
            <a href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">
              {tr('Puzzles: Lichess')}
            </a>
          </div>}
        </aside>
      </main>
    </>
  );
}

