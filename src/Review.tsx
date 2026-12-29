import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Loading from './Loading';
import { gamePage, isLocalGame, openingName, openingNameAs, ChessComError, NoSuchUser, fetchGames, type GameSummary, type TimeClass } from './chesscom';
import { glide } from './motion';
import { NoSuchUser as NoSuchLichessUser, fetchLichessGames } from './lichess';
import { DRILL_DROP, Engine } from './engine';
import { getAnalysis, saveAnalysis } from './analysisCache';
import { knownMistake, saveMistake, type DrillFirst } from './mistakes';
import Branches from './Branches';
import { isReviewed, storedReviews, storedAccuracy } from './gameAnalysis';
import { REPERTOIRES } from './repertoire';
import { withCustom } from './customLines';
import { go, useNav } from './nav';
import { createStore, type Store } from './createStore';
import {
  phaseLabel, reasonLabel, timeClassLabel, MIN_MONTH_GAMES, MIN_STRONG_GAMES, SHORT_GAME,
  accuracyByMonth, accuracyTrend, analyzeGame, buildOverview, buildTips, strongestOpenings, summarizeDeep, weakestOpenings,
  type GameAnalysis, type GameMistake, type GamePhase, type MonthPoint, type OpeningRow, type Score, type Tip,
} from './reviewStats';
import { ltr } from './chessUtils';
import { readSession, readStored, useStored, writeSession, writeStored } from './storage';
import { formatDate, locale, msg, requireExplanations, tr, useLang } from './i18n';
import { count } from './stats';
import { useEngineFailed } from './useEngineFailed';
const GameReview = lazy(() => import('./GameReview')); // one game move by move: its code when a game is opened

/** The last `n` games to analyze: one lost with no move played has nothing to analyze, and stayed "1 new game" forever. */
const lastPlayed = (games: GameSummary[], n: number) => games.filter((g) => g.moveCount > 0).slice(-n);
const pct = (n: number) => ltr(`${Math.round(n)}%`);
type Site = 'chesscom' | 'lichess';
const SITE_NAMES: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
const date = formatDate;
/** Games fetched this long ago are not asked for again when My games opens (the Refresh button always asks). */
const FRESH_MS = 10 * 60_000;
/** "3 minutes ago", "2 hours ago", in the app's language; "just now" under a minute. */
function updatedAgo(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return tr('just now');
  const intl = new Intl.RelativeTimeFormat(locale(), { numeric: 'always' });
  // Hebrew writes one unit with the number after it, "a minute ago (1)": the number adds nothing there
  const rtf = { format: (n: number, unit: Intl.RelativeTimeFormatUnit) => intl.format(n, unit).replace(/\s*\(1\)/, '') };
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  if (minutes < 48 * 60) return rtf.format(-Math.floor(minutes / 60), 'hour');
  return rtf.format(-Math.floor(minutes / 1440), 'day');
}
const kindLabel = (k: 'blunder' | 'mistake' | 'inaccuracy') =>
  ({ blunder: tr('Blunders'), mistake: tr('Mistakes'), inaccuracy: tr('Inaccuracies') })[k];

/** An analysis with something in it (a game that cannot be read is kept as an empty one, so it is not tried again). */
const readable = (a: GameAnalysis | undefined): a is GameAnalysis => !!a && a.userMoves > 0;
/** The analyses kept of the last `n` games, oldest first (null: none). */
function analyzedOf(games: GameSummary[], n: number): GameAnalysis[] | null {
  const known = lastPlayed(games, n).reverse().map((g) => getAnalysis(g.url)).filter(readable);
  return known.length ? known : null;
}

type Props = {
  active: boolean; // the tab is showing
  onTrain: (repertoireId: string, focus?: string[]) => void;
  onDrill: (first?: DrillFirst) => void; // first: from a game's review, its positions first
  onLearn: (repertoireId: string, moves: string) => void;
  onBot?: () => void; // a user with no games: a game against the beginners' bot
};

