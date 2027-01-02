import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { glide } from './motion';
import { BoardA11y } from './BoardA11y';
import { gamePage, isLocalGame, openingName, type GameSummary } from './chesscom';
import { DRILL_DROP, Engine, whiteWinPercent } from './engine';
import EvalBar from './EvalBar';
import { REPERTOIRES } from './repertoire';
import { shortName } from './openingGroups';
import { withCustom } from './customLines';
import { loadMistakes, savedMistake, saveMistake, type DrillFirst } from './mistakes';
import {
  MISTAKE_CLASSES, SERIOUS, analyzePositions, bookInfo, buildReview, classify, cpLossOf, dropOf, isGreat, isMiss, loadReview, momentsOf, parseGame, saveReview,
  type Eval, type MoveClass, type ReviewedMove,
} from './gameAnalysis';
import { BOARD_THEME, GREEN_ARROW, badgeSpot, ltr, pvToSan, uciToArrow, uciToSan } from './chessUtils';
import { useFitBoard } from './useFitBoard';
import { useEngineFailed } from './useEngineFailed';
import { useSidePanel } from './useSidePanel';
import { useMoveSound } from './sound';
import { useScrollToMove } from './useScrollToMove';
import { useSwipeStep } from './useSwipeStep';
import { useClickToMove } from './useClickToMove';
import { readSession, useStored, writeSession } from './storage';
import { engineMove, moveOf, useLiveAnalysis, type Explore } from './useExplore';
import { dialogOpen } from './useDialog';
import { formatDate, msg, requireExplanations, tr, trKey, useLang } from './i18n';
import { count } from './stats';
import StepIcon from './StepIcon';

/** A label and its short form for a phone, where the coach card's buttons must stay on one row (the CSS picks one). */
const fullShort = (full: string, short: string) => (
  <>
    <span className="name-full">{full}</span>
    <span className="name-short" aria-hidden="true">{short}</span>
  </>
);

const CLASS_LABEL: Record<MoveClass, string> = {
  book: trKey('Book'),
  great: trKey('Great'),
  best: trKey('Best'),
  excellent: trKey('Excellent'),
  good: trKey('Good'),
  inaccuracy: trKey('Inaccuracy'),
  mistake: trKey('Mistake'),
  miss: trKey('Miss'),
  blunder: trKey('Blunder'),
};
/** "15...Rc8 is a blunder" */
const CLASS_SENTENCE: Record<MoveClass, string> = {
  book: trKey('is a book move (your repertoire)'),
  great: trKey('is a great move — the only good one'),
  best: trKey('is the best move'),
  excellent: trKey('is an excellent move'),
  good: trKey('is a good move'),
  inaccuracy: trKey('is an inaccuracy'),
  mistake: trKey('is a mistake'),
  miss: trKey('is a miss — the opponent’s mistake was not punished'),
  blunder: trKey('is a blunder'),
};
const SUMMARY_ORDER: MoveClass[] = ['great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const SQUARE: Record<MoveClass, string> = {
  book: 'rgba(106, 167, 232, 0.45)',
  great: 'rgba(63, 182, 178, 0.55)',
  best: 'rgba(95, 179, 107, 0.5)',
  excellent: 'rgba(124, 191, 107, 0.5)',
  good: 'rgba(150, 190, 110, 0.45)',
  inaccuracy: 'rgba(224, 180, 76, 0.6)',
  mistake: 'rgba(230, 138, 76, 0.65)',
  miss: 'rgba(224, 112, 154, 0.65)',
  blunder: 'rgba(224, 108, 95, 0.7)',
};
const classLabel = (c: MoveClass) => tr(CLASS_LABEL[c]);
const moveName = (ply: number, san: string) => (ply % 2 === 0 ? `${ply / 2 + 1}.${san}` : `${(ply + 1) / 2}...${san}`);
const pct = (n: number | null) => (n === null ? '—' : ltr(`${Math.round(n)}%`));

/** The evaluation of a position for White, the way chess sites show it: "+0.4", "−3.2", "M3", "1-0". */
function scoreText(e: Pick<Eval, 'cp' | 'mate'> | undefined, fen: string): string {
  if (!e) return '…';
  const toMoveWhite = fen.split(' ')[1] === 'w';
  if (e.mate !== null) {
    if (e.mate === 0) return toMoveWhite ? '0-1' : '1-0'; // the side to move is mated
    const forWhite = toMoveWhite ? e.mate > 0 : e.mate < 0;
    return `${forWhite ? '' : '−'}M${Math.abs(e.mate)}`;
  }
  const cp = (e.cp ?? 0) * (toMoveWhite ? 1 : -1);
  const v = Math.abs(cp / 100).toFixed(1);
  if (v === '0.0') return '0.0'; // a few centipawns either way: even, not "−0.0"
  return cp > 0 ? `+${v}` : `−${v}`;
}

/** The round mark of a move class (★ best, ✓ good, a book, ?! ? ??): a colored circle, the same everywhere. */
function ClassIcon({ cls, size = 'md' }: { cls: MoveClass; size?: 'sm' | 'md' | 'lg' }) {
  const glyph =
    cls === 'book' ? (
      <svg viewBox="0 0 16 16" aria-hidden>
        <path d="M2 3.2C3.6 2.6 5.6 2.6 7.4 3.6v9.6C5.6 12.3 3.6 12.3 2 12.9zM14 3.2c-1.6-.6-3.6-.6-5.4.4v9.6c1.8-.9 3.8-.9 5.4-.3z" fill="currentColor" />
      </svg>
    ) : (
      // in a <bdi dir=ltr>: in Hebrew the page's direction reversed the two neutral characters, ?! read !?
      <bdi dir="ltr">{({ great: '!', best: '★', excellent: '☆', good: '✓', inaccuracy: '?!', mistake: '?', miss: '✗', blunder: '??' } as const)[cls]}</bdi>
    );
  return <span className={`cls-icon cls-${cls} cls-icon-${size}`} role="img" title={classLabel(cls)} aria-label={classLabel(cls)}>{glyph}</span>;
}

