import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import { Chessboard, type Arrow } from 'react-chessboard';
import { BoardA11y } from './BoardA11y';
import { DROP, Engine, whiteWinPercent, winPercent } from './engine';
import { useEngineFailed } from './useEngineFailed';
import { pickerOrder } from './openingGroups';
import { REPERTOIRES, buildBook, lineInfo, moveLabel, noteForNext, posKey, repName } from './repertoire';
import { useHiddenRepertoires, visibleOf } from './hiddenReps';
import { useRepertoire, withCustom } from './customLines';
import { revealAboveTabs } from './revealAboveTabs';
import { practiceMistakes, saveMistake, useMistakeCount } from './mistakes';
import { BLUE_ARROW, BOARD_THEME, GREEN_ARROW, LAST_MOVE, WRONG_MOVE, judge, ltr, pvToSan, sanToUci, uciToArrow, uciToSan } from './chessUtils';
import { useStored, writeSession } from './storage';
import type { GameSummary } from './chesscom';
import { LEARN_UNTIL, clearLearned, learnMove, loadLearned } from './learned';
import EvalBar from './EvalBar';
import { useClickToMove } from './useClickToMove';
import { playSound, setSoundOn, useMoveSound, useSoundOn } from './sound';
import { useScrollToMove } from './useScrollToMove';
import { useFitBoard } from './useFitBoard';
import { useSidePanel } from './useSidePanel';
import { dialogOpen, useDialog } from './useDialog';
import { useSheetSwipe } from './useSheetSwipe';
import { msg, requireExplanations, tr, trKey, useLang } from './i18n';
import { go, useNav } from './nav';
import { loadGame, saveGame } from './savedGame';
import { count } from './stats';
import { pickReply } from './humanMovesCore';
import { humanMoves, loadHumanMoves, userBand, type BandChoice } from './humanMoves';
import { addCustomLine } from './customLines';
import StepIcon from './StepIcon';
import { Sheet } from './LearnSheets';

/** Below this win% loss a non-best move is not worth a remark. */
const MIN_REMARK_DROP = 2;
const LEARN_STOP_DROP = 5; // in the learning zone, below this the correction does not stop the game

const bookEndNotice = () => () =>
  tr(msg`End of the book line. Up to move ${LEARN_UNTIL} the computer plays the best moves and each of your moves is checked — if there is a better one, you get a correction and can try again. The moves are saved for next time.`);

type Mode = 'train' | 'play'; // opening training, or a regular game against the engine
type Phase = 'book' | 'free';
type Status = 'user' | 'opponent' | 'checking' | 'paused' | 'over';
type Color = 'w' | 'b';
type ColorChoice = Color | 'random';

const colorChoices = (): { label: string; value: ColorChoice }[] => [
  { label: tr('White'), value: 'w' },
  { label: tr('Black'), value: 'b' },
  { label: tr('Random'), value: 'random' },
];

// the messages are kept as what to say, not as text: said at render, they follow a change of language
type Say = () => string;

type Feedback = {
  kind: 'book' | 'engine';
  tone: 'info' | 'warn' | 'error'; // card accent: book line (blue), could be better (amber), mistake (red)
  title: Say;
  text: Say;
  correctUci: string; // arrow
  playedSan: string;
  why?: () => string | undefined; // the line's note on the right move
};

const thresholds = () => [
  { label: tr('Sensitive (from a 10% loss)'), value: 10 },
  { label: tr('Normal (from a 20% loss)'), value: 20 },
  { label: tr('Only big ones (from a 30% loss)'), value: 30 },
];

/** Why the game is a draw: without it, a stalemate in a winning position looks like a mistake of the app. */
const drawText = (g: Chess): (() => string) => {
  const why = g.isStalemate()
    ? trKey('Draw: stalemate — the side to move has no legal move and is not in check.')
    : g.isInsufficientMaterial()
      ? trKey('Draw: not enough pieces are left to give checkmate.')
      : g.isThreefoldRepetition()
        ? trKey('Draw: the same position came up three times.')
        : trKey('Draw: 50 moves by each side without a capture or a pawn move.');
  return () => tr(why);
};

/** A request from another screen to start training a repertoire (nonce makes repeats count). */
// focus: the opponent's first moves to meet (from the user's games in one opening), while they are in the lines
export type TrainRequest = { repertoireId: string; focus?: string[]; nonce: number };

/** The computer's level in words: a number from 0 to 20 says nothing by itself. */
const levelName = (skill: number) =>
  skill <= 3 ? tr('Beginner') : skill <= 8 ? tr('Casual player') : skill <= 14 ? tr('Club player') : tr('Very strong');

/** From this many moves (both sides') a game is under way: ending it, or changing it, asks first. */
const UNDER_WAY = 6;

const practiceCount = () => practiceMistakes().length;

/** `onLearn`: opens Learn on a repertoire's line (the ★ branch just added from a game); `onChoice`: Play's first question
 *  again (the bot, a game, the training). */
