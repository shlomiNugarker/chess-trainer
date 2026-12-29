import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { FEEDBACK_OPEN, flushFeedback } from './feedback';
import type { TrainRequest } from './Trainer';
import type { PracticeView } from './Practice';
import { basicsLinked, defaultLearnView, LearnSwitch, openFirstLessonFromLink, type LearnView } from './basics/switch';
import PlayChoice from './basics/PlayChoice';

// Basics (learning chess from zero): its code loads only when it is opened
// each screen's code comes when it is first opened: a lesson opened first does not download Learn, Play, My games and
// Practice (most of the main file). The service worker keeps every chunk for offline (sw.js, asset-manifest.json).
const Learn = lazy(() => import('./Learn'));
const Trainer = lazy(() => import('./Trainer'));
const Review = lazy(() => import('./Review'));
const Practice = lazy(() => import('./Practice'));
const Basics = lazy(() => import('./basics/Basics'));
const Account = lazy(() => import('./Account')); // the settings panel and the privacy page: when opened
const Privacy = lazy(() => import('./Privacy'));
const PlayBot = lazy(() => import('./basics/Basics').then((m) => ({ default: m.PlayBot }))); // Basics' bot, in Play
const FeedbackWindow = lazy(() => import('./FeedbackWindow'));
import { todaysMistakes, useMistakeCount, type DrillFirst } from './mistakes';
import { readSession, readStored, useStored, writeSession, writeStored } from './storage';
import { linkMissing, openedFromLink } from './sharedLine';
import { dir, msg, tr, useLang } from './i18n';
import { DAILY_GOAL, daysPlayed, usePuzzlesToday } from './daily';
import { useCloud } from './cloud';
import { REPERTOIRES } from './repertoire';
import { withCustom } from './customLines';
import { useEngineFailed } from './useEngineFailed';
import { useNewVersion } from './newVersion';
import { storageLost } from './memoryStorage';
import { go, goTo, useNav, type Screen } from './nav';
import ErrorBoundary from './ErrorBoundary';
import Loading from './Loading';
import TabIcon from './TabIcon';
import { startStats } from './stats';
import './App.css';
import { MASTERY_CHANGED, hasAnyMastery, linesToRefresh } from './mastery';
import { loadGame } from './savedGame';
import { HIDDEN_CHANGED, hiddenIds, visibleOf } from './hiddenReps';

const closeAccount = () => go({ account: false });
const closePrivacy = () => go({ privacy: false });
const dueCount = () => todaysMistakes().length;

/** The focus to the screen shown (its <main>), for the skip link. */
function skipToMain() {
  const main = [...document.querySelectorAll<HTMLElement>('main, [role=main]')].find((m) => m.offsetParent !== null);
  if (!main) return;
  main.tabIndex = -1;
  main.focus();
}

/**
 * Mastered lines whose time to be tested again has come (in the openings shown): a number on the Learn tab, so they
 * are seen from any tab. It follows a test, a hidden opening, another tab, a change of tab and the clock.
 */