export default function Review({ active, onTrain, onDrill, onLearn, onBot }: Props) {
  requireExplanations(); // the openings' names, in Hebrew: loaded on demand (i18n.ts)
  // games from Chess.com or Lichess: each site keeps its own username
  const [site, setSite] = useStored<Site>('games-site', 'chesscom');
  const [chesscomUser, setChesscomUser] = useStored('chesscom-user', '');
  const [lichessUser, setLichessUser] = useStored('lichess-user', '');
  const username = site === 'lichess' ? lichessUser : chesscomUser;
  const otherSite: Site = site === 'lichess' ? 'chesscom' : 'lichess';
  const [input, setInput] = useState(username);
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [loading, setLoading] = useState<{ fraction: number; count: number } | null>(null);
  const [partial, setPartial] = useState(false);
  const [formOpen, setFormOpen] = useState(false); // "Change": the name's form, which folds into one row once games are loaded
  const nameField = useRef<HTMLInputElement>(null);
  const [stale, setStale] = useState(false); // the site could not be reached: the games kept on this device
  const [fetchedAt, setFetchedAt] = useState<number | null>(null); // when the site was last asked for these games
  const [error, setError] = useState<{ say: () => string; name?: boolean } | null>(null); // `name`: no such user. Said at render: it follows a change of language
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all');
  const download = useRef(new AbortController());
  const { review: reviewUrl } = useNav();
  const listScroll = useRef(0); // where the list was when a game was opened
  // the button that opened it (the list stays, hidden, under the review): the keyboard goes back to it, and into the
  // review on its first button; both fell to the top of the page
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (reviewUrl) {
      // opened from elsewhere ("Review this game" in Play): its button still has the focus here, before it is hidden
      const pressed = document.activeElement;
      if (!opener.current && pressed instanceof HTMLElement && pressed !== document.body) opener.current = pressed;
      if (opener.current) requestAnimationFrame(() => document.querySelector<HTMLElement>('.game-review-head button')?.focus({ preventScroll: true }));
      return;
    }
    if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    opener.current = null;
    if (!listScroll.current) return;
    window.scrollTo({ top: listScroll.current });
    listScroll.current = 0;
  }, [reviewUrl]);
  // one game, move by move: from the list, or after a reload the one kept for this tab (open at once, before the
  // games are downloaded again)
  const reviewing = useMemo(() => {
    if (!reviewUrl) return null;
    const kept = readSession<GameSummary | null>('review-game', null);
    return games?.find((g) => g.url === reviewUrl) ?? (kept?.url === reviewUrl ? kept : null);
  }, [games, reviewUrl]);

  const [deepCount, setDeepCount] = useStored('deep-count', 10);
  const [deep, setDeep] = useState<GameAnalysis[] | null>(null);
  const [deepRunning, setDeepRunning] = useState(false);
  const [progress] = useState(() => createStore<Deep | null>(null)); // changes at every position: only its own line follows it
  const setDeepProgress = (p: Deep | null) => {
    progress.set(p);
    setDeepRunning(p !== null);
  };
  const deepRun = useRef<{ engine: Engine; cancelled: boolean } | null>(null);

  useEffect(() => () => deepRun.current?.engine.terminate(), []);

  /**
   * Loads a user's games; `keepReview`: the game open after a reload stays open (the automatic load). `force`: ask the
   * site even if it was asked a few minutes ago (the Load / Refresh button); the automatic loads use what is kept then.
   */
  const load = async (name: string, from: Site = site, keepReview = false, force = true) => {
    const user = usernameOf(name);
    if (!user) return;
    autoLoaded.current = true; // a first name typed and loaded becomes the stored one: not a reason to load it again
    if (user !== name) setInput(user); // a profile's link pasted: the name in it
    const key = `${from}:${user.toLowerCase()}`;
    const stamps = readStored<Record<string, number>>('games-fetched', {});
    const cacheOnly = !force && Date.now() - (stamps[key] ?? 0) < FRESH_MS;
    download.current.abort();
    const token = new AbortController();
    download.current = token;
    stopDeep();
    // what is on screen now: it comes back if this load fails (a mistyped name must not look like the games are gone)
    const before = from === site ? { games, deep, partial, stale, fetchedAt } : null;
    setError(null);
    setGames(null);
    setDeep(null);
    if (!keepReview) go({ review: null });
    setLoading({ fraction: 0, count: 0 });
    // over (loaded, or failed): months still on the way (fetched side by side) report nothing more; their progress
    // put the loading card back under the error, where it stayed
    let over = false;
    try {
      const fetchFrom = from === 'lichess' ? fetchLichessGames : fetchGames;
      const { games: all, partial, stale, cached } = await fetchFrom(user, (fraction, count) => !token.signal.aborted && !over && setLoading({ fraction, count }), token.signal, { cacheOnly });
      if (token.signal.aborted) return;
      if (!cached) count(from === 'lichess' ? 'games_lichess' : 'games_chesscom');
      // when the site was last asked (a load that could not reach it keeps the earlier time, and says so instead)
      if (!cached && !stale) writeStored('games-fetched', { ...stamps, [key]: Date.now() });
      setFetchedAt(cached ? stamps[key] : stale ? null : Date.now());
      (from === 'lichess' ? setLichessUser : setChesscomUser)(user);
      setGames(all);
      setFormOpen(false);
      setPartial(partial);
      setStale(!!stale);
      setTimeClass('all');
      // results of an earlier engine pass show at once
      setDeep(analyzedOf(all, deepCount));
    } catch (e) {
      if (token.signal.aborted) return;
      count('games_load_failed');
      setError({ name: e instanceof NoSuchUser || e instanceof NoSuchLichessUser, say: e instanceof ChessComError ? e.say : () => tr('Something went wrong while loading the games.') });
      if (before?.games) {
        setGames(before.games);
        setDeep(before.deep);
        setPartial(before.partial);
        setStale(before.stale);
        setFetchedAt(before.fetchedAt);
      }
    } finally {
      over = true;
      if (!token.signal.aborted) setLoading(null);
    }
  };

  // the games live only in memory: the first time the tab is opened, load the saved username's games again
  // (past months come from the browser cache, so this is quick)
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (!active || autoLoaded.current || !username) return;
    autoLoaded.current = true;
    void load(username, site, true, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, username]);
  // a game kept from before a reload that is nowhere (another tab's, or storage cleared): back to the list
  useEffect(() => {
    if (reviewUrl && !reviewing && !loading && (games || !username)) go({ review: null });
  }, [reviewUrl, reviewing, loading, games, username]);

  /** The other site: its own username, and its games are loaded when it has one. */
  const switchSite = (next: Site) => {
    if (next === site) return;
    download.current.abort();
    stopDeep();
    setSite(next);
    setGames(null);
    setDeep(null);
    setError(null);
    setLoading(null);
    const name = next === 'lichess' ? lichessUser : chesscomUser;
    setInput(name);
    setFormOpen(false);
    autoLoaded.current = true;
    if (name) void load(name, next, false, false);
  };

  const filtered = useMemo(
    () => (games ?? []).filter((g) => timeClass === 'all' || g.timeClass === timeClass),
    [games, timeClass],
  );
  const overview = useMemo(() => (filtered.length ? buildOverview(filtered) : null), [filtered]);
  // accuracy over time: games reviewed on Chess.com, and games reviewed here (recomputed after a review closes)
  const accuracy = useMemo(() => {
    const chesscom = accuracyByMonth(filtered.filter((g) => g.accuracy !== undefined).map((g) => ({ t: g.endTime, acc: g.accuracy! })));
    const reviews = storedReviews();
    const reps = REPERTOIRES.map(withCustom);
    const ownItems = filtered
      .filter((g) => g.url in reviews)
      .map((g) => ({ t: g.endTime, acc: storedAccuracy(g, reviews[g.url], reps) }))
      .filter((x): x is { t: number; acc: number } => x.acc !== null);
    return { chesscom, own: accuracyByMonth(ownItems, 1), ownGames: ownItems.length };
  }, [filtered, reviewing, deep]); // eslint-disable-line react-hooks/exhaustive-deps -- an analysis stores a review too
  const deepSummary = useMemo(() => (deep?.length ? summarizeDeep(deep) : null), [deep]);
  // recent games without a stored analysis (deep changes whenever one is added)
  const pending = useMemo(
    () => lastPlayed(filtered, deepCount).filter((g) => !getAnalysis(g.url)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, deepCount, deep],
  );
  const lang = useLang();
  const tips = useMemo(() => (overview ? buildTips(overview, deepSummary) : []), [overview, deepSummary, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  function stopDeep() {
    if (!deepRun.current) return;
    deepRun.current.cancelled = true;
    deepRun.current.engine.terminate();
    deepRun.current = null;
    setDeepProgress(null);
  }

  const runDeep = async () => {
    stopDeep();
    const run = { engine: new Engine(), cancelled: false };
    deepRun.current = run;
    const recent = lastPlayed(filtered, deepCount).reverse();
    const results: GameAnalysis[] = [];
    setDeep([]);
    for (let i = 0; i < recent.length; i++) {
      // analyzed before: reuse it (its mistakes are already in the drill)
      const known = getAnalysis(recent[i].url);
      if (known) {
        if (readable(known)) results.push(known);
        setDeep([...results]);
        continue;
      }
      setDeepProgress({ game: i + 1, total: recent.length, pos: 0, posTotal: 0 });
      const a = await analyzeGame(run.engine, recent[i], {
        cancelled: () => run.cancelled,
        onPosition: (pos, posTotal) => !run.cancelled && setDeepProgress({ game: i + 1, total: recent.length, pos, posTotal }),
      });
      if (run.cancelled) return;
      if (!a) {
        saveAnalysis({ url: recent[i].url, userMoves: 0, mistakes: [] }); // a game that cannot be read: not "1 new game" for ever
        continue;
      }
      for (const m of a.mistakes) {
        if (m.drop < DRILL_DROP) continue; // only the big mistakes become drills
        const mistake = { fen: m.fen, played: m.played, correct: m.best, source: 'engine' as const, repertoire: 'chesscom', drop: m.drop, gameUrl: m.gameUrl };
        // not again: added from the game's review, or the analysis of another device (analyses stay on the device, mistakes sync)
        if (!knownMistake(mistake, recent[i].endTime)) saveMistake(mistake);
      }
      saveAnalysis(a);
      results.push(a);
      setDeep([...results]);
    }
    run.engine.terminate();
    deepRun.current = null;
    setDeepProgress(null);
  };

  const onTip = (t: Tip) => {
    if (t.action?.type === 'train') onTrain(t.action.repertoireId, t.action.focus);
    else if (t.action?.type === 'drill') onDrill();
    else if (t.action?.type === 'deep') document.getElementById('deep')?.scrollIntoView({ behavior: glide() });
  };

  /** A mistake from the engine analysis: its game in the review, on that move (its verdict, the better move, Retry). */
  const openAt = (m: GameMistake) => {
    const g = games?.find((x) => x.url === m.gameUrl);
    if (!g) {
      const page = gamePage(m.gameUrl); // not in the games loaded now: the site's page
      if (page) window.open(page, '_blank', 'noreferrer');
      return;
    }
    const [, side, , , , full] = m.fen.split(' ');
    const ply = (Number(full) - 1) * 2 + (side === 'b' ? 1 : 0);
    writeSession('review-ply', { url: g.url, ply: ply + 1 }); // after the move: the coach speaks of it
    openReview(g);
  };

  const openReview = (g: GameSummary) => {
    stopDeep(); // one engine at a time — both would compete for the CPU (the games done so far are kept)
    listScroll.current = window.scrollY;
    const pressed = document.activeElement;
    opener.current = pressed instanceof HTMLElement && pressed !== document.body ? pressed : null;
    writeSession('review-game', g);
    go({ review: g.url });
    window.scrollTo({ top: 0 });
  };

  // the games are here (or on their way): whose they are, in one row. A name still to be found, or no games: the form
  const folded = !formOpen && !!username && !error && !(games && !games.length);
  const change = () => {
    setInput(username);
    setFormOpen(true);
    requestAnimationFrame(() => nameField.current?.focus());
  };
  const otherSiteHelp = (
    <>
      <p className="muted">{tr('Check the spelling of the username: it is the one in your profile’s address.')}</p>
      <button className="link review-other-site" onClick={() => switchSite(otherSite)}>{tr(msg`Play on ${SITE_NAMES[otherSite]}? Switch to ${SITE_NAMES[otherSite]}`)}</button>
    </>
  );

  // the list stays rendered (hidden) while a game is open: back to it is instant, nothing is computed again,
  // and it opens where it was left
  return (
    <>
      {reviewing && (
        <Suspense fallback={<Loading />}>
        <GameReview
          key={reviewing.url}
          game={reviewing}
          username={username}
          active={active}
          onClose={() => go(isLocalGame(reviewing.url) ? { review: null, screen: 'play' } : { review: null })} // a game from Play: back to it
          onLearn={onLearn}
          onDrill={onDrill}
        />
        </Suspense>
      )}
      <div className="review" role="main" hidden={!!reviewing}>
        {folded && (
          <div className="card games-of">
            <span className="games-of-text">
              <span className="games-of-who"><strong>{SITE_NAMES[site]}</strong> · <bdi>{username}</bdi></span>
              {games && fetchedAt && !stale && <span className="muted fetched-note">{tr(msg`Updated ${updatedAgo(fetchedAt)}`)}</span>}
            </span>
            <button className="quiet games-refresh" onClick={() => void load(username)} disabled={!!loading} aria-label={tr('Refresh')} title={tr('Refresh')}>↻</button>
            <button className="quiet games-change" onClick={change}>{tr('Change')}</button>
          </div>
        )}
        <form
          hidden={folded}
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            load(input);
          }}
        >
          <div className="games-site-row">
            <div className="segmented games-site" role="radiogroup" aria-label={tr('Games from')}>
              {(['chesscom', 'lichess'] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={s === site} className={s === site ? 'active' : ''} onClick={() => switchSite(s)}>
                  {SITE_NAMES[s]}
                </button>
              ))}
            </div>
          </div>
          <label>
            {site === 'lichess' ? tr('Your Lichess username') : tr('Your Chess.com username')}
            <input ref={nameField} dir="ltr" value={input} onChange={(e) => setInput(e.target.value)} placeholder={tr('name or profile link')} aria-invalid={error?.name || undefined}
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
          </label>
          <button className="primary" type="submit" disabled={!input.trim() || !!loading}>
            {games && input.trim().toLowerCase() === username.toLowerCase() ? tr('Refresh') : tr('Load games')}
          </button>
        </form>

        {/* for a screen reader: the load starting and its result, said once each (the count while loading is not) */}
        <p className="sr-only" role="status">
          {loading
            ? site === 'lichess' ? tr('Connecting to Lichess…') : tr('Connecting to Chess.com…')
            : games
              ? games.length ? tr(msg`${games.length.toLocaleString(locale())} games`) : tr('No standard chess games found for this user.')
              : ''}
        </p>
        {loading && (
          <div className="card">
            {loading.count
              ? tr(msg`Loading games… ${loading.count.toLocaleString(locale())}`)
              : site === 'lichess'
                ? tr('Connecting to Lichess…')
                : tr('Connecting to Chess.com…')}
            {/* Lichess sends the games one by one, slowly (about 20 a second): say so, so it does not look stuck */}
            {site === 'lichess' && <p className="muted loading-note">{tr('Lichess sends the games slowly: a long history can take a minute or two. The next visit only loads the new ones.')}</p>}
            <Progress value={loading.fraction} />
          </div>
        )}
        {games && fetchedAt && !stale && !folded && (
          <p className="muted small-print fetched-note">{tr(msg`Updated ${updatedAgo(fetchedAt)}`)}</p>
        )}
        {/* not with an error: the name typed after them was not found, so Chess.com did answer ('could not be reached' was about them) */}
        {games && stale && !error && (
          <p className="muted small-print stale-note" role="status">
            {site === 'lichess'
              ? tr('Lichess could not be reached right now: these are the games kept on this device. Refresh later for the new ones.')
              : tr('Chess.com could not be reached right now: these are the games kept on this device. Refresh later for the new ones.')}
          </p>
        )}
        {games && partial && games.length > 0 && (
          <p className="muted small-print">
            {tr(msg`Based on your last ${games.length.toLocaleString(locale())} games (since ${date(games[0].endTime)}).`)}
          </p>
        )}
        {error && (
          <div className="card notice tone-error" role="alert">
            <p>
              {error.say()}
              {/* the games of the name loaded before are still here: say whose they are */}
              {games && games.length > 0 && username && ` ${tr(msg`Below: the games of ${username}.`)}`}
            </p>
            {error.name && otherSiteHelp}
          </div>
        )}
        {/* no games in the archive (a new account, a name of another site, a typo): ways forward, and what the screen
            gives once there are games (it showed only one line, with Refresh). Read out by the status line above */}
        {games && !games.length && !loading && (
          <div className="card notice review-empty">
            <p>{tr('No standard chess games found for this user.')}</p>
            {onBot && (
              <div className="buttons">
                <button className="primary" onClick={onBot}>♟ {tr('Play a game against the bot')}</button>
              </div>
            )}
            {otherSiteHelp}
          </div>
        )}
        {/* also after a load that failed (a name mistyped): the card stayed, and the screen jumped to the bar of loaded
            games, with nothing loaded and what the screen offers gone */}
        {!loading && !games?.length && (
          <div className="card review-intro">
            <strong>{tr('What you get from your games')}</strong>
            <ul>
              <li>{tr('The three things most worth improving, and how you do with each color, time control and opening.')}</li>
              <li>{tr('A review of any game: every move gets a verdict, with the better move. No daily limit.')}</li>
              <li>{tr('Where your games leave your opening lines, and your big mistakes as practice positions.')}</li>
            </ul>
            <p className="muted">{tr('Only your public games are read, and they are analyzed on this device.')}</p>
            {/* (the card above has its own button to the bot when an account has no games) */}
            {onBot && !games && <button className="link intro-bot" onClick={onBot}>{tr('No account? Play a game against the bot')} ›</button>}
          </div>
        )}

        {games && games.length > 0 && <RecentGames games={games} onReview={openReview} />}

        {games && games.length > 0 && overview && (
          <>
            <div className="chips">
              {(['all', 'bullet', 'blitz', 'rapid', 'daily'] as const)
                .filter((tc) => tc === 'all' || games.some((g) => g.timeClass === tc))
                .map((tc) => (
                  <button key={tc} className={tc === timeClass ? 'chip active' : 'chip'} aria-pressed={tc === timeClass} onClick={() => setTimeClass(tc)}>
                    {tc === 'all' ? tr('All') : timeClassLabel(tc)}
                  </button>
                ))}
            </div>

            <section className="card tips">
              <h2>{tr('The 3 most important things to improve')}</h2>
              <ol>
                {tips.map((t) => (
                  <li key={t.title}>
                    <strong>{t.title}</strong>
                    <p>{t.text}</p>
                    {t.action && (
                      <button onClick={() => onTip(t)}>
                        {t.action.type === 'train'
                          ? tr('Train this opening')
                          : t.action.type === 'drill'
                            ? tr('Practice the mistakes')
                            : tr('To the engine analysis')}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </section>

            <section className="card" id="deep">
              <h2>{tr('Engine analysis of your recent games')}</h2>
              <p className="muted">
                {tr('Stockfish goes over each of your moves and finds mistakes. Every big mistake goes to "Practice → My mistakes". It takes 10 to 30 seconds per game; a game already analyzed is not analyzed again.')}
              </p>
              <div className="buttons">
                <select aria-label={tr('Games to analyze')} value={deepCount} onChange={(e) => {
                  // the results of this many games, of those analyzed already (they stayed those of the count before)
                  const n = Number(e.target.value);
                  setDeepCount(n);
                  setDeep(analyzedOf(filtered, n));
                }} disabled={deepRunning}>
                  {[5, 10, 20].map((n) => (
                    <option key={n} value={n}>{tr(msg`Last ${n} games`)}</option>
                  ))}
                </select>
                {deepRunning ? (
                  <button onClick={stopDeep}>{tr('Stop')}</button>
                ) : (
                  <button className="primary" onClick={runDeep} disabled={pending === 0 && !!deep?.length}>
                    {pending === 0
                      ? tr('All analyzed ✓')
                      : pending === lastPlayed(filtered, deepCount).length
                        ? tr('Analyze')
                        : pending === 1
                          ? tr('Analyze 1 new game')
                          : tr(msg`Analyze ${pending} new games`)}
                  </button>
                )}
              </div>
              <DeepProgress store={progress} />
              {deepSummary && <DeepResults summary={deepSummary} onDrill={onDrill} onOpen={openAt} />}
            </section>

            <Fold title={tr('Statistics')}>
            <section className="tiles">
              <Tile label={tr('Games')} value={overview.total.games.toLocaleString(locale())} />
              <Tile
                wide
                label={tr('Win / draw / loss')}
                // no ltr(): the numbers must read right-to-left in the same order as the label
                value={[overview.total.wins, overview.total.draws, overview.total.losses].map((n) => n.toLocaleString(locale())).join(' / ')}
              />
              <Tile label={tr('Score')} value={pct(overview.total.score)} />
              {overview.accuracy && (
                <Tile wide label={tr(msg`Average accuracy (${overview.accuracy.games.toLocaleString(locale())} reviewed games)`)} value={pct(overview.accuracy.avg)} />
              )}
            </section>

            {overview.ratingSeries && (
              <section className="card">
                <h2>
                  {tr(msg`Your ${timeClassLabel(overview.ratingSeries.timeClass).toLowerCase()} rating over time`)}
                </h2>
                <RatingChart points={overview.ratingSeries.points} />
              </section>
            )}

            <AccuracyCard site={site} chesscom={accuracy.chesscom} own={accuracy.own} ownGames={accuracy.ownGames} />

            <div className="grid2">
              <section className="card">
                <h2>{tr('By color')}</h2>
                <ScoreRow name={tr('White')} s={overview.byColor.w} />
                <ScoreRow name={tr('Black')} s={overview.byColor.b} />
              </section>
              <section className="card">
                <h2>{tr('By time control')}</h2>
                {overview.byTimeClass.map((t) => (
                  <ScoreRow key={t.timeClass} name={`${timeClassLabel(t.timeClass)} · ${tr(msg`rating ${t.rating}`)}`} s={t} />
                ))}
              </section>
            </div>

            <Strengths overview={overview} />

            {overview.total.losses > 0 && (
              <section className="card">
                <h2>{tr('How you lose')}</h2>
                {overview.lossReasons.map((r) => (
                  <Bar key={r.reason} label={reasonLabel(r.reason)} value={r.count / overview.total.losses} text={`${r.count}`} />
                ))}
                <p className="muted">
                  {pct((overview.shortLosses / overview.total.losses) * 100)}{' '}
                  {tr(msg`of your losses ended by move ${SHORT_GAME}.`)}
                </p>
              </section>
            )}
            </Fold>

            <Fold title={tr('Your openings')}>
            <div className="grid2">
              <OpeningTable title={tr('Your openings as White')} color="w" rows={overview.openings.w} average={overview.byColor.w.score} onTrain={onTrain} />
              <OpeningTable title={tr('Your openings as Black')} color="b" rows={overview.openings.b} average={overview.byColor.b.score} onTrain={onTrain} />
            </div>

            </Fold>

            <Branches games={filtered} onLearn={onLearn} onDrill={onDrill} />

          </>
        )}
      </div>
    </>
  );
}

/**
 * The username in what was typed: a link to a profile pasted (chess.com/member/NAME, lichess.org/@/NAME) gives its
 * name, and "@name" the name. Anything else is taken as typed (trimmed); it is encoded when it goes into an address.
 */
function usernameOf(typed: string): string {
  const s = typed.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim(); // direction marks of a copied Hebrew text
  // a profile (chess.com/member/NAME, /games/archive/NAME, lichess.org/@/NAME), or a stats page, whose name is last
  // (chess.com/stats/live/rapid/NAME)
  const link =
    /(?:chess\.com\/(?:member|games\/archive)|lichess\.org\/@)\/([\w-]+)/i.exec(s) ??
    /chess\.com\/stats\/(?:[\w-]+\/)*([\w-]+)\/?(?:[?#].*)?$/i.exec(s);
  return link ? link[1] : s.replace(/^@/, '');
}

const PHONE = '(max-width: 600px)';

/** A part of the page: open on a computer; on a phone (the page was 6.7 screens long) its name, opened by a tap. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const m = matchMedia(PHONE);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  if (!phone) return children;
  return (
    <details className="fold">
      <summary className="card">{title}</summary>
      {children}
    </details>
  );
}

type Deep = { game: number; total: number; pos: number; posTotal: number };

function DeepProgress({ store }: { store: Store<Deep | null> }) {
  const p = store.use();
  const engineFailed = useEngineFailed(); // no analysis is coming: said, not a bar that never moves
  if (!p) return null;
  if (engineFailed) return <p className="sync-status warn">{tr('The chess engine did not load. Check your internet connection and try again.')}</p>;
  return (
    <div>
      {tr(msg`Game ${p.game} of ${p.total}`)}
      <Progress value={(p.game - 1 + (p.posTotal ? p.pos / p.posTotal : 0)) / p.total} />
    </div>
  );
}

/** `wide`: a value too long for half a phone's width (it takes the whole row there). */
function Tile({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? 'tile wide' : 'tile'}>
      <div className="tile-value">{value}</div>
      <div className="muted">{label}</div>
    </div>
  );
}

/** The latest games, each one a tap away from a move-by-move review. */
function RecentGames({ games, onReview }: { games: GameSummary[]; onReview: (g: GameSummary) => void }) {
  const [shown, setShown] = useState(5);
  const recent = games.slice(-50).reverse();
  const res = (g: GameSummary) =>
    g.result === 'win' ? tr('W') : g.result === 'loss' ? tr('L') : tr('D');
  return (
    <section className="card recent-games">
      <div className="recent-games-head">
        <h2>{tr('Game review')}</h2>
        {/* the last one with moves: one left before a move has nothing to review */}
        <button className="primary" onClick={() => onReview(recent.find((g) => g.moveCount > 0) ?? recent[0])}>{tr('Review my last game')}</button>
      </div>
      {/* what a review is: until one was opened */}
      {!recent.some((g) => isReviewed(g.url)) && <p className="muted">{tr('Every move gets the engine’s verdict, with the better move. No daily limit.')}</p>}
      <ul className="recent-list">
        {recent.slice(0, shown).map((g) => (
          <li key={g.url}>
            <button className="recent-game" onClick={() => onReview(g)}>
              <span className={`result-badge result-${g.result}`}>{res(g)}</span>
              <span className="recent-main">
                <span className="recent-opp"><span>{g.color === 'w' ? '♔' : '♚'} {tr('vs')}</span> <bdi>{g.opponent}</bdi> <span className="muted">({g.opponentRating})</span></span>
                <span className="muted recent-meta">{date(g.endTime)} · {timeClassLabel(g.timeClass)} · {openingName(g.opening)}</span>
              </span>
              {isReviewed(g.url) && <span className="pill" title={tr('Reviewed — opens at once')}>✓</span>}
              <span className="recent-go">{tr('Review ›')}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown < recent.length && (
        <button className="link" onClick={() => setShown((n) => Math.min(n + 10, recent.length))}>{tr('More games')}</button>
      )}
    </section>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <div style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

function Bar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="bar-row" title={`${label}: ${text}`}>
      <span className="bar-label" dir="auto">{label}</span>
      <span className="bar">
        <span className="bar-fill" style={{ width: `${Math.max(2, value * 100)}%` }} />
      </span>
      <span className="bar-value">{text}</span>
    </div>
  );
}

function ScoreRow({ name, s }: { name: string; s: Score }) {
  return (
    <div title={tr(msg`${s.wins} wins, ${s.draws} draws, ${s.losses} losses`)}>
      <Bar label={name} value={s.score / 100} text={`${pct(s.score)} · ${tr(msg`${s.games.toLocaleString(locale())} games`)}`} />
    </div>
  );
}

/** The best opening with each color (enough games, clearly above the user's average with that color). */
function Strengths({ overview }: { overview: ReturnType<typeof buildOverview> }) {
  const sides = (['w', 'b'] as const).map((c) => ({
    c,
    label: c === 'w' ? tr('As White') : tr('As Black'),
    avg: overview.byColor[c].score,
    best: strongestOpenings(overview.openings[c], overview.byColor[c].score)[0],
  }));
  if (!sides.some((s) => overview.byColor[s.c].games)) return null;
  return (
    <section className="card strengths">
      <h2>{tr('Your strengths')}</h2>
      <ul>
        {sides.map(({ c, label, avg, best }) => (
          <li key={c}>
            <strong>{label}:</strong>{' '}
            {best
              ? tr(msg`In games that opened with the ${openingName(best.name)}: ${pct(best.score)} in ${best.games.toLocaleString(locale())} games (your average ${label.toLowerCase()}: ${pct(avg)}).`)
              : tr(msg`No opening stands out above your average yet (${pct(avg)}; it takes at least ${MIN_STRONG_GAMES} games in an opening).`)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OpeningTable({ title, color, rows, average, onTrain }: { title: string; color: 'w' | 'b'; rows: OpeningRow[]; average: number; onTrain: (id: string, focus?: string[]) => void }) {
  const weakest = weakestOpenings(rows, average).map((r) => r.name);
  const strongest = strongestOpenings(rows, average).map((r) => r.name);
  // the 8 most played, plus any marked opening that is played less (rows come sorted by number of games)
  const shown = rows.filter((r, i) => i < 8 || weakest.includes(r.name) || strongest.includes(r.name));
  const mark = (name: string) => (strongest.includes(name) ? 'opening strong' : weakest.includes(name) ? 'opening weak' : 'opening');
  return (
    <section className="card">
      <h2>{title}</h2>
      {!shown.length && <p className="muted">{tr('No games.')}</p>}
      <div className="opening-list">
        {shown.map((r) => (
          <div key={r.name} className={mark(r.name)}>
            <Bar label={openingNameAs(r.name, color)} value={r.score / 100} text={`${pct(r.score)} · ${r.games.toLocaleString(locale())}`} />
            {/* the button's column is kept on every row: the bars of rows without one stay in line */}
            <span className="opening-train">
              {r.repertoireId && (
                <button className="small" onClick={() => onTrain(r.repertoireId!, r.focus)}>{tr('Train')}</button>
              )}
            </span>
          </div>
        ))}
      </div>
      <p className="muted">
        {tr(msg`Score % · number of games. In green: the 3 strongest (at least ${MIN_STRONG_GAMES} games, above your average of ${pct(average)}). In red: the 3 that cost you the most (below your average, by how often you play them).`)}
      </p>
    </section>
  );
}

function DeepResults({ summary, onDrill, onOpen }: { summary: ReturnType<typeof summarizeDeep>; onDrill: () => void; onOpen: (m: GameMistake) => void }) {
  const phaseTotal = Object.values(summary.byPhase).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="deep">
      <div className="tiles">
        {(['blunder', 'mistake', 'inaccuracy'] as const).map((k) => (
          <Tile key={k} label={`${kindLabel(k)} (${(summary.counts[k] / summary.games).toFixed(1)} ${tr('per game')})`} value={`${summary.counts[k]}`} />
        ))}
      </div>
      <h3>{tr('Where the mistakes and blunders are')}</h3>
      {(Object.keys(summary.byPhase) as GamePhase[]).map((p) => (
        <Bar key={p} label={phaseLabel(p)} value={summary.byPhase[p] / phaseTotal} text={`${summary.byPhase[p]}`} />
      ))}
      {summary.worst.length > 0 && (
        <>
          <h3>{tr('The biggest mistakes')}</h3>
          <ul className="worst">
            {summary.worst.map((m) => (
              <li key={m.gameUrl + m.fen}>
                {tr(msg`Move ${m.moveNumber}: you played ${m.played}, better was ${m.best} — you lost ${pct(m.drop)} win chance.`)}{' '}
                <button className="link" onClick={() => onOpen(m)}>{tr('In the review ›')}</button>
              </li>
            ))}
          </ul>
          <button className="primary" onClick={() => onDrill()}>{tr('Practice these mistakes')}</button>
        </>
      )}
    </div>
  );
}

/** Single-series rating line with a hover crosshair + tooltip. */
/** The chart's width in CSS pixels (640 until measured): charts are drawn at their real size, so the text stays
 * readable on a phone instead of shrinking with the whole drawing. */
function useChartWidth() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width)) || 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w] as const;
}

/** Accuracy month by month: games reviewed on the site (Chess.com, or analyzed on Lichess), and games reviewed here. */
function AccuracyCard({ site, chesscom, own, ownGames }: { site: Site; chesscom: MonthPoint[]; own: MonthPoint[]; ownGames: number }) {
  if (!chesscom.length && !own.length) return null;
  const trend = accuracyTrend(chesscom.length >= 2 ? chesscom : own);
  const monthName = (p: MonthPoint) => new Date(p.t).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  return (
    <section className="card accuracy-card">
      <h2>{tr('Your accuracy over time')}</h2>
      {trend ? (
        <p className={trend.delta >= 2 ? 'trend up' : trend.delta <= -2 ? 'trend down' : 'trend'}>
          {trend.delta >= 2
            ? tr(msg`${monthName(trend.last)}: ${pct(trend.last.avg)} (${trend.last.n} games) — up ${Math.round(trend.delta)} points from the months before (${pct(trend.before)}).`)
            : trend.delta <= -2
              ? tr(msg`${monthName(trend.last)}: ${pct(trend.last.avg)} (${trend.last.n} games) — down ${Math.round(-trend.delta)} points from the months before (${pct(trend.before)}).`)
              : tr(msg`${monthName(trend.last)}: ${pct(trend.last.avg)} (${trend.last.n} games) — about the same as the months before (${pct(trend.before)}).`)}
        </p>
      ) : (
        <p className="muted">{tr('Not enough months yet to see a trend.')}</p>
      )}
      <AccuracyChart series={[
        { key: 'chesscom', label: site === 'lichess' ? tr('Lichess (games analyzed there)') : tr('Chess.com (games you reviewed there)'), points: chesscom },
        { key: 'own', label: ownGames === 1 ? tr('Reviewed here (1 game)') : tr(msg`Reviewed here (${ownGames} games)`), points: own },
      ]} />
      <p className="muted">
        {site === 'lichess'
          ? tr(msg`Monthly average. Lichess months count from ${MIN_MONTH_GAMES} games. The two engines differ, so the lines are not identical — what matters is where each one goes.`)
          : tr(msg`Monthly average. Chess.com months count from ${MIN_MONTH_GAMES} games. The two engines differ, so the lines are not identical — what matters is where each one goes.`)}
      </p>
    </section>
  );
}

/** The values' range in whole steps, at least two steps high (one value, or all the same). */
function range(values: number[], step: number, min: number, max: number): [number, number] {
  let lo = Math.floor(Math.min(...values) / step) * step;
  let hi = Math.ceil(Math.max(...values) / step) * step;
  if (hi === lo) [lo, hi] = [lo - step, hi + step];
  return [Math.max(min, lo), Math.min(max, hi)];
}

function AccuracyChart({ series }: { series: { key: string; label: string; points: MonthPoint[] }[] }) {
  const [hover, setHover] = useState<string | null>(null); // a month: the tooltip shows every series in it
  const [ref, W] = useChartWidth();
  const all = series.flatMap((s) => s.points);
  const H = 180, L = 40, R = 12, T = 12, B = 24;
  const t0 = Math.min(...all.map((p) => p.t));
  const t1 = Math.max(...all.map((p) => p.t));
  const [lo, hi] = range(all.map((p) => p.avg), 10, 0, 100);
  const x = (t: number) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = (a: number) => T + (1 - (a - lo) / Math.max(1, hi - lo)) * (H - T - B);
  const atHover = hover ? series.map((s) => ({ s, p: s.points.find((p) => p.month === hover) })).filter((x) => x.p) : [];
  const hoverT = atHover[0]?.p?.t;
  const month = (t: number) => new Date(t).toLocaleDateString(locale(), { month: 'short', year: '2-digit' });
  return (
    <>
      <div className="chart" dir="ltr" ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr('Your accuracy by month')} onMouseLeave={() => setHover(null)}>
          {[lo, (lo + hi) / 2, hi].map((a) => (
            <g key={a}>
              <line x1={L} x2={W - R} y1={y(a)} y2={y(a)} className="grid" />
              <text x={L - 6} y={y(a) + 4} textAnchor="end" className="axis">{Math.round(a)}%</text>
            </g>
          ))}
          <text x={L} y={H - 6} className="axis">{month(t0)}</text>
          {t1 !== t0 && <text x={W - R} y={H - 6} textAnchor="end" className="axis">{month(t1)}</text>}
          {series.map((s) => (
            <g key={s.key} className={`acc-${s.key}`}>
              {s.points.length > 1 && <path d={s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.avg).toFixed(1)}`).join('')} className="line" />}
              {s.points.map((p) => (
                <circle
                  key={p.month}
                  cx={x(p.t)}
                  cy={y(p.avg)}
                  r={hover === p.month ? 6 : 4}
                  className="dot"
                  onMouseEnter={() => setHover(p.month)}
                  onClick={() => setHover(p.month)}
                />
              ))}
            </g>
          ))}
        </svg>
        {hoverT !== undefined && (
          <div className="tooltip" style={{ left: `${Math.min(85, Math.max(15, (x(hoverT) / W) * 100))}%` }}>
            {month(hoverT)}
            {atHover.map(({ s, p }) => (
              <div key={s.key} className={`legend acc-${s.key}`}>
                <i /><strong>{Math.round(p!.avg)}%</strong> · {p!.n === 1 ? tr('1 game') : tr(msg`${p!.n} games`)}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="chart-legend">
        {series.filter((s) => s.points.length).map((s) => (
          <span key={s.key} className={`legend acc-${s.key}`}><i />{s.label}</span>
        ))}
      </div>
    </>
  );
}

function RatingChart({ points: raw }: { points: { t: number; r: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  // thousands of games -> keep one point per bucket so the line stays readable
  const points = useMemo(() => {
    const step = Math.ceil(raw.length / 300);
    return raw.filter((_, i) => i % step === 0 || i === raw.length - 1);
  }, [raw]);

  const [ref, W] = useChartWidth();
  const H = 200, L = 44, R = 12, T = 12, B = 24;
  const rs = points.map((p) => p.r);
  const [lo, hi] = range(rs, 50, 0, Infinity);
  const x = (i: number) => L + (i / Math.max(1, points.length - 1)) * (W - L - R);
  const y = (r: number) => T + (1 - (r - lo) / Math.max(1, hi - lo)) * (H - T - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.r).toFixed(1)}`).join('');
  const h = hover !== null ? points[hover] : null;

  return (
    <div className="chart" dir="ltr" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={tr(msg`Rating from ${points[0].r} to ${points[points.length - 1].r}`)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - box.left) / box.width) * W;
          setHover(Math.round(((px - L) / (W - L - R)) * (points.length - 1)));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {[lo, (lo + hi) / 2, hi].map((r) => (
          <g key={r}>
            <line x1={L} x2={W - R} y1={y(r)} y2={y(r)} className="grid" />
            <text x={L - 6} y={y(r) + 4} textAnchor="end" className="axis">{Math.round(r)}</text>
          </g>
        ))}
        <text x={L} y={H - 6} className="axis">{date(points[0].t)}</text>
        <text x={W - R} y={H - 6} textAnchor="end" className="axis">{date(points[points.length - 1].t)}</text>
        <path d={path} className="line" />
        {h && hover !== null && hover >= 0 && hover < points.length && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="crosshair" />
            <circle cx={x(hover)} cy={y(h.r)} r={4} className="dot" />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div className="tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <strong>{h.r}</strong> · {date(h.t)}
        </div>
      )}
    </div>
  );
}