/** A phone upright: one column, and the review scrolls as one page, its board too (App.css). */
const onPhone = () => matchMedia('(max-width: 600px)').matches;

/** The squares whose piece has a move. */
function movableFrom(fen: string): Set<string> {
  try {
    return new Set(new Chess(fen).moves({ verbose: true }).map((m) => m.from));
  } catch {
    return new Set();
  }
}

type Props = {
  game: GameSummary;
  username: string;
  active: boolean; // the tab is showing (a hidden board must not animate, and keys belong to the visible tab)
  onClose: () => void;
  onLearn: (repertoireId: string, moves: string) => void;
  onDrill: (first: DrillFirst) => void; // My mistakes, starting with this game's positions
};

/** One game, move by move: engine evaluation, a label for every move, accuracy, and where it left the lines. */
export default function GameReview({ game, username, active, onClose, onLearn, onDrill }: Props) {
  requireExplanations(); // the openings' names, in Hebrew: loaded on demand (i18n.ts)
  useLang();
  const parsed = useMemo(() => parseGame(game.pgn), [game.pgn]);
  const reps = useMemo(() => REPERTOIRES.map(withCustom), []);
  const book = useMemo(() => (parsed ? bookInfo(parsed.moves.map((m) => m.san), game.color, reps) : null), [parsed, game.color, reps]);
  const [evals, setEvals] = useState<(Eval | undefined)[]>(() => loadReview(game.url) ?? []);
  // not stored yet: the analysis starts at once (see the effect below)
  const engineFailed = useEngineFailed(); // no analysis comes: said, not "Analyzing… 0%" forever
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(() => {
    const n = parsed?.fens.length;
    return n && loadReview(game.url)?.length !== n ? { done: 0, total: 100 } : null; // in percent
  });
  // moves shown on the board (0 = the start); after a reload, the move this game was at
  const [ply, setPly] = useState(() => {
    const kept = readSession<{ url: string; ply: number } | null>('review-ply', null);
    return kept?.url === game.url ? Math.max(0, Math.min(kept.ply, parsed?.moves.length ?? 0)) : 0;
  });
  useEffect(() => writeSession('review-ply', { url: game.url, ply }), [game.url, ply]);
  useEffect(() => count('game_reviewed'), [game.url]);
  // plies sent to "My mistakes": also on an earlier visit (the positions of this game already there)
  const [saved, setSaved] = useState<Set<number>>(() => {
    const kept = loadMistakes();
    return new Set(parsed ? parsed.moves.flatMap((mv, i) => (savedMistake({ fen: parsed.fens[i], played: mv.san, source: 'engine', repertoire: 'chesscom' }, kept) ? [i] : [])) : []);
  });
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  // a sideways swipe on the coach card steps through the game, or the line being explored (not while retrying)
  const coachCard = useRef<HTMLDivElement>(null);

  // analyze the game once (a stored review opens at once)
  useEffect(() => {
    if (!parsed) return;
    if (loadReview(game.url)?.length === parsed.fens.length) return; // stored: already in state
    const engine = new Engine();
    let cancelled = false;
    void analyzePositions(engine, parsed, {
      great: true,
      cancelled: () => cancelled,
      onUpdate: (e, done, total) => {
        if (cancelled) return;
        setEvals(e);
        setProgress({ done, total });
      },
    }).then((e) => {
      if (cancelled || !e) return;
      saveReview(game.url, e as Eval[]);
      setEvals(e);
      setProgress(null);
      engine.terminate();
    });
    return () => {
      cancelled = true;
      engine.terminate();
    };
  }, [game.url, parsed]);

  const review = useMemo(() => (parsed ? buildReview(parsed, evals, book?.plies ?? 0) : null), [parsed, evals, book]);
  const byPly = useMemo(() => new Map((review?.moves ?? []).map((m) => [m.ply, m])), [review]);
  const total = parsed?.moves.length ?? 0;
  // a phone: a review opens at its top, and the page's place in it is not left to the screen that comes after it
  useLayoutEffect(() => {
    if (!active || !onPhone()) return;
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, 0);
  }, [active]);
  /** Called by everything that puts another position on the board: on a phone the page goes back up to it.
   * A frame later, with the new position drawn: Safari drops a smooth scroll when the page gets shorter under it. */
  const showBoard = () => {
    if (window.scrollY > 0 && onPhone()) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: glide() }));
  };
  /** Where the board is playing to, move by move (the next moment), or null; any other step stops it. */
  const [playTo, setPlayTo] = useState<{ ply: number; ms: number } | null>(null);
  const go = (p: number) => {
    showBoard();
    setPlayTo(null);
    setPly(Math.max(0, Math.min(total, p)));
  };
  const myMistakes = (review?.moves ?? []).filter((m) => m.color === game.color && MISTAKE_CLASSES.includes(m.cls));

  // ---- exploring: other moves from any position of the game, with the engine's verdict and (by default) answer ----
  const [explore, setExplore] = useState<Explore | null>(null);
  const exploreAt = (x: Explore) => {
    showBoard();
    setExplore(x);
  };
  const [bothSides, setBothSides] = useStored('review-both-sides', false);
  const playing = playTo && !explore && ply < playTo.ply ? playTo : null; // a move on the board stops it too
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setPly((p) => p + 1), playing.ms);
    return () => clearTimeout(t);
  }, [playing, ply]);
  const shownKey = explore ? `${explore.from}:${explore.at}:${explore.retry ? 'r' : ''}` : ply;
  // the sentence on a mistake comes with its own code, once the review is on the screen
  const [reasons, setReasons] = useState<typeof import('./reviewReason') | null>(null);
  useEffect(() => {
    import('./reviewReason').then(setReasons, () => {}); // offline before it was ever loaded: the engine's line is shown
  }, []);
  const movesRef = useScrollToMove<HTMLOListElement>(shownKey);
  const analysisDone = !!parsed && !progress; // the board moves only then: one engine at a time
  const shownFen = !parsed ? '' : explore ? (explore.moves[explore.at - 1]?.fen ?? explore.fen) : parsed.fens[ply];
  useMoveSound(shownFen, active);
  const touchedAt = useRef<number | null>(null); // where the page was when the finger now on the board came down
  const movable = useMemo(() => movableFrom(shownFen), [shownFen]);
  /** The FEN after `k` moves of the variation (0 = the game's position it starts from). */
  const xFen = (k: number) => (k === 0 ? explore!.fen : explore!.moves[k - 1].fen);
  const prevFen = explore && explore.at > 0 ? xFen(explore.at - 1) : null;
  const live = useLiveAnalysis(analysisDone ? (prevFen ? [prevFen, shownFen] : [shownFen]) : []);
  /** The evaluation after `k` moves of the variation: the live one, or the review's own for the game's position. */
  const xEval = (k: number): Eval | undefined => live[xFen(k)] ?? (k === 0 ? evals[explore!.from] : undefined);
  /** The verdict on the k-th move of the variation (1-based), like a move of the game; undefined while searching. */
  const xVerdict = (k: number): ReviewedMove | undefined => {
    const before = xEval(k - 1);
    const after = xEval(k);
    if (!explore || !before || !after) return undefined;
    const m = explore.moves[k - 1];
    const drop = dropOf(before, after);
    const cpLoss = cpLossOf(before, after);
    const color = xFen(k - 1).split(' ')[1] as 'w' | 'b';
    // great and miss as in the game: the live search has the second-best move, and the move before is known
    const second = live[xFen(k - 1)]?.lines?.[1];
    const prior = k >= 2 ? xEval(k - 2) : explore.from > 0 ? evals[explore.from - 1] : undefined;
    let cls = classify(drop, m.uci, before.bestMove, false, cpLoss, before.cp ?? 0);
    if (MISTAKE_CLASSES.includes(cls) && isMiss(drop, prior ? dropOf(prior, before) : undefined)) cls = 'miss';
    else if (cls === 'best' && m.uci === before.bestMove && isGreat({ ...before, second })) cls = 'great';
    return { ply: explore.from + k - 1, san: m.san, uci: m.uci, color, cls, drop, cpLoss, best: uciToSan(xFen(k - 1), before.bestMove), bestUci: before.bestMove, pv: before.pv };
  };
  const turn = (shownFen.split(' ')[1] ?? 'w') as 'w' | 'b';
  /** Whose pieces can be moved now: the side to move; with the engine answering, only the side the user took. */
  const canMove = (color: 'w' | 'b') => {
    if (!analysisDone || color !== turn) return false;
    if (!explore) return true;
    if (explore.retry) return explore.at === 0;
    return bothSides || color === explore.fen.split(' ')[1];
  };
  /** A move on the board: the game's own next move just steps on; any other one starts (or goes on with) a variation. */
  const play = (from: string, to: string, promotion?: string): boolean => {
    if (!parsed || !canMove(turn)) return false;
    const m = moveOf(shownFen, from, to, promotion);
    if (!m) return false;
    if (!explore || (explore.at === 0 && !explore.retry)) {
      const base = explore ? explore.from : ply;
      const g = parsed.moves[base];
      if (g && g.from + g.to + (g.promotion ?? '') === m.uci) {
        setExplore(null);
        go(base + 1);
      } else exploreAt({ from: base, fen: parsed.fens[base], moves: [m], at: 1 });
      return true;
    }
    exploreAt({ ...explore, moves: [...explore.moves.slice(0, explore.at), m], at: explore.at + 1 });
    return true;
  };
  // the engine answers the user's move with its best one, found by the search of the position after it
  useEffect(() => {
    if (!explore || explore.retry || bothSides || explore.at !== explore.moves.length) return;
    const last = explore.moves[explore.at - 1];
    // only when the other side is to move: after "I play both sides" is turned off, the user's last move may have been
    // one for the other side, and the engine then played the user's own side
    const theirs = last && last.fen.split(' ')[1] !== explore.fen.split(' ')[1];
    const a = last?.by === 'user' && theirs ? live[last.fen] : undefined;
    const reply = a?.bestMove && a.bestMove !== '(none)' ? engineMove(last.fen, a.bestMove) : null;
    if (reply) setExplore({ ...explore, moves: [...explore.moves, reply], at: explore.at + 1 });
  }, [explore, live, bothSides]);
  /** Back to the game, at `p` (the position the variation started from, by default). */
  const toGame = (p = explore?.from ?? ply) => {
    setExplore(null);
    go(p);
  };
  const step = (d: number) => {
    if (!explore) return go(ply + d);
    const at = explore.at + d;
    if (at < 0) return toGame(explore.from - 1);
    exploreAt({ ...explore, at: Math.min(explore.moves.length, at) });
  };
  useSwipeStep(coachCard, () => step(-1), () => step(1), !explore?.retry);
  /** To the move at `target`: the moves up to it play quickly, to see how the game got there (about 3 seconds at most). */
  const playOnTo = (target: number) => {
    const from = playing?.ply ?? ply;
    toGame(target <= from ? target : from); // back: no need to watch the game backwards
    if (target > from) setPlayTo({ ply: target, ms: Math.max(120, Math.min(350, 3000 / (target - from))) });
  };
  // the moments of the game: from the move the review was at, so after a retry or a line shown it goes on, past that mistake
  const moments = momentsOf(review?.moves ?? [], book?.plies ?? 0, total);
  const nextMoment = moments.find((p) => p + 1 > (playing?.ply ?? ply));
  /** Pressed while the moves are still playing: there at once. After the last moment, back to the start, where the result is. */
  const toNextMoment = () => (playing ? go(playing.ply) : nextMoment === undefined ? toGame(0) : playOnTo(nextMoment + 1));
  /** Play the engine's line for move `m` (a move of the game, or of the variation) on the board, from the position before it. */
  const showLine = (m: ReviewedMove, fenBeforeMove: string, inVariation: boolean, k = explore?.at ?? 0) => {
    if (!parsed) return;
    const moves = inVariation && explore ? explore.moves.slice(0, k - 1) : [];
    const at = moves.length + 1;
    let fen = fenBeforeMove;
    for (const uci of m.pv) {
      const x = engineMove(fen, uci);
      if (!x) break;
      moves.push(x);
      fen = x.fen;
    }
    if (moves.length < at) return;
    exploreAt(inVariation && explore ? { ...explore, moves, at, retry: false } : { from: m.ply, fen: parsed.fens[m.ply], moves, at });
  };
  /** "Retry": back to the position before a mistake of the user's, to look for a better move (the engine does not answer). */
  const retry = (m: ReviewedMove) => parsed && exploreAt({ from: m.ply, fen: parsed.fens[m.ply], moves: [], at: 0, retry: true });
  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(shownFen, canMove, (from, to) => play(from, to));

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialogOpen() || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return; // defaultPrevented: the arrows between tabs (focusKeeper)
      if (explore) {
        // inside the variation: Home is the game's position it started from, End its last move
        if (e.key === 'ArrowRight') step(1);
        else if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'Home') exploreAt({ ...explore, at: 0 });
        else if (e.key === 'End') exploreAt({ ...explore, at: explore.moves.length });
        else return;
      } else if (e.key === 'ArrowRight') go(ply + 1);
      else if (e.key === 'ArrowLeft') go(ply - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(total);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!parsed || !review) {
    return (
      <div className="game-review">
        <button className="ghost" onClick={onClose}>‹ {tr('Back to games')}</button>
        <div className="notice">{tr('This game can’t be reviewed (a special start position, or no moves).')}</div>
      </div>
    );
  }

  // what is on the board: a position of the game, or of the variation (at 0, the game's position it starts from)
  const inLine = !!explore && explore.at > 0;
  const gamePly = explore ? explore.from : ply;
  const current: ReviewedMove | undefined = inLine ? xVerdict(explore!.at) : byPly.get(gamePly - 1);
  const lastMove = inLine ? explore!.moves[explore!.at - 1] : gamePly > 0 ? parsed.moves[gamePly - 1] : undefined;
  const fen = shownFen;
  const fenBefore = inLine ? prevFen! : parsed.fens[Math.max(0, gamePly - 1)]; // where `current` was played
  // on the engine's answer to the user's move, the coach speaks of the user's move (the answer is named below it)
  const answered = inLine && explore!.at >= 2 && explore!.moves[explore!.at - 1].by === 'engine' && explore!.moves[explore!.at - 2].by === 'user';
  const mine = answered ? xVerdict(explore!.at - 1) : undefined;
  const coachMove = answered ? mine : current;
  const coachFenBefore = answered ? xFen(explore!.at - 2) : fenBefore;
  const shownEval = inLine ? live[fen] : evals[gamePly];
  const white = inLine ? (shownEval ? whiteWinPercent(shownEval, fen) : NaN) : review.white[gamePly];
  const lines = analysisDone ? live[fen]?.lines : undefined;
  const orientation = game.color === 'w' ? 'white' : 'black';
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    const bg = current ? SQUARE[current.cls] : 'rgba(246, 246, 105, 0.45)';
    squareStyles[lastMove.from] = { background: bg };
    squareStyles[lastMove.to] = { background: bg };
  }
  Object.assign(squareStyles, clickStyles);
  // no arrow while retrying: it would give the answer away
  // in the user's own line, on their turn: the engine's move for the position on the board, at every step,
  // so they learn how to go on from there (it replaces the arrow of a better move for the move before)
  const nextBest = explore && !explore.retry && canMove(turn) ? live[fen]?.bestMove : undefined;
  const next = nextBest && nextBest !== '(none)' ? { uci: nextBest, san: uciToSan(fen, nextBest) } : null;
  const arrows = next
    ? [uciToArrow(next.uci, GREEN_ARROW)]
    : !explore?.retry && current && !['great', 'best', 'book'].includes(current.cls) && current.bestUci
      ? [uciToArrow(current.bestUci, GREEN_ARROW)]
      : [];
  // the class mark sits on the top corner of the square the piece moved to
  const badgeMove = answered ? explore!.moves[explore!.at - 2] : lastMove;
  const badgeCls = answered ? mine?.cls : current?.cls;
  const badgeAt = badgeMove && badgeCls ? badgeSpot(badgeMove.to, game.color) : null;
  const me = game.color;
  const onLichess = game.url.startsWith('https://lichess.org/');
  const local = isLocalGame(game.url); // a game against the computer in Play: no site to link, no ratings
  const names = { w: me === 'w' ? username : game.opponent, b: me === 'b' ? username : game.opponent };
  const ratings = { w: me === 'w' ? game.myRating : game.opponentRating, b: me === 'b' ? game.myRating : game.opponentRating };
  const resultText = game.reason === 'unfinished' ? tr('Not finished') : game.result === 'win' ? tr('Win') : game.result === 'loss' ? tr('Loss') : tr('Draw');
  // one green button on the screen: the card's own (to start, to retry this mistake, back to the game) or the next moment
  const lead = !!explore || ply === 0 || (!!coachMove && coachMove.color === me && MISTAKE_CLASSES.includes(coachMove.cls));
  const momentReady = nextMoment !== undefined || !progress;
  // why the move was a mistake, where the engine's lines show it: the user's own moves, in the game itself
  const reason =
    reasons && coachMove && !inLine && coachMove.color === me && SERIOUS.includes(coachMove.cls)
      ? reasons.reasonFor(coachFenBefore, coachMove.uci, evals[coachMove.ply]!, evals[coachMove.ply + 1]!, parsed.moves[coachMove.ply - 1])
      : null;
  const keyMoments = review.moves.filter((m) => MISTAKE_CLASSES.includes(m.cls));
  const save = (ms: ReviewedMove[]) => {
    const next = new Set(saved);
    // only the new ones: saving one again starts its practice over (one added by its own button, practiced since)
    for (const m of ms.filter((x) => !saved.has(x.ply))) {
      saveMistake({ fen: parsed.fens[m.ply], played: m.san, correct: m.best, source: 'engine', repertoire: 'chesscom', drop: m.drop, gameUrl: game.url });
      next.add(m.ply);
    }
    setSaved(next);
  };
  /** My mistakes, this game's first; from a move's own link, that move's position before them. */
  const practice = (ply?: number) =>
    onDrill({ game: game.url, fens: [...saved].map((p) => parsed.fens[p]), ...(ply !== undefined && { fen: parsed.fens[ply] }) });
  const realMistakes = myMistakes.filter((m) => m.drop >= DRILL_DROP); // like "My review"; a smaller one can be added by its own button
  // without "(White)" / "(Black)": the sentence sits inside brackets already
  const repLabel = book ? shortName(REPERTOIRES.find((r) => r.id === book.repId)!) : '';
  const leftName = book?.left ? moveName(book.left.ply, parsed.moves[book.left.ply].san) : '';

  /** The coach while retrying a mistake: find a better move; then right (go on from there) or not (try again, or see it). */
  const retryCard = (x: Explore) => {
    const mistake = byPly.get(x.from)!;
    const tried = x.at > 0 ? xVerdict(1) : undefined;
    const right = !!tried && ['great', 'best', 'excellent'].includes(tried.cls);
    const best = () => showLine(mistake, parsed.fens[mistake.ply], false);
    if (x.at === 0)
      return (
        <div className="coach-start">
          <p className="coach-line retry-task status-user"><span className="status-dot" aria-hidden />{tr(msg`Find a better move than ${moveName(mistake.ply, mistake.san)}.`)}</p>
          <div className="buttons">
            <button className="small" onClick={best}>{tr('Show the best move')}</button>
          </div>
        </div>
      );
    if (!tried) return <p className="muted">{tr('The engine is thinking…')}</p>;
    return (
      <>
        <div className="coach-head">
          <ClassIcon cls={tried.cls} size="lg" />
          <p className="coach-line">
            {right && <strong className="retry-right">{tr('Correct!')} </strong>}
            <b dir="ltr">{moveName(tried.ply, tried.san)}</b> {tr(CLASS_SENTENCE[tried.cls])}
          </p>
          <span className="coach-score" dir="ltr" title={tr('Evaluation (White)')}>{scoreText(shownEval, fen)}</span>
        </div>
        <div className="buttons coach-actions">
          {right ? (
            <button className="small primary" onClick={() => exploreAt({ ...x, retry: false })}>{tr('Continue from here')}</button>
          ) : (
            <>
              <button className="small primary" onClick={() => exploreAt({ ...x, moves: [], at: 0 })}>{tr('Try again')}</button>
              <button className="small" onClick={best}>{tr('Show the best move')}</button>
            </>
          )}
        </div>
      </>
    );
  };

  /** The variation in the move list, on a row of its own after the game's move it branches from. */
  const variationRow = () =>
    explore && (
      <li className="variation" aria-label={tr('Your line')}>
        {explore.moves.map((m, k) => {
          const p = explore.from + k;
          const no = p % 2 === 0 ? `${p / 2 + 1}.` : k === 0 ? `${(p + 1) / 2}...` : '';
          const v = xVerdict(k + 1);
          return (
            <button key={k} className={`move${explore.at === k + 1 ? ' last' : ''}${v ? ` cls-${v.cls}` : ''}`} onClick={() => exploreAt({ ...explore, at: k + 1 })}>
              {no}
              {m.san}
              {v && MISTAKE_CLASSES.includes(v.cls) && <ClassIcon cls={v.cls} size="sm" />}
            </button>
          );
        })}
      </li>
    );

  return (
    <div className={ply === 0 && !explore ? 'game-review screen at-start' : 'game-review screen'}>
      <header className="game-review-head stage-head">
        <button className="ghost" onClick={onClose} aria-label={local ? tr('Back to the game') : tr('Back to games')}>
          ‹ <span className="wide-only">{local ? tr('Back to the game') : tr('Back to games')}</span>
        </button>
        <div className="game-review-title">
          <strong className="wide-only">{tr('Game review')}</strong>
          <span className={`pill result-${game.result}`}>{resultText}</span>
          <span className="muted game-review-info">
            {tr('vs')} <bdi>{game.opponent}</bdi>
            <span className="wide-only"> · {formatDate(game.endTime)}{game.opening && <> · {openingName(game.opening)}</>}</span>
          </span>
          {/* on a phone only the arrow: the opponent's name needs the row (a long one was cut) */}
          {gamePage(game.url) && <a href={gamePage(game.url)} target="_blank" rel="noreferrer" className="small-link" aria-label={onLichess ? 'Lichess' : 'Chess.com'}><span className="site-name">{onLichess ? 'Lichess' : 'Chess.com'} </span>{'↗\uFE0E'}</a>}
        </div>
      </header>

      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          <EvalBar white={Number.isNaN(white) ? null : white} orientation={orientation} />
          <div className="board review-board" translate="no" onTouchStartCapture={() => (touchedAt.current = window.scrollY)} onTouchEnd={() => (touchedAt.current = null)}>
            {/* a phone scrolls the page from the board too, but not from a piece that can move: that one is dragged */}
            {analysisDone && <style>{[...movable].filter(() => canMove(turn)).map((s) => `.review-board [data-square="${s}"] [data-piece]`).join(',') + '{touch-action:none!important}'}</style>}
            <Chessboard
              options={{
                id: 'game-review',
                showAnimations: active,
                position: fen,
                boardOrientation: orientation,
                arrows,
                squareStyles,
                ...BOARD_THEME,
                allowDragging: analysisDone,
                allowDrawingArrows: false,
                canDragPiece: ({ piece, square }) => canMove(piece.pieceType[0] as 'w' | 'b') && (!onPhone() || (!!square && movable.has(square))),
                onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
                // the page scrolled under the finger, which began on the board: not a tap on that square (the library says it is)
                onSquareClick: (s) => (touchedAt.current === null || Math.abs(window.scrollY - touchedAt.current) < 4) && onSquareClick(s),
              }}
            />
            <BoardA11y id="game-review" fen={fen} selected={selected} onCancel={clearSelection} lastMove={lastMove?.san} />
            {badgeAt && badgeCls && (
              <div className="board-badge" style={badgeAt}>
                <ClassIcon cls={badgeCls} size="lg" />
              </div>
            )}
          </div>
        </div>

        <aside ref={panelRef}>
          {/* fixed height: stepping through the game never moves the buttons below; longer text scrolls inside */}
          <div ref={coachCard} className={`card coach${coachMove ? ` cls-${coachMove.cls}` : ''}`} data-best={coachMove?.bestUci}>
            {progress && (
              <div className="review-progress coach-progress" role="progressbar" aria-label={tr('Analyzing the game…')} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
                <div style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
            )}
            <div className="coach-scroll">
            {explore && (
              <div className="explore-head">
                <span className="muted">
                  {explore.retry
                    ? tr('Retry')
                    : explore.from > 0
                    ? tr(msg`Your line from ${moveName(explore.from - 1, parsed.moves[explore.from - 1].san)}`)
                    : tr('Your line from the start')}
                </span>
                {/* while retrying the task leads, not the way out of it */}
                <button className={explore.retry ? 'small quiet' : 'small primary'} onClick={() => toGame()}>{tr('Back to the game')}</button>
              </div>
            )}
            {explore?.retry ? (
              retryCard(explore)
            ) : coachMove ? (
              <>
                <div className="coach-head">
                  <ClassIcon cls={coachMove.cls} size="lg" />
                  <p className="coach-line">
                    <b dir="ltr">{moveName(coachMove.ply, coachMove.san)}</b> {tr(CLASS_SENTENCE[coachMove.cls])}
                  </p>
                  <span className="coach-score" dir="ltr" title={tr('Evaluation (White)')}>{scoreText(shownEval, fen)}</span>
                </div>
                {answered && <p className="muted explore-answer">{tr('The engine answered')} <b dir="ltr">{ltr(lastMove!.san)}</b></p>}
                {!['great', 'best', 'book'].includes(coachMove.cls) && (
                  <div className="coach-body">
                    <p className={lead ? 'coach-best brief' : 'coach-best'}>
                      {tr('The best move was')} <b>{ltr(coachMove.best)}</b>
                      {coachMove.drop >= 2 ? (
                        <span className="muted"> · {tr('lost')} {ltr(`${Math.round(coachMove.drop)}%`)} {tr('of the win chances')}</span>
                      ) : MISTAKE_CLASSES.includes(coachMove.cls) && (
                        <span className="muted"> · {tr(msg`gave away ${(coachMove.cpLoss / 100).toFixed(1)} pawns in a game already decided`)}</span>
                      )}
                    </p>
                    {reason ? <p className="coach-reason">{reason}</p> : coachMove.pv.length > 1 && (
                      <p className="muted">{tr('Line:')} <span dir="ltr">{pvToSan(coachFenBefore, coachMove.pv, 6)}</span></p>
                    )}
                    <div className="buttons coach-actions">
                      {!inLine && coachMove.color === me && MISTAKE_CLASSES.includes(coachMove.cls) && (
                        <button className="small primary" onClick={() => retry(coachMove)} aria-label={tr('Retry')} title={tr('Retry')}>{fullShort(tr('Retry'), tr('Retry', 'short'))}</button>
                      )}
                      {coachMove.pv.length > 0 && <button className="small" onClick={() => showLine(coachMove, coachFenBefore, inLine, answered ? explore!.at - 1 : explore?.at)} aria-label={tr('Show the line')} title={tr('Show the line')}>{fullShort(tr('Show the line'), tr('The line'))}</button>}
                      {!inLine && coachMove.color === me && MISTAKE_CLASSES.includes(coachMove.cls) && !saved.has(coachMove.ply) && (
                        <button className="small" onClick={() => save([coachMove])} aria-label={tr('Practice this position')} title={tr('Practice this position')}>{fullShort(tr('Practice this position'), tr('Practice it'))}</button>
                      )}
                    </div>
                    {!inLine && saved.has(coachMove.ply) && (
                      <p className="branch-added">✓ {tr('Added to practice')} · <button className="link" onClick={() => practice(coachMove.ply)}>{tr('Practice ›')}</button></p>
                    )}
                  </div>
                )}
              </>
            ) : inLine ? (
              <p className="muted">{tr('The engine is thinking…')}</p>
            ) : explore ? (
              <p className="muted">{tr('Move a piece to try another move from here.')}</p>
            ) : ply > 0 ? (
              <p className="muted">{tr('Still analyzing this move…')}</p>
            ) : (
              <div className="coach-start">
                {!progress && review.sides[me].accuracy !== null ? (
                  // the result first: it was under the engine's lines and the graph, a screen down on a phone
                  <>
                    <p className="coach-line"><strong>{myMistakes.length ? tr(msg`Your accuracy: ${Math.round(review.sides[me].accuracy!)}`) : tr('No mistakes of yours in this game 🎉')}</strong></p>
                    <p className="muted">
                      {myMistakes.length
                        ? tr(msg`Blunders: ${review.sides[me].counts.blunder} · mistakes: ${review.sides[me].counts.mistake + review.sides[me].counts.miss} · inaccuracies: ${review.sides[me].counts.inaccuracy}`)
                        : tr(msg`Your accuracy: ${Math.round(review.sides[me].accuracy!)}`)}
                    </p>
                    <p className="muted start-more">{tr('At any move you can play another one on the board: the engine answers, and “Back to the game” returns.')}</p>
                  </>
                ) : (
                  <>
                    <p className="coach-line">{engineFailed ? tr('The engine did not load') : progress ? tr(msg`Analyzing the game… ${ltr(`${progress.done}%`)}`) : tr('Game review')}</p>
                    <p className="muted">{tr('Every move gets the engine’s verdict, and the green arrow shows the better move.')}</p>
                  </>
                )}
                <div className="buttons">
                  <button className="primary to-start" onClick={() => (progress || nextMoment === undefined ? go(1) : toNextMoment())}>{tr('Start review')}</button>
                  {!progress && myMistakes.length > 0 && <button className="to-first" onClick={() => playOnTo(myMistakes[0].ply + 1)}>{myMistakes.length === 1 ? tr('To my mistake ›') : tr('To my first mistake ›')}</button>}
                </div>
              </div>
            )}
            </div>
            {/* what to play now comes last, after the verdict on the move just played and the engine's answer, and
                outside the part that scrolls: on a desktop the card has a fixed height, and this line must always show */}
            {next && (
              <p className="explore-next" data-uci={next.uci}>
                {tr('Your move. The best one here:')} <b dir="ltr">{ltr(next.san)}</b>
              </p>
            )}
          </div>

          <div className="panel-buttons">
          <div className="stepper">
            <button onClick={() => toGame(0)} disabled={!explore && ply === 0} aria-label={tr('To the start')}><StepIcon to="start" flip /></button>
            <button className="step-prev" onClick={() => step(-1)} disabled={!explore && ply === 0} aria-label={tr('Previous move')} title={tr('Previous move')}>‹</button>
            <button className={lead || momentReady ? 'step-next' : 'step-next primary'} onClick={() => step(1)} disabled={explore ? explore.at === explore.moves.length : ply === total} aria-label={tr('Next move')} title={tr('Next move')}>›</button>
            <button onClick={() => toGame(total)} disabled={!explore && ply === total} aria-label={tr('To the end')}><StepIcon to="end" flip /></button>
          </div>
          {/* with the step buttons, in sight: under them it was behind the tab bar on a low phone, and below a tablet's screen */}
          <button className={lead || !momentReady ? 'next-moment' : 'next-moment primary'} onClick={toNextMoment} disabled={(!momentReady && !playing) || (nextMoment === undefined && ply === 0 && !explore)}>
            {nextMoment !== undefined
              ? <>{fullShort(tr('Next key moment'), tr('Next moment'))} ›</>
              : !progress
                ? tr('To the result')
                : engineFailed
                  ? tr('The engine did not load')
                  : fullShort(tr(msg`Analyzing the game… ${`${progress.done}%`}`), tr(msg`Analyzing ${`${progress.done}%`}`))}
          </button>
          </div>

          {/* not while retrying: the engine's moves would give the answer away */}
          {analysisDone && !explore?.retry && (
            <section className="card engine-lines" aria-label={tr('The engine’s best moves')}>
              <div className="engine-lines-head">
                <strong>{tr('The engine’s best moves')}</strong>
                <label className="toggle">
                  <input type="checkbox" checked={bothSides} onChange={(e) => setBothSides(e.target.checked)} />
                  <span className="toggle-track" aria-hidden />
                  {tr('I play both sides')}
                </label>
              </div>
              {!lines ? (
                <p className="muted engine-thinking">{tr('The engine is thinking…')}</p>
              ) : lines.length === 0 ? (
                <p className="muted">{tr('The game is over in this position.')}</p>
              ) : (
                lines.map((l) => (
                  <button key={l.uci} className="engine-line" data-uci={l.uci} disabled={!canMove(turn)} onClick={() => play(l.uci.slice(0, 2), l.uci.slice(2, 4), l.uci[4])}>
                    <span className="engine-line-score" dir="ltr">{scoreText(l, fen)}</span>
                    <span className="engine-line-moves" dir="ltr">{pvToSan(fen, l.pv, 6)}</span>
                  </button>
                ))
              )}
            </section>
          )}

          <EvalGraph white={review.white} ply={gamePly} marks={keyMoments} onPick={(p) => toGame(p)} />

          <section className="card review-summary">
            <div className="rv-grid">
              <span />
              {(['w', 'b'] as const).map((c) => (
                <span key={c} className={`rv-player${c === me ? ' me' : ''}`}>
                  <span className={`rv-piece rv-piece-${c}`} aria-hidden>{c === 'w' ? '♔' : '♚'}</span>
                  <span className="rv-name" dir={c === me ? undefined : 'auto'} title={names[c]}>{c === me ? tr('You') : names[c]}</span>
                  {!local && <span className="muted">{ratings[c]}</span>}
                </span>
              ))}
              <span className="rv-label">{tr('Accuracy')}</span>
              {(['w', 'b'] as const).map((c) => (
                <span key={c} className={`rv-acc rv-acc-${c}`}>{/* the accuracy of a part of the game changes as the rest comes: shown once it is final */}{review.sides[c].accuracy === null || progress ? '—' : Math.round(review.sides[c].accuracy!)}</span>
              ))}
              {SUMMARY_ORDER.map((cls) => (
                <div key={cls} className="rv-row">
                  <span className="rv-label rv-cls"><ClassIcon cls={cls} size="sm" /> {classLabel(cls)}</span>
                  {(['w', 'b'] as const).map((c) => (
                    <span key={c} className={`rv-count cls-${cls}${review.sides[c].counts[cls] ? '' : ' zero'}`}>{review.sides[c].counts[cls]}</span>
                  ))}
                </div>
              ))}
            </div>
            {game.accuracy !== undefined && (
              <p className="muted">{onLichess
                ? tr(msg`Your accuracy on Lichess: ${pct(game.accuracy)} (a different engine and depth, so the numbers differ).`)
                : tr(msg`Your accuracy on Chess.com: ${pct(game.accuracy)} (a different engine and depth, so the numbers differ).`)}</p>
            )}
          </section>

          <ol className="moves review-moves" translate="no" dir="ltr" ref={movesRef}>
            {explore && explore.from === 0 && variationRow()}
            {Array.from({ length: Math.ceil(total / 2) }, (_, r) => (
              <Fragment key={r}>
                <li>
                  <span className="move-no">{r + 1}.</span>
                  {[2 * r, 2 * r + 1].filter((i) => i < total).map((i) => {
                    const m = byPly.get(i);
                    return (
                      <button key={i} className={`move${!inLine && gamePly === i + 1 ? ' last' : ''}${m ? ` cls-${m.cls}` : ''}`} data-uci={parsed.moves[i].lan} onClick={() => toGame(i + 1)}>
                        {parsed.moves[i].san}
                        {m && MISTAKE_CLASSES.includes(m.cls) && <ClassIcon cls={m.cls} size="sm" />}
                      </button>
                    );
                  })}
                </li>
                {explore && explore.from > 0 && Math.floor((explore.from - 1) / 2) === r && variationRow()}
              </Fragment>
            ))}
          </ol>

          {(book || (realMistakes.length > 0 && !progress)) && (
            <section className="card review-extra">
              {book && (
                <p>
                  {book.left
                    ? book.left.mine
                      ? tr(msg`You left your repertoire (${repLabel}) with ${leftName} — the line plays ${book.left.expected.join(' / ')}.`)
                      : tr(msg`Your opponent left your repertoire with ${leftName}.`)
                    : tr(msg`The game followed your repertoire for ${book.plies} half-moves, to the end of the line.`)}{' '}
                  {book.left && <button className="link" onClick={() => go(book.left!.ply + 1)}>{tr('Show')}</button>}{' '}
                  <button className="link" onClick={() => onLearn(book.repId, book.lineMoves)}>{tr('Open the line in Learn ›')}</button>
                </p>
              )}
              {realMistakes.length > 0 && !progress && (
                realMistakes.every((m) => saved.has(m.ply)) ? (
                  <p className="branch-added">✓ {tr('Your mistakes were added to practice')} · <button className="link" onClick={() => practice()}>{tr('Practice ›')}</button></p>
                ) : (
                  <>
                    <button onClick={() => save(realMistakes)}>
                      {realMistakes.length === 1
                        ? tr('Add my big mistake to practice')
                        : tr(msg`Add my ${realMistakes.length} big mistakes to practice`)}
                    </button>
                    {/* the card at the start counts the smaller ones too: say why the two numbers differ */}
                    {realMistakes.length < myMistakes.length && (
                      <p className="muted small-print">{tr('The smaller ones stay out; each can be added from its own move.')}</p>
                    )}
                  </>
                )
              )}
            </section>
          )}
        </aside>
      </main>
    </div>
  );
}