function useLinesDue(screen: Screen): number {
  const count = () => linesToRefresh(visibleOf(hiddenIds()).map(withCustom)).length;
  const [n, setN] = useState(count);
  useEffect(() => {
    const refresh = () => setN(count());
    refresh();
    for (const ev of [MASTERY_CHANGED, HIDDEN_CHANGED, 'storage']) window.addEventListener(ev, refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      for (const ev of [MASTERY_CHANGED, HIDDEN_CHANGED, 'storage']) window.removeEventListener(ev, refresh);
      clearInterval(timer);
    };
  }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps
  return n;
}

openFirstLessonFromLink(); // a link to Basics from a post: a new learner lands on the first lesson (switch.tsx)

export default function App() {
  const { screen, account: accountOpen, privacy: privacyOpen, bot: navBot = false } = useNav();
  const [, saveScreen] = useStored<Screen>('screen', 'learn');
  useEffect(() => saveScreen(screen), [screen, saveScreen]);
  const [trainRequest, setTrainRequest] = useState<TrainRequest | null>(null);
  // Play and My games are rendered the first time they are opened (not with the app: a first visit to Learn
  // does not pay for a hidden board), and then stay rendered
  const [opened, setOpened] = useState(() => new Set<Screen>([screen]));
  if (!opened.has(screen)) setOpened(new Set(opened).add(screen));
  const [storedPracticeView, setPracticeView] = useStored<PracticeView>('practice-view', 'puzzles');
  const practiceView: PracticeView = storedPracticeView === 'mistakes' ? 'mistakes' : 'puzzles';
  // the game whose positions My mistakes starts with: "Practice ›" in its review; for that visit only
  const [drillFirst, setDrillFirst] = useState<DrillFirst | undefined>();
  if (drillFirst && screen !== 'drill' && opened.has('drill')) setDrillFirst(undefined);
  /** Opens the Practice tab on puzzles or on the review of your mistakes (`first`: that game's positions first, or that position). */
  /** Opens Learn on a repertoire's line: a ★ branch added in My games or in Play. */
  const openLearnLine = (repertoireId: string, moves: string) => {
    const rep = withCustom(REPERTOIRES.find((r) => r.id === repertoireId)!);
    writeStored('learn-repertoire', repertoireId);
    writeStored('learn-line', Math.max(0, rep.lines.findIndex((l) => l.moves === moves)));
    setLearnView('openings'); // the line, not Basics when it was open there last
    goTo('learn');
  };
  const openPractice = (v: PracticeView, first?: DrillFirst) => {
    setPracticeView(v);
    setDrillFirst(first);
    goTo('drill');
  };
  const due = useMistakeCount(dueCount);
  const linesDue = useLinesDue(screen);
  // Learn: openings (as before) or Basics; the choice is kept on this device, and a link to Basics opens it
  const [storedLearnView, storeLearnView] = useStored<LearnView | null>('learn-view', null);
  // never chosen here: by what was done (switch.tsx), looked at again when the tab changes. It is not stored: a tap on the
  // view already shown is a choice, and must be kept as one. Another value stored (another version, a damaged copy) left
  // the Learn tab empty: as never chosen
  const chosenView = storedLearnView === 'basics' || storedLearnView === 'openings' ? storedLearnView : null;
  const ownView = useMemo(() => chosenView ?? defaultLearnView(), [chosenView, screen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Basics shown for this visit to Learn only (a game against the bot, tried from My games): not a choice, so not stored
  const [basicsVisit, setBasicsVisit] = useState(() => readSession('basics-visit', false));
  const visitBasics = (on: boolean) => { setBasicsVisit(on); writeSession('basics-visit', on || null); };
  useEffect(() => { if (screen !== 'learn') visitBasics(false); }, [screen]);
  const setLearnView = (v: LearnView) => {
    visitBasics(false);
    storeLearnView(v);
    if (v === 'basics') go({ pick: null }); // from the choice of openings to Basics: that step is not under Basics
  };
  // a link's view from the first render (the effect below keeps it): a link to a lesson rendered the openings for a
  // moment first, and they asked for the openings' texts (Hebrew: 58KB) that the lesson does not need
  const linkedView = useRef<LearnView | null>(basicsLinked() ? 'basics' : openedFromLink || linkMissing ? 'openings' : null);
  const learnView: LearnView = linkedView.current ?? (basicsVisit ? 'basics' : ownView);
  useEffect(() => {
    if (basicsLinked()) storeLearnView('basics');
    // a link to a line (or to one the app no longer has, which Learn explains): the openings, not Basics
    else if (openedFromLink || linkMissing) { visitBasics(false); storeLearnView('openings'); }
    linkedView.current = null; // kept now: the choices from here on are the stored ones
  }, [storeLearnView]);
  // Play: someone who chose no opening (a beginner of Basics, or a new visitor who went straight to the tab) is offered
  // the friendly bot first (PlayChoice.tsx), not the training of an opening never chosen. Not once the training was
  // opened (asked for here, from a line, from My games), nor over a game to go on or a line learned
  const [trainingOpen, setTrainingOpen] = useStored('play-training', false);
  const [trainerShown, setTrainerShown] = useState(false);
  // "Another kind of game" in Play's settings: the choice again, until something is chosen in it (the bot was out of reach
  // from the day a training was opened)
  const [playChoice, setPlayChoice] = useStored('play-choice', false);
  /** The training of openings, or a game against the computer, from the choice. */
  const openTrainer = (mode: 'train' | 'play') => {
    writeStored('mode', mode);
    setTrainRequest(null); // one asked for earlier: the choice made now wins
    setPlayChoice(false);
    setTrainingOpen(true);
  };
  const requestTraining = (repertoireId: string, focus?: string[]) => {
    setPlayChoice(false);
    setTrainRequest({ repertoireId, focus, nonce: Date.now() });
    goTo('play');
  };
  // the bot chosen there: its game is shown in Play (the tab bar says Play), until "Back" to the choice
  const [botInPlay, setBotInPlay] = useStored('play-bot', false);
  // an entry of the browser's history: Back (or the phone's gesture) returns to the choice, Forward to the game. Only a
  // move of the history changes it here (after a reload the history is new, and the kept game is shown as before)
  const navBotWas = useRef(navBot);
  useEffect(() => {
    if (navBotWas.current === navBot) return;
    navBotWas.current = navBot;
    if (screen === 'play') setBotInPlay(navBot);
  }, [navBot]); // eslint-disable-line react-hooks/exhaustive-deps
  const openBot = () => { setBotInPlay(true); navBotWas.current = true; go({ bot: true }); };
  const closeBot = () => { setBotInPlay(false); navBotWas.current = false; go({ bot: false }); };
  const offerBot = playChoice ||
    !trainerShown && !trainingOpen && !trainRequest && !readStored('openings-chosen', false) &&
    !hasAnyMastery() && !loadGame();
  if (screen === 'play' && !offerBot && !trainerShown) setTrainerShown(true); // it stays: a game under way is not put away
  /** Opens a lesson of Basics: Basics reads which one when it opens. `visit`: what Learn opens on stays as it was. */
  const openLesson = (id: string, { visit = false } = {}) => {
    writeSession('basics-lesson', id);
    if (visit) {
      // never chosen: what it opens on now is kept, or the game's own star would make it Basics from then on
      if (!chosenView) storeLearnView(ownView);
      visitBasics(true);
    } else setLearnView('basics');
    goTo('learn');
  };
  const learnSwitch = <LearnSwitch view={learnView} onView={setLearnView} />;
  useLang(); // re-renders the whole app when the language changes
  // the anonymous counts (stats.ts): a visit a day, sent a few seconds after the app is up and when the page is hidden
  useEffect(() => startStats(), []);
  // feedback: the window, opened from a link anywhere (feedback.ts); what waited offline goes once the app is up
  const [feedbackAt, setFeedbackAt] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) => setFeedbackAt((e as CustomEvent<string>).detail);
    window.addEventListener(FEEDBACK_OPEN, open);
    const later = setTimeout(() => void flushFeedback(), 8000);
    return () => {
      window.removeEventListener(FEEDBACK_OPEN, open);
      clearTimeout(later);
    };
  }, []);
  const cloud = useCloud();

  const engineFailed = useEngineFailed();
  const [newVersion, laterVersion] = useNewVersion();
  const [lostSeen, setLostSeen] = useState(false); // "Got it": for this visit (nothing can remember it longer)

  // today's puzzles not done yet: a dot on Practice (the number there is for positions to review); only once puzzles
  // were played at all (someone here to learn from zero has not opened Practice: nothing waits there for them)
  const puzzlesToday = usePuzzlesToday();
  const puzzlesLeft = puzzlesToday < DAILY_GOAL && (puzzlesToday > 0 || daysPlayed() > 0);

  const tabs: { id: Screen; label: string; badge?: number; badgeText?: string; dot?: boolean }[] = [
    // Learn is the home screen, so it comes first
    { id: 'learn', label: tr('Learn'), badge: linesDue, badgeText: linesDue === 1 ? tr('Refresh 1 line') : tr(msg`Refresh ${linesDue} lines`) },
    { id: 'play', label: tr('Play') },
    { id: 'drill', label: tr('Practice'), badge: due, dot: puzzlesLeft },
    { id: 'review', label: tr('My games') },
  ];

  return (
    <div className="app" dir={dir()}>
      {/* top bar on desktop, bottom tab bar on phones (see App.css) */}
      {/* for the keyboard: past the tabs, straight to the screen (the first Tab of the page shows it) */}
      <a className="skip-link" href="#" onClick={(e) => { e.preventDefault(); skipToMain(); }}>{tr('Skip to the content')}</a>
      <nav className="topbar">
        <h1 className="brand">
          <img className="brand-mark" src="/favicon.svg" alt="" width={36} height={36} />
          <span className="brand-name">{tr('Chess Trainer')}</span>
        </h1>
        <div className="tabs">
          {/* the account / language button beside them is not a tab */}
          <div role="tablist" className="tabs-only">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              data-tab={t.id}
              aria-selected={t.id === screen}
              className={t.id === screen ? 'tab active' : 'tab'}
              onClick={() => goTo(t.id)}
            >
              <span className="tab-icon" aria-hidden><TabIcon of={t.id} /></span>
              <span className="tab-label">{t.label}</span>
              {/* a screen reader hears what the number or the dot is for, not "Practice17" */}
              {t.badge ? (
                <>
                  <span className="badge" aria-hidden>{t.badge}</span>
                  <span className="sr-only">, {t.badgeText ?? (t.badge === 1 ? tr('Review 1 position') : tr(msg`Review ${t.badge} positions`))}</span>
                </>
              ) : (
                t.dot && (
                  <>
                    <span className="badge badge-dot" aria-hidden title={tr(msg`Puzzles ${`${puzzlesToday}/${DAILY_GOAL}`}`)} />
                    <span className="sr-only">, {tr(msg`Puzzles ${`${puzzlesToday}/${DAILY_GOAL}`}`)}</span>
                  </>
                )
              )}
            </button>
          ))}
          </div>
          {/* account (Google sign-in, sync), language and install, in one panel (a fifth item in the phone tab bar) */}
          <button className={accountOpen ? 'tab lang-switch account-tab open' : 'tab lang-switch account-tab'} onClick={() => go({ account: true })} aria-haspopup="dialog">
            <span className="tab-icon" aria-hidden>
              {cloud.user?.photo ? <img className="avatar avatar-sm" src={cloud.user.photo} alt="" referrerPolicy="no-referrer" /> : <TabIcon of="account" />}
            </span>
            <span className="tab-label">{cloud.enabled ? tr('Account') : tr('Settings')}</span>
          </button>
        </div>
      </nav>

      {storageLost && !lostSeen && (
        <div className="card engine-failed" role="alert">
          <span>{tr('This browser does not let the app save anything (are cookies and site data blocked?): your progress lasts only until you close the page.')}</span>
          <button onClick={() => setLostSeen(true)}>{tr('Got it')}</button>
        </div>
      )}
      {newVersion && (
        <div className="card engine-failed new-version" role="status">
          <span>{tr('A new version of the app is ready.')}</span>
          <span className="buttons">
            <button onClick={laterVersion}>{tr('Not now')}</button>
            <button className="primary" onClick={() => location.reload()}>{tr('Refresh')}</button>
          </span>
        </div>
      )}
      {engineFailed && (
        <div className="card engine-failed" role="alert">
          <span>{tr('The chess engine did not load. Check your internet connection and try again.')}</span>
          <button className="primary" onClick={() => location.reload()}>{tr('Try again')}</button>
        </div>
      )}

      {/* Trainer and Review stay mounted so a game in progress / loaded games survive tab switches */}
      {opened.has('play') && (
        <div hidden={screen !== 'play'}>
          <ErrorBoundary where="play">
            {offerBot
              ? botInPlay
                // mounted only while Play is shown: Basics may open the same game, and each reads where it was on opening
                ? screen === 'play' && (
                    <Suspense fallback={<Loading />}>
                      <PlayBot onBack={closeBot} onLessons={() => { writeSession('basics-lesson', null); setLearnView('basics'); goTo('learn'); }} onLesson={openLesson} />
                    </Suspense>
                  )
                : <PlayChoice onBot={openBot} onGame={() => openTrainer('play')} onTraining={() => openTrainer('train')} />
              : <Suspense fallback={<Loading />}><Trainer trainRequest={trainRequest} active={screen === 'play'} onLearn={openLearnLine} onChoice={() => { closeBot(); setPlayChoice(true); }} /></Suspense>}
          </ErrorBoundary>
        </div>
      )}
      {opened.has('review') && (
        <div hidden={screen !== 'review'}>
          <ErrorBoundary where="review">
          {/* the screens with openings' names wait for them (Hebrew: loaded on demand, i18n.ts) */}
          <Suspense fallback={<Loading />}>
          <Review
            active={screen === 'review'}
            onTrain={requestTraining}
            onDrill={(first) => openPractice('mistakes', first)}
            onLearn={openLearnLine}
            onBot={() => openLesson('a16', { visit: true })} // no games yet: the beginners' bot (lesson 16, the first full game)
          />
          </Suspense>
          </ErrorBoundary>
        </div>
      )}
      {screen === 'learn' && learnView === 'basics' && (
        <ErrorBoundary where="basics">
          <Suspense fallback={<Loading />}>
            <Basics head={learnSwitch} onDrill={(first) => openPractice('mistakes', first)} onOpenings={() => setLearnView('openings')} />
          </Suspense>
        </ErrorBoundary>
      )}
      {screen === 'learn' && learnView === 'openings' && (
        <ErrorBoundary where="learn">
        <Suspense fallback={<Loading />}>
        <Learn
          switcher={learnSwitch}
          onBasics={(answer) => {
            // Basics opens on the first lesson, or on the placement test (Basics.tsx reads where, once)
            const lesson = answer === 'beginner' ? 'a1' : 'placement';
            writeSession('basics-lesson', lesson);
            writeStored('welcome-answer', answer); // the first puzzles' level of a beginner (puzzleStart.ts)
            setLearnView('basics');
            go({ lesson }); // now, not when Basics' code has come: on a slow phone Back before it left the app
          }}
          onLessons={() => setLearnView('basics')}
          onPuzzle={(id) => {
            writeSession('puzzle', id); // Practice opens on it, as on the one left in the middle (Puzzles.tsx)
            openPractice('puzzles');
          }}
          onTrain={requestTraining}
          onDrill={() => openPractice('mistakes')}
        />
        </Suspense>
        </ErrorBoundary>
      )}
      {screen === 'drill' && (
        <ErrorBoundary where="practice">
          <Suspense fallback={<Loading />}>
          <Practice
            view={practiceView}
            onView={setPracticeView}
            due={due}
            first={drillFirst}
            onLesson={openLesson} // the link of a moment from a game against the bot
          />
          </Suspense>
        </ErrorBoundary>
      )}
      {feedbackAt !== null && (
        <ErrorBoundary where="feedback" onClose={() => setFeedbackAt(null)}>
          <Suspense fallback={null}>
            <FeedbackWindow where={feedbackAt} onClose={() => setFeedbackAt(null)} />
          </Suspense>
        </ErrorBoundary>
      )}
      {accountOpen && !privacyOpen && (
        <ErrorBoundary where="account" onClose={closeAccount}>
          <Suspense fallback={null}><Account onClose={closeAccount} /></Suspense>
        </ErrorBoundary>
      )}
      {privacyOpen && (
        <ErrorBoundary where="privacy" onClose={closePrivacy}>
          <Suspense fallback={null}><Privacy onClose={closePrivacy} /></Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