export default function Trainer({ trainRequest, active = true, onLearn, onChoice }: { trainRequest?: TrainRequest | null; active?: boolean; onLearn?: (repertoireId: string, moves: string) => void; onChoice?: () => void }) {
  requireExplanations(); // the openings' names and notes, in Hebrew: loaded on demand (i18n.ts)
  const [saved] = useState(loadGame); // the game a reload interrupted, continued once the engines are up
  // the mode is a setting like the others (kept after a game ends and the app reopens); a game a reload interrupted
  // goes on in its own mode
  const [storedMode, storeMode] = useStored<Mode>('mode', 'train');
  const [mode, setModeNow] = useState<Mode>(saved?.mode ?? storedMode);
  const setMode = (m: Mode) => {
    setModeNow(m);
    storeMode(m);
  };
  const modeRef = useRef<Mode>(mode); // read by callbacks that must see a mode switch immediately
  const [colorChoice, setColorChoice] = useStored<ColorChoice>('color', 'w');
  const [playColor, setPlayColor] = useState<Color>(saved?.color ?? 'w'); // resolved color in play mode
  const [storedRepId, setRepId] = useStored('repertoire', REPERTOIRES[0].id);
  const rep = useRepertoire(storedRepId); // includes the branches added from your games
  const repId = rep.id;
  const { hidden: hiddenReps } = useHiddenRepertoires(); // hidden ones leave the picker (the current one stays)
  const book = useMemo(() => buildBook(rep), [rep]);
  const [learnedVersion, setLearnedVersion] = useState(0); // bump to re-read the learned store
  const [resetAsked, setResetAsked] = useState<string | null>(null); // the repertoire whose reset waits for a "yes"
  // the button pressed goes away (Reset → the question → back): the keyboard stays there, on its last button ("Cancel"
  // after Reset, not the reset itself; Reset after Cancel), or on the count when there is none; it fell to the top of
  // the page
  const learnedStat = useRef<HTMLSpanElement>(null);
  const keepFocus = () =>
    requestAnimationFrame(() => {
      const el = learnedStat.current;
      ([...(el?.querySelectorAll('button') ?? [])].pop() ?? el)?.focus();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const learned = useMemo(() => loadLearned(repId), [repId, learnedVersion]);

  const [skill, setSkill] = useStored('skill', 3);
  const [threshold, setThreshold] = useStored('threshold', 20);
  const [showEval, setShowEval] = useStored('show-eval', true);
  const [showNotes, setShowNotes] = useStored('show-notes', true); // line name + why each move is played
  // the opponent in training: what players at the user's level play (humanMoves.ts), and with "like real players" also
  // a common move the repertoire does not cover
  const [likeReal, setLikeReal] = useStored('opponent-wide', false);
  const [bandChoice, setBandChoice] = useStored<BandChoice>('opponent-band', 'auto');
  const likeRealRef = useRef(likeReal);
  likeRealRef.current = likeReal;
  /** How often players at this level play the opponent's last move here (null: not known), for the line's card. */
  const [replyShare, setReplyShare] = useState<number | null>(null);
  /** The opponent left the repertoire with a common move: what to add as a branch, and how common it is. */
  const [outside, setOutside] = useState<{ moves: string[]; san: string; share: number } | null>(null);
  const [branch, setBranch] = useState<'adding' | 'added' | 'failed' | null>(null);
  const [branchLine, setBranchLine] = useState<string | null>(null); // the ★ line added, for "Learn it"
  const counted = useRef(false); // this game is in the anonymous counts: from the learner's first move (opening Play starts a game by itself)
  const leftBook = useRef(false); // the opponent already left the book once in this game ("like real players")
  useEffect(() => void loadHumanMoves(), []);
  const lang = useLang(); // notes and line names follow the language
  const [correctAll, setCorrectAll] = useStored('correct-all', true); // learning zone: correct every worse move
  // learned positions met in this game: posKey -> remembered on the first try?
  const [remembered, setRemembered] = useState<Record<string, boolean>>({});
  // last user move that was playable but not best: lets the user go back and play the better move
  const [undoable, setUndoable] = useState<{ ply: number; bestUci: string; bestSan: string } | null>(null);
  const learnedThisGame = useRef(new Set<string>()); // just taught — answering them right is not "remembering"
  const focus = useRef<string[] | null>(null); // the opponent's first moves "Train" asked for (see TrainRequest)
  const { sheet: settingsOpen } = useNav(); // phones: settings fold away to keep the board on screen
  const setSettingsOpen = (sheet: boolean) => go({ sheet });
  const sheet = useRef<HTMLDivElement>(null);
  useDialog(sheet, settingsOpen, () => setSettingsOpen(false));
  useSheetSwipe(sheet, () => setSettingsOpen(false), settingsOpen);
  const showEvalRef = useRef(showEval);
  showEvalRef.current = showEval;
  const [evalWhite, setEvalWhite] = useState<number | null>(null); // White's win%, null = unknown

  const gameRef = useRef(new Chess());
  const [fen, setFen] = useState(gameRef.current.fen());
  useMoveSound(fen, active);
  const soundOn = useSoundOn();
  const [history, setHistory] = useState<Move[]>([]);
  const [phase, setPhase] = useState<Phase>('book');
  const [status, setStatus] = useState<Status>('user');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [notice, setNoticeSay] = useState<{ say: Say } | null>(null);
  const setNotice = useCallback((say: Say | null) => setNoticeSay(say && { say }), []);
  // the game's end on a phone: its result card comes in under the board, at the tab bar; bring it up
  const noticeCard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active && status === 'over') return revealAboveTabs(() => noticeCard.current);
  }, [active, status]);
  const [hint, setHint] = useState<Arrow | null>(null);
  // looking at an earlier position of the game (the number of moves played up to it); null: the game as it is.
  // Only the board shows it: the game, the engines and the saved game go on as they are.
  const [viewPly, setViewPly] = useState<number | null>(null);
  const mistakeCount = useMistakeCount(practiceCount);
  const [engineReady, setEngineReady] = useState(false);
  // the engines did not start (no connection, a file that did not come): said in the status, not "Loading" forever
  const engineFailed = useEngineFailed();
  // the learner moves only in a game that started: before the engines are up the board is not one yet (a move there
  // would be wiped when the game starts, or never answered)
  const myTurn = engineReady && status === 'user';

  const opponent = useRef<Engine | null>(null);
  const coach = useRef<Engine | null>(null);
  const gameId = useRef(0); // bump to invalidate in-flight async work
  /** The game moved on (new game, take back…): drop the engine work of the position before. */
  const moveOn = () => {
    gameId.current++;
    preAnalysis.current = null;
    setBranch((b) => (b === 'adding' ? null : b)); // its search is dropped with the coach's: the button comes back
    coach.current?.cancel();
    opponent.current?.cancel();
  };
  // Pre-computed coach analysis of the position where it's the user's turn
  const preAnalysis = useRef<{ key: string; promise: ReturnType<Engine['analyze']> } | null>(null);

  const userColor = mode === 'play' ? playColor : rep.userColor;

  // the engines start the first time Play is opened, not with the app: a visit that only learns lines does not
  // download and start them (the service worker still keeps them for offline a while later, see src/main.tsx)
  const stopped = useRef(false); // closed on leaving; React's development mode leaves and comes back at once, and they start again
  useEffect(() => {
    if (!active || (opponent.current && !stopped.current)) return;
    stopped.current = false;
    opponent.current = new Engine();
    coach.current = new Engine();
    // the level, before any search: the effect below may have run already, with no engine to tell (Play kept hidden behind
    // another tab, then opened), and the engine plays at full strength until it is told
    void opponent.current.setOption('Skill Level', skill);
    coach.current.ready.then(() => setEngineReady(true));
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      opponent.current?.terminate();
      coach.current?.terminate();
      stopped.current = true;
    },
    [],
  );

  useEffect(() => {
    opponent.current?.setOption('Skill Level', skill);
  }, [skill]);

  const sync = useCallback(() => {
    const g = gameRef.current;
    setFen(g.fen());
    setHistory(g.history({ verbose: true }));
  }, []);

  const startPreAnalysis = useCallback(() => {
    const g = gameRef.current;
    // play mode has no coach; it still analyzes when the win-chance bar is shown
    if (!coach.current || g.isGameOver() || (modeRef.current === 'play' && !showEvalRef.current)) return;
    const key = g.fen();
    const promise = coach.current.analyze(key);
    preAnalysis.current = { key, promise };
    promise.then((a) => {
      if (gameRef.current.fen() === key) setEvalWhite(whiteWinPercent(a, key));
    });
  }, []);

  const finishIfOver = useCallback(() => {
    const g = gameRef.current;
    if (!g.isGameOver()) return false;
    count('game_finished');
    setStatus('over');
    const lost = g.turn() === userColor;
    setNotice(g.isCheckmate() ? () => (lost ? tr('Checkmate. You lost — try again.') : tr('Checkmate! You won.')) : drawText(g));
    // the win-chance bar shows the result, not the estimate from before the last move
    setEvalWhite(g.isCheckmate() ? (g.turn() === 'w' ? 0 : 100) : 50);
    return true;
  }, [userColor, setNotice]);

  /** Opponent's turn: book reply if we're still in the line, otherwise the engine (full strength until LEARN_UNTIL). */
  const opponentMove = useCallback(
    async (currentPhase: Phase) => {
      const g = gameRef.current;
      if (finishIfOver()) return;
      const id = gameId.current;
      setStatus('opponent');

      let nextPhase = currentPhase;
      let san: string | null = null;
      if (currentPhase === 'book') {
        const replies = book.get(posKey(g.fen()));
        const wanted = focus.current?.[Math.floor(g.history().length / 2)]; // the opening "Train" was asked for
        if (wanted && replies?.includes(wanted)) {
          san = wanted;
          setReplyShare(null);
        } else if (replies?.length) {
          // "like real players": the book is left once a game at most
          const pick = pickReply(humanMoves()?.[posKey(g.fen())]?.[userBand()], replies, likeRealRef.current && !leftBook.current, Math.random());
          san = pick.san;
          setReplyShare(pick.share);
          // a move outside the book that reaches a position of the book by another order: still the book
          const after = new Chess(g.fen());
          after.move(pick.san);
          if (pick.outside && !book.get(posKey(after.fen()))?.length) {
            leftBook.current = true;
            // a common move the repertoire does not cover: from here the coach checks the user, as after the book
            nextPhase = 'free';
            count('book_left_by_opponent');
            const share = pick.share ?? 0;
            setOutside({ moves: [...g.history(), pick.san], san: pick.san, share });
            setBranch(null);
            setNotice(() => tr(msg`A common move (${Math.round(share * 100) + '%'} of games at your level) that your repertoire does not cover. From here the coach checks you with the engine.`));
          }
        } else {
          nextPhase = 'free';
          setReplyShare(null);
          setNotice(bookEndNotice());
        }
      }

      await new Promise((r) => setTimeout(r, 350)); // let the user see their move land
      if (id !== gameId.current) return;

      if (san) {
        g.move(san);
      } else {
        // in training, the opening continues at full strength so lines repeat and can be learned
        const strong = modeRef.current === 'train' && g.moveNumber() <= LEARN_UNTIL;
        const res = await (strong ? coach.current! : opponent.current!).analyze(g.fen(), 'movetime 400');
        if (id !== gameId.current) return;
        // the weakened engine picks among several moves, a bishop or rook promotion among them: no player at that
        // level does that (axb1=B), so it queens (unless the queen stalemates); a knight can be the point of the move
        // (a check, a fork) and stays
        const from = res.bestMove.slice(0, 2);
        const to = res.bestMove.slice(2, 4);
        const promo = res.bestMove[4];
        g.move({ from, to, promotion: !promo || (!strong && (promo === 'b' || promo === 'r')) ? 'q' : promo });
        if (promo && promo !== 'q' && g.isStalemate()) {
          g.undo();
          g.move({ from, to, promotion: promo });
        }
      }
      setPhase(nextPhase);
      sync();
      if (finishIfOver()) return;
      // Still in book but the line ends on our move? Then free play starts now.
      if (nextPhase === 'book' && !book.get(posKey(g.fen()))?.length) {
        setPhase('free');
        setNotice(bookEndNotice());
      }
      setStatus('user');
      startPreAnalysis();
    },
    [book, finishIfOver, setNotice, startPreAnalysis, sync],
  );

  const newGame = useCallback(
    ({
      repertoireId = repId,
      mode: m = mode,
      color: cc = colorChoice,
      focus: f,
    }: { repertoireId?: string; mode?: Mode; color?: ColorChoice; focus?: string[] } = {}) => {
      moveOn();
      counted.current = false;
      // "Train" from My games aims at one opening: its next games too, until another opening or mode is chosen
      focus.current = f ?? (repertoireId === repId && m === mode ? focus.current : null);
      modeRef.current = m;
      gameRef.current = new Chess();
      setPhase(m === 'play' ? 'free' : 'book');
      setFeedback(null);
      setNotice(null);
      setHint(null);
      setEvalWhite(null);
      setRemembered({});
      setUndoable(null);
      setReplyShare(null);
      setOutside(null);
      leftBook.current = false;
      learnedThisGame.current = new Set();
      sync();
      opponent.current?.newGame();
      if (m === 'play') {
        const c: Color = cc === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : cc;
        setPlayColor(c);
        if (c === 'b') opponentMove('free');
        else {
          setStatus('user');
          startPreAnalysis(); // feeds the win-chance bar
        }
        return;
      }
      const r = withCustom(REPERTOIRES.find((x) => x.id === repertoireId)!);
      if (r.userColor === 'b') {
        setStatus('opponent');
        // opponentMove closes over the current book; for a repertoire switch we play the first move directly
        const replies = buildBook(r).get(posKey(new Chess().fen())) ?? ['e4']; // the book's own list (shared): not changed
        const wanted = focus.current?.[0];
        const first = wanted && replies.includes(wanted) ? [wanted] : replies;
        const id = gameId.current;
        setTimeout(() => {
          if (id !== gameId.current) return;
          gameRef.current.move(first[Math.floor(Math.random() * first.length)]);
          sync();
          setStatus('user');
          startPreAnalysis();
        }, 400);
      } else {
        setStatus('user');
        startPreAnalysis();
      }
    },
    [repId, mode, colorChoice, opponentMove, setNotice, startPreAnalysis, sync],
  );

  // An opening hidden in "Learn" leaves the trainer too: move to the first one shown. Declared before the
  // "train this opening" effect, so an explicit request from the review still wins.
  useEffect(() => {
    if (!hiddenReps.includes(storedRepId)) return;
    const next = visibleOf(hiddenReps)[0].id;
    setRepId(next);
    if (engineReady && modeRef.current === 'train') newGame({ repertoireId: next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenReps]);

  /** Continues the game from before the reload; false if there is none, or it was of another opening. */
  const continueGame = () => {
    // (gameId: the user already chose something else while the engine was loading)
    if (!saved || trainRequest || gameId.current !== 0 || (saved.mode === 'train' && saved.repertoire !== repId)) return false;
    const g = saved.board;
    moveOn();
    gameRef.current = g;
    counted.current = g.history().length > (userColor === 'b' ? 1 : 0); // the learner's first move was before the reload
    const myTurn = g.turn() === userColor;
    const p: Phase = saved.phase === 'book' && (!myTurn || book.get(posKey(g.fen()))?.length) ? 'book' : 'free';
    setPhase(p);
    setNotice(() => tr('Your game goes on from where you stopped.'));
    sync();
    opponent.current?.newGame();
    if (myTurn) {
      setStatus('user');
      startPreAnalysis();
    } else opponentMove(p);
    return true;
  };

  // Start a game once the engines are up: the one asked for from My games, or the one kept, or a new one
  const pendingTrain = useRef<TrainRequest | null>(null);
  useEffect(() => {
    if (!engineReady) return;
    if (pendingTrain.current) newGame({ mode: 'train', repertoireId: pendingTrain.current.repertoireId, focus: pendingTrain.current.focus ?? [] });
    else if (!continueGame()) newGame();
    pendingTrain.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineReady]);

  // Keep the game for a reload: after every reply and every accepted move. A move that stopped for a correction is
  // not kept, so after a reload it is played again.
  useEffect(() => {
    if (!engineReady) return;
    if (status === 'over' || !history.length) saveGame(null);
    else if (status === 'user' || status === 'opponent') saveGame({ mode, repertoire: repId, color: playColor, phase, moves: history.map((m) => m.san) });
  }, [engineReady, history, status, mode, repId, playColor, phase]);

  // "Train this opening" from the review screen
  useEffect(() => {
    if (!trainRequest) return;
    setMode('train');
    setRepId(trainRequest.repertoireId);
    // a request without a focus (from Learn) drops the one of an earlier request
    if (engineReady) newGame({ mode: 'train', repertoireId: trainRequest.repertoireId, focus: trainRequest.focus ?? [] });
    else pendingTrain.current = trainRequest; // before the engines are up: wins over a kept game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainRequest]);

  /** Validate the user's move: book check while in the line, engine check after it. */
  const checkUserMove = useCallback(
    async (fenBefore: string, move: Move) => {
      if (mode === 'play') {
        opponentMove('free'); // regular game: no book, no coach
        return;
      }
      const id = gameId.current;
      const key = posKey(fenBefore);
      const bookMoves = phase === 'book' ? book.get(key) : undefined;
      // after the book: a move learned in an earlier game is checked just like a book move
      const learnedMove = bookMoves?.length ? undefined : learned[key];
      const expected = bookMoves?.length ? bookMoves : learnedMove ? [learnedMove] : undefined;

      if (expected?.length) {
        // first try at a learned position counts toward "remembered N of M" (a retry does not)
        const fresh = learnedThisGame.current.has(key);
        const tally =
          learnedMove && !fresh && !(key in remembered) ? { ...remembered, [key]: expected.includes(move.san) } : remembered;
        if (tally !== remembered) setRemembered(tally);
        if (expected.includes(move.san)) {
          const hits = Object.values(tally).filter(Boolean).length;
          const seen = Object.keys(tally).length;
          setNotice(
            !learnedMove ? null
              // just taught, or right on a second try after forgetting it (not "remembered": the count says 0)
              : () => fresh || tally[key] === false
                ? tr(msg`✓ ${move.san} — correct. Next time you get here you will need to remember it.`)
                : tr(msg`You remembered! ✓ ${move.san} is the move you learned here. (${hits} of ${seen} learned positions remembered this game)`),
          );
          opponentMove(learnedMove ? 'free' : 'book');
          return;
        }
        const correct = expected[0];
        const played = gameRef.current.history().slice(0, -1); // the moves before this one, for the line's note
        saveMistake({ fen: fenBefore, played: move.san, correct, source: 'book', repertoire: rep.id });
        count('correction');
        playSound('error', 0.12);
        setFeedback({
          kind: 'book',
          tone: 'info',
          title: () => (learnedMove ? tr('You forgot the move') : tr('You left the line')),
          text: () => learnedMove
            ? tr(msg`In an earlier game you learned that the best move here is ${correct}. You played ${move.san}.`)
            : tr(msg`Your line plays ${expected.join(` ${tr('or')} `)} here. You played ${move.san}.`),
          correctUci: sanToUci(fenBefore, correct),
          playedSan: move.san,
          why: learnedMove ? undefined : () => noteForNext(rep, played, correct),
        });
        setStatus('paused');
        return;
      }

      // Free play: compare coach eval before vs after the move
      setStatus('checking');
      const pre =
        preAnalysis.current?.key === fenBefore
          ? await preAnalysis.current.promise
          : await coach.current!.analyze(fenBefore);
      if (id !== gameId.current) return;

      const bestSan = uciToSan(fenBefore, pre.bestMove);
      const inLearningZone = Number(fenBefore.split(' ')[5]) <= LEARN_UNTIL;
      // still in the opening: remember the move for this position, so next time it is checked like the book
      const learn = (san: string) => {
        if (inLearningZone && learnMove(rep.id, fenBefore, san)) {
          learnedThisGame.current.add(key);
          setLearnedVersion((v) => v + 1);
        }
      };

      if (pre.bestMove === move.from + move.to + (move.promotion ?? '')) {
        learn(bestSan);
        setNotice(() => tr(msg`✓ ${move.san} — the best move.`));
        opponentMove('free');
        return;
      }
      const post = await coach.current!.analyze(gameRef.current.fen());
      if (id !== gameId.current) return;
      setEvalWhite(whiteWinPercent(post, gameRef.current.fen()));

      const before = winPercent(pre);
      const after = 100 - winPercent(post); // post is from the opponent's perspective
      const drop = before - after;
      // an equally good move of your own is easier to remember than the engine's
      learn(drop < MIN_REMARK_DROP ? move.san : bestSan);

      // in the learning zone every clearly worse move gets corrected, not just mistakes above the threshold:
      // a small loss shows the better move (with "go back") without stopping, a real one stops the game
      const stopAt = inLearningZone && correctAll ? LEARN_STOP_DROP : threshold;
      if (drop >= stopAt) {
        saveMistake({ fen: fenBefore, played: move.san, correct: bestSan, source: 'engine', repertoire: rep.id, drop });
        count('correction');
        const line = pvToSan(fenBefore, pre.pv);
        playSound('error', 0.12);
        setFeedback({
          kind: 'engine',
          tone: drop >= DROP.inaccuracy ? 'error' : 'warn',
          title: () => (drop >= DROP.inaccuracy ? `${judge(drop)}: ${ltr(move.san)}` : tr(msg`There is better: ${bestSan}`)),
          text: () =>
            tr(msg`Best move: ${bestSan} (yours lost ${Math.round(drop) + '%'}; your win chance: ${Math.round(before) + '%'} → ${Math.round(after) + '%'}).`) + (line.includes(' ') ? ` ${tr(msg`Continuation: ${line}`)}` : ''),
          correctUci: pre.bestMove,
          playedSan: move.san,
        });
        setStatus('paused');
      } else {
        // not a mistake — still show the best move without stopping, and offer to go back and play it
        setNotice(() =>
          drop >= MIN_REMARK_DROP
            ? tr(msg`The best move was ${bestSan} (yours lost ${Math.round(drop) + '%'}).`)
            : tr(msg`✓ ${move.san} — a good move (best: ${bestSan}).`),
        );
        if (drop >= MIN_REMARK_DROP) {
          setUndoable({ ply: gameRef.current.history().length - 1, bestUci: pre.bestMove, bestSan });
        }
        opponentMove('free');
      }
    },
    [book, correctAll, learned, mode, opponentMove, phase, remembered, rep, setNotice, threshold],
  );

  const onPieceDrop = ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
    if (!myTurn || !targetSquare) return false;
    const g = gameRef.current;
    if (g.turn() !== userColor) return false;
    const fenBefore = g.fen();
    let move: Move;
    try {
      move = g.move({ from: sourceSquare, to: targetSquare, promotion: 'q' });
    } catch {
      return false;
    }
    if (!counted.current) count(mode === 'play' ? 'game_play' : 'game_train');
    counted.current = true;
    setHint(null);
    setUndoable(null);
    sync();
    checkUserMove(fenBefore, move);
    return true;
  };

  const viewing = viewPly !== null && viewPly < history.length;

  /** Ends a game under way (no mate, no draw): not a loss, not counted as finished; its review opens, Back returns to its end. */
  const finishGame = () => {
    setAskEnd(false);
    toGame();
    moveOn();
    setFeedback(null);
    setUndoable(null);
    setOutside(null);
    setHint(null);
    setStatus('over');
    setNotice(() => tr('You ended the game here.'));
    reviewGame();
  };

  /** The game just ended, in the game review of My games (every move graded, mistakes to practice); Back returns here. */
  const reviewGame = () => {
    const g = gameRef.current;
    const lost = g.isCheckmate() && g.turn() === userColor;
    const game: GameSummary = {
      url: `local:${Date.now()}`,
      endTime: Date.now(),
      timeClass: 'rapid',
      rated: false,
      color: userColor,
      result: g.isCheckmate() ? (lost ? 'loss' : 'win') : 'draw',
      reason: g.isCheckmate() ? (lost ? 'checkmated' : 'win') : g.isGameOver() ? 'agreed' : 'unfinished',
      opponent: tr(msg`Computer (level ${skill})`),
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

  // the third button beside Hint and Take back: "New game" at a game's start and end, "Finish" while one is under way (it
  // was thrown away without its review: nothing said a game can end before a mate); a tap on it asks
  const [askEnd, setAskEnd] = useState(false);
  const underWay = status !== 'over' && history.length >= UNDER_WAY;
  // a change in the settings that starts a new game (mode, opening, color): in a game under way it asks first, in the
  // settings themselves, as "New game" does; the select keeps showing the game in progress until then
  const [pendingChange, setPendingChange] = useState<{ what: () => string; run: () => void } | null>(null);
  if (!settingsOpen && pendingChange) setPendingChange(null); // the settings closed: the question goes with them
  const changeGame = (what: () => string, run: () => void) => {
    if (!underWay) {
      setPendingChange(null);
      run();
    } else setPendingChange({ what, run });
  };
  const shownPly = viewing ? viewPly : history.length;
  const shownFen = viewing ? (viewPly === 0 ? history[0].before : history[viewPly - 1].after) : fen;
  const toGame = () => setViewPly(null);
  const showPly = (p: number) => setViewPly(p >= history.length ? null : Math.max(0, p));
  // a take back or a new game leaves fewer moves than the one looked at: back to the game
  useEffect(() => {
    if (viewPly !== null && viewPly >= history.length) setViewPly(null);
  }, [viewPly, history.length]);
  // arrow keys look back and forward (only on this tab, not in a dialog or a field)
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialogOpen() || (e.target as HTMLElement).closest?.('input, select, textarea')) return; // defaultPrevented: the arrows between tabs (focusKeeper)
      const n = history.length;
      // from the latest state: keys pressed faster than a render still count one by one
      const step = (d: number) => setViewPly((v) => { const p = Math.max(0, (v ?? n) + d); return p >= n ? null : p; });
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'Home') setViewPly(n ? 0 : null);
      else if (e.key === 'End') setViewPly(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, history.length]);

  const { onSquareClick, onDrop, clickStyles, selected, clearSelection } = useClickToMove(
    fen,
    (color) => !viewing && myTurn && color === userColor,
    (from, to) => onPieceDrop({ sourceSquare: from, targetSquare: to }),
  );
  const boardRef = useFitBoard<HTMLDivElement>();
  const panelRef = useSidePanel<HTMLElement>();
  const movesRef = useScrollToMove<HTMLOListElement>(shownPly);

  const retry = () => {
    toGame(); // an earlier move looked at meanwhile: the board goes back to where the move is tried again
    gameRef.current.undo();
    setFeedback(null);
    sync();
    setStatus('user');
    startPreAnalysis();
  };

  /** Go back to before the last (not-best) move — even if the opponent already replied — and show the better one. */
  const goBack = () => {
    if (!undoable) return;
    toGame();
    const g = gameRef.current;
    moveOn(); // also drops an opponent reply that may still be on its way
    while (g.history().length > undoable.ply) g.undo();
    sync();
    setHint(uciToArrow(undoable.bestUci, GREEN_ARROW));
    setNotice(() => tr(msg`You went back. Play ${undoable.bestSan} — the green arrow shows it.`));
    setUndoable(null);
    setStatus('user');
    startPreAnalysis();
  };

  const continueAnyway = () => {
    toGame();
    const wasBook = feedback?.kind === 'book';
    setFeedback(null);
    if (wasBook) setNotice(() => tr('You continued off the line — from here the coach checks you with the engine.'));
    const p: Phase = wasBook ? 'free' : phase;
    setPhase(p);
    opponentMove(p);
  };

  /** The opponent's common move, with the engine's answer, as a ★ branch of the repertoire (as in My games). */
  const addBranch = async () => {
    if (!outside || branch === 'adding') return;
    setBranch('adding');
    try {
      const c = new Chess();
      for (const m of outside.moves) c.move(m);
      const a = await coach.current!.analyze(c.fen(), 'depth 16');
      const answer: string[] = [];
      for (const u of a.pv.slice(0, 2)) {
        try {
          answer.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
        } catch {
          break;
        }
      }
      if (!answer.length) throw new Error('no move');
      addCustomLine(rep.id, [...outside.moves, ...answer], moveLabel(outside.moves.length - 1, outside.san), 'play');
      count('branch_added_in_play');
      setBranchLine([...outside.moves, ...answer].join(' '));
      setBranch('added');
    } catch {
      setBranch('failed');
    }
  };

  const takeBack = () => {
    // undo the last full move pair (opponent + user)
    if (status !== 'user' && status !== 'over') return;
    toGame();
    const g = gameRef.current;
    moveOn();
    if (g.turn() === userColor && g.history().length >= 2) { g.undo(); g.undo(); }
    else if (g.turn() !== userColor && g.history().length >= 1) g.undo();
    sync();
    setStatus('user');
    setNotice(null);
    setUndoable(null);
    setHint(null);
    setOutside(null);
    setReplyShare(null);
    // back inside the book?
    if (mode === 'train' && book.get(posKey(g.fen()))?.length) setPhase('book');
    startPreAnalysis();
  };

  const showHint = async () => {
    if (!myTurn) return;
    toGame();
    const g = gameRef.current;
    const key = posKey(g.fen());
    const bookMoves = phase === 'book' ? book.get(key) : undefined;
    const expected = bookMoves?.length ? bookMoves : mode === 'train' && learned[key] ? [learned[key]] : undefined;
    if (expected?.length) {
      setHint(uciToArrow(sanToUci(g.fen(), expected[0]), BLUE_ARROW));
      return;
    }
    const id = gameId.current;
    const fen = g.fen();
    const a = preAnalysis.current?.key === fen ? await preAnalysis.current.promise : await coach.current!.analyze(fen);
    // the user may have moved (or taken back, or started over) while the coach was thinking
    if (gameId.current === id && gameRef.current.fen() === fen) setHint(uciToArrow(a.bestMove, BLUE_ARROW));
  };

  // the arrows belong to the game's position, not to one looked back at
  const arrows: Arrow[] = [];
  if (feedback && !viewing) arrows.push(uciToArrow(feedback.correctUci, GREEN_ARROW));
  if (hint && !viewing) arrows.push(hint);

  // the hint in words, for a screen reader (the arrow is only seen)
  let hintText: string | undefined;
  if (hint && !viewing) {
    try {
      hintText = tr(msg`Hint: ${new Chess(shownFen).move({ from: hint.startSquare, to: hint.endSquare, promotion: 'q' }).san}`);
    } catch {
      /* the arrow is from another position */
    }
  }

  const why = feedback?.why?.();
  const last = history[shownPly - 1];
  // which line you are in, and why the last moves are played (training, inside the book)
  const info = useMemo(
    () => (mode === 'train' && phase === 'book' && showNotes ? lineInfo(rep, history.map((m) => m.san)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, mode, phase, rep, showNotes, lang],
  );
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (last) {
    squareStyles[last.from] = { background: LAST_MOVE };
    squareStyles[last.to] = { background: feedback && !viewing ? WRONG_MOVE : LAST_MOVE };
  }
  Object.assign(squareStyles, clickStyles);

  const statusText: Record<Status, string> = {
    user: tr('Your move', 'turn'),
    opponent: tr('Computer is thinking…'),
    checking: tr('Coach is checking your move…'),
    paused: tr('Stopped to correct'),
    over: tr('Game over'),
  };

  // training, before the first move of yours: what to do, and what happens off the line
  const starting = mode === 'train' && phase === 'book' && engineReady && !feedback && !notice && history.length < (userColor === 'b' ? 2 : 1);
  const lastPly = shownPly - 1;
  const won = status === 'over' && gameRef.current.isCheckmate() && gameRef.current.turn() !== userColor;
  const learnedCount = Object.keys(learned).length;
  const toggle = (checked: boolean, onChange: (v: boolean) => void, label: string) => (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden />
      {label}
    </label>
  );

  return (
    <div className="trainer screen">
      <header className="trainer-header stage-head">
        <button className="settings-toggle" onClick={() => setSettingsOpen(true)} aria-expanded={settingsOpen}>
          <span aria-hidden>♟</span>
          <span className="settings-what">{mode === 'play' ? tr('Regular game') : repName(rep)} · {tr('Level')} {skill}</span>
          <span className="settings-edit">✎ {tr('Change')}</span>
        </button>
        {settingsOpen && <div className="settings-backdrop" onClick={() => setSettingsOpen(false)} />}
        <div
          ref={sheet}
          className={settingsOpen ? 'controls open' : 'controls'}
          {...(settingsOpen && { role: 'dialog', 'aria-modal': true, 'aria-label': tr('Game settings') })}
        >
          <div className="sheet-handle" aria-hidden />
          <div className="segmented mode-switch" role="group" aria-label={tr('Mode')}>
            {(['train', 'play'] as const).map((m) => {
              const label = m === 'play' ? tr('Regular game') : tr('Opening training');
              return (
                <button
                  key={m}
                  data-mode={m}
                  className={m === mode ? 'active' : ''}
                  aria-pressed={m === mode}
                  onClick={() => {
                    if (m === mode) return setPendingChange(null);
                    changeGame(
                      () => (m === 'play' ? tr('Regular game') : tr('Opening training')),
                      () => {
                        setMode(m);
                        newGame({ mode: m });
                      },
                    );
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {mode === 'train' ? (
            <label>
              {tr('Opening')}
              <select
                value={repId}
                onChange={(e) => {
                  const id = e.target.value;
                  const r = REPERTOIRES.find((x) => x.id === id);
                  changeGame(
                    () => (r ? repName(r) : id),
                    () => {
                      setRepId(id);
                      newGame({ repertoireId: id });
                    },
                  );
                }}
              >
                {pickerOrder(REPERTOIRES.filter((r) => r.id === repId || !hiddenReps.includes(r.id))).map((r) => (
                  <option key={r.id} value={r.id}>{repName(r)}</option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              {tr('Color')}
              <select
                value={colorChoice}
                onChange={(e) => {
                  const c = e.target.value as ColorChoice;
                  changeGame(
                    () => colorChoices().find((x) => x.value === c)?.label ?? c,
                    () => {
                      setColorChoice(c);
                      newGame({ color: c });
                    },
                  );
                }}
              >
                {colorChoices().map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </label>
          )}
          {pendingChange && (
            <div className="change-confirm" role="alert">
              <p>{tr(msg`${pendingChange.what()}: this starts a new game, and the game in progress ends.`)}</p>
              <div className="buttons">
                <button className="primary" onClick={() => { const r = pendingChange.run; setPendingChange(null); r(); }}>{tr('Start a new game')}</button>
                <button onClick={() => setPendingChange(null)}>{tr('Keep playing')}</button>
              </div>
            </div>
          )}
          <label>
            <span>
              {tr('Computer level')} <b>{skill} · {levelName(skill)}</b>
              {mode === 'train' && <span className="muted"> · {tr(msg`its own moves from move ${LEARN_UNTIL + 1}`)}</span>}
            </span>
            <input type="range" min={0} max={20} value={skill} aria-valuetext={`${skill}, ${levelName(skill)}`} onChange={(e) => setSkill(Number(e.target.value))} />
          </label>
          {/* the basics stay in view; finer control folds away so the screen stays simple */}
          <details className="more-settings">
            <summary>{tr('More options')}</summary>
            <div className="more-settings-body">
              <div className="toggles">
                {mode === 'train' && toggle(correctAll, setCorrectAll, tr(msg`Correct every move up to move ${LEARN_UNTIL}`))}
                {mode === 'train' && toggle(showNotes, setShowNotes, tr('Show the line name and explanations'))}
                {toggle(showEval, setShowEval, tr('Show win-chance bar'))}
                {mode === 'train' && humanMoves() && toggle(likeReal, setLikeReal, tr('Opponent like real players: now and then a common move your repertoire does not cover'))}
                {toggle(soundOn, setSoundOn, tr('Sounds'))}
              </div>
              {mode === 'train' && humanMoves() && (
                <label>
                  {tr('Opponents of your level')}
                  <select value={bandChoice} onChange={(e) => setBandChoice(e.target.value as BandChoice)}>
                    <option value="auto">{tr('Automatic (from your puzzle rating)')}</option>
                    <option value="low">{tr('Up to 1600')}</option>
                    <option value="high">{tr('1600 and up')}</option>
                  </select>
                </label>
              )}
              {mode === 'train' && (
                <label>
                  {correctAll ? tr(msg`When to stop (from move ${LEARN_UNTIL + 1})`) : tr('When to stop')}
                  <select value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
                    {thresholds().map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </details>
          {onChoice && (
            <button
              className="link other-game"
              onClick={() =>
                changeGame(
                  () => tr('Another kind of game'),
                  () => {
                    setSettingsOpen(false);
                    moveOn();
                    saveGame(null);
                    onChoice();
                  },
                )
              }
            >
              {tr('Another kind of game')} ›
            </button>
          )}
          <button className="primary sheet-done" onClick={() => setSettingsOpen(false)}>{tr('Done')}</button>
        </div>
      </header>

      <main>
        <div className="board-wrap" dir="ltr" ref={boardRef}>
          {showEval && <EvalBar white={evalWhite} orientation={userColor === 'w' ? 'white' : 'black'} />}
          <div className="board" translate="no">
            <Chessboard
              options={{
                id: 'trainer',
                showAnimations: active, // a hidden board has no size to animate with (react-chessboard throws)
                position: shownFen,
                boardOrientation: userColor === 'w' ? 'white' : 'black',
                onPieceDrop: ({ sourceSquare, targetSquare }) => onDrop(sourceSquare, targetSquare),
                onSquareClick: (x) => (viewing ? toGame() : onSquareClick(x)), // a tap while looking back: back to the game
                arrows,
                squareStyles,
                ...BOARD_THEME,
                allowDrawingArrows: false,
                canDragPiece: ({ piece }) => !viewing && myTurn && piece.pieceType[0] === userColor,
              }}
            />
            {/* a correction or a game's end is said too (a screen reader heard only the moves); the notes on the way are
                on the screen, and the moves go on being said */}
            <BoardA11y id="trainer" fen={shownFen} selected={selected} onCancel={clearSelection} lastMove={last?.san}
              hint={feedback && !viewing ? `${feedback.title()} ${feedback.text()}` : status === 'over' && notice && !viewing ? notice.say() : hintText} />
          </div>
        </div>

        {askEnd && active && (
          <Sheet title={tr('Finish the game?')} onClose={() => setAskEnd(false)} className="finish-game">
            <p>{tr('The review grades every move and shows where there was better.')}</p>
            <div className="finish-choices">
              <button className="primary" onClick={finishGame}>{tr('Finish and review')}</button>
              <button onClick={() => { setAskEnd(false); newGame(); }}>{tr('New game')}</button>
              <button className="quiet" onClick={() => setAskEnd(false)}>{tr('Keep playing')}</button>
            </div>
          </Sheet>
        )}
        <aside ref={panelRef}>
          {/* the status and what the coach says, of a fixed height (it scrolls inside): the buttons under it never move */}
          <div className="panel-info">
          <div className={`status status-${engineReady ? status : engineFailed ? 'paused' : 'checking'}`}>
            <span className="status-dot" aria-hidden />
            <span className="status-text">{engineReady ? statusText[status] : engineFailed ? tr('The engine did not load') : tr('Loading engine…')}</span>
            {viewing ? (
              <button className="small viewing" onClick={toGame}>
                {shownPly ? tr(msg`Viewing ${moveLabel(shownPly - 1, history[shownPly - 1].san)}`) : tr('Viewing the start')} · {tr('Back to the game')}
              </button>
            ) : status === 'paused' ? null : ( // stopped to correct: the card says what happened ("You left the line"), not "In the line"
            <span className="pill">
              {mode === 'play'
                ? `${tr('Regular game')} · ${userColor === 'w' ? tr('White') : tr('Black')}`
                : phase === 'book'
                  ? tr('In the line')
                  : tr('Free play')}
            </span>
            )}
          </div>

          {feedback && (
            <div className={`card feedback tone-${feedback.tone}`}>
              <strong>{feedback.title()}</strong>
              <p>{feedback.text()}</p>
              {why && showNotes && <p className="why"><b>{tr('Why:')}</b> {why}</p>}
              <p className="muted hint-text">{tr('The green arrow shows the right move.')}</p>
              <div className="buttons">
                <button className="primary" onClick={retry}>{'↩\uFE0E'} {tr('Try again', 'go back')}</button>
                <button className="ghost" onClick={continueAnyway}>{tr('Continue anyway')}</button>
              </div>
            </div>
          )}

          {starting && (
            <div className="card notice train-start">
              <p>{tr(msg`Play your opening from memory: ${repName(rep)}. If you leave the line, the coach stops you and shows the move. Not sure? Tap Hint.`)}</p>
            </div>
          )}

          {info && !feedback && !starting && (
            <div className="card line-info">
              <div className="line-info-head">
                <span aria-hidden>📖</span>
                <strong>{info.name}</strong>
                {info.others > 0 && <span className="muted">{info.others === 1 ? tr('(1 more line from here)') : tr(msg`(${info.others} more lines from here)`)}</span>}
              </div>
              {info.notes.map((n) => (
                <p key={n.label}>
                  <span className="note-label" dir="ltr">{n.label}</span> {n.text}
                </p>
              ))}
              {replyShare !== null && phase === 'book' && (
                <p className="muted reply-share">{tr(msg`This reply is played in ${Math.round(replyShare * 100) + '%'} of games at your level.`)}</p>
              )}
            </div>
          )}

          {notice && !feedback && (
            <div ref={noticeCard} className={`card notice${undoable ? ' tone-warn' : won ? ' tone-ok' : ''}`}>
              {status === 'over' ? <strong className="game-result">{notice.say()}</strong> : <p>{notice.say()}</p>}
              {status === 'over' && history.length >= 2 && (
                <div className="buttons">
                  <button className="primary" onClick={reviewGame}>{tr('Review this game ›')}</button>
                </div>
              )}
              {outside && (
                <div className="buttons">
                  {branch === 'added' ? (
                    <p className="branch-added">
                      ✓ {tr('Branch added: Learn has it as a ★ line.')}
                      {onLearn && branchLine && (
                        <>
                          {' '}
                          <button className="link" onClick={() => onLearn(rep.id, branchLine)}>{tr('Learn it ›')}</button>
                        </>
                      )}
                    </p>
                  ) : (
                    <button onClick={() => void addBranch()} disabled={branch === 'adding'}>
                      {branch === 'adding' ? tr('Adding…') : tr(msg`Add ${ltr(moveLabel(outside.moves.length - 1, outside.san))} as a branch`)}
                    </button>
                  )}
                  {branch === 'failed' && <p className="muted">{tr('The engine could not answer: try again.')}</p>}
                </div>
              )}
              {undoable && (
                <div className="buttons">
                  <button className="primary" onClick={goBack}>{'↩\uFE0E'} {tr('Go back and play')} {ltr(undoable.bestSan)}</button>
                </div>
              )}
            </div>
          )}

          </div>

          {/* the game's buttons and its moves: on a phone they stay right under the board, the rest scrolls under them */}
          <div className="panel-buttons">
          <div className="actions">
            <button onClick={showHint} disabled={!myTurn}>
              <span className="icon" aria-hidden>💡</span>{tr('Hint')}
            </button>
            {/* nothing to take back: no move of yours yet (as Black, only the computer's first move) */}
            <button onClick={takeBack} disabled={(status !== 'user' && status !== 'over') || history.length < (fen.split(' ')[1] === userColor ? 2 : 1)}>
              <span className="icon" aria-hidden>↶</span>{tr('Take back')}
            </button>
            {underWay ? (
              <button aria-haspopup="dialog" onClick={() => setAskEnd(true)}>
                <span className="icon" aria-hidden>⚑</span>{tr('Finish')}
              </button>
            ) : (
              <button onClick={() => newGame()}>
                <span className="icon" aria-hidden>＋</span>{tr('New game')}
              </button>
            )}
          </div>

          {/* looking back and forward: a row above the list; on a phone ‹ and › at the ends of the one-line list. Back and
              forward on the sides they have in the game review and in Learn (in Hebrew back is on the right); the list
              itself is left to right in every language */}
          {history.length > 0 && (
          <div className="moves-bar">
            <div className="moves-nav">
              <button className="nav-start" onClick={() => showPly(0)} disabled={shownPly === 0} aria-label={tr('To the start')}><StepIcon to="start" flip /></button>
              <button className="nav-prev" onClick={() => showPly(shownPly - 1)} disabled={shownPly === 0} aria-label={tr('Previous')}>‹</button>
              <button className="nav-next" onClick={() => showPly(shownPly + 1)} disabled={!viewing} aria-label={tr('Next')}>›</button>
              <button className="nav-end" onClick={toGame} disabled={!viewing} aria-label={tr('To the end')}><StepIcon to="end" flip /></button>
            </div>
            <ol className="moves" translate="no" dir="ltr" ref={movesRef}>
              {history.map((m, i) =>
                i % 2 === 0 ? (
                  <li key={i}>
                    <span className="move-no">{i / 2 + 1}.</span>
                    <button className={i === lastPly ? 'move last' : 'move'} onClick={() => showPly(i + 1)}>{m.san}</button>
                    {history[i + 1] ? (
                      <button className={i + 1 === lastPly ? 'move last' : 'move'} onClick={() => showPly(i + 2)}>{history[i + 1].san}</button>
                    ) : (
                      <span />
                    )}
                  </li>
                ) : null,
              )}
            </ol>
          </div>
          )}
          </div>

          {mode === 'train' && (learnedCount > 0 || mistakeCount > 0) && (
            <div className="stats">
              <span ref={learnedStat} tabIndex={-1} className="chip-stat" title={tr('Moves you learned in this opening, beyond the book')}>
                {tr('Moves learned')} <b>{learnedCount}</b>
                {learnedCount > 0 &&
                  (resetAsked === repId ? (
                    <>
                      {' '}
                      <button
                        className="link danger"
                        onClick={() => {
                          clearLearned(repId);
                          setLearnedVersion((v) => v + 1);
                          setResetAsked(null);
                          keepFocus();
                        }}
                      >
                        {tr(msg`Yes, reset (${learnedCount})`)}
                      </button>{' '}
                      <button
                        className="link"
                        onClick={() => {
                          setResetAsked(null);
                          keepFocus();
                        }}
                      >
                        {tr('Cancel')}
                      </button>
                    </>
                  ) : (
                    <button
                      className="link"
                      onClick={() => {
                        setResetAsked(repId);
                        keepFocus();
                      }}
                    >
                      {tr('Reset')}
                    </button>
                  ))}
              </span>
              <span className="chip-stat" title={tr('Mistakes saved for review')}>
                {tr('Positions to review')} <b>{mistakeCount}</b>
              </span>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