/** White's win chances over the game; tap to jump to a move. Key moments (both sides) are marked. */
function EvalGraph({ white, ply, marks, onPick }: { white: number[]; ply: number; marks: ReviewedMove[]; onPick: (ply: number) => void }) {
  const n = white.length - 1;
  if (n < 1) return null;
  const x = (i: number) => (i / n) * 100;
  const y = (w: number) => 100 - w;
  const pts = white.map((w, i) => (Number.isNaN(w) ? null : `${x(i)},${y(w)}`)).filter(Boolean).join(' ');
  const lastKnown = white.findLastIndex((w) => !Number.isNaN(w));
  const area = pts ? `0,100 ${pts} ${x(lastKnown)},100` : '';
  return (
    <div className="eval-graph" dir="ltr" title={tr('White’s win chances over the game — tap to jump')}>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onPick(Math.round(((e.clientX - r.left) / r.width) * n));
        }}
      >
        <rect x="0" y="0" width="100" height="100" className="eval-graph-black" />
        {area && <polygon points={area} className="eval-graph-white" />}
        <line x1="0" y1="50" x2="100" y2="50" className="eval-graph-mid" />
        <line x1={x(ply)} y1="0" x2={x(ply)} y2="100" className="eval-graph-now" />
      </svg>
      {marks.map((m) => (
        <span key={m.ply} className={`eval-graph-mark cls-${m.cls}`} style={{ left: `${x(m.ply + 1)}%`, top: `${y(white[m.ply + 1] ?? 50)}%` }} />
      ))}
    </div>
  );
}
