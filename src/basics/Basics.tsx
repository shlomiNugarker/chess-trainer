import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { go as goNav, replace as replaceNav, useNav } from '../nav';
import { dir, msg, tr, trKey } from '../i18n';
import { readSession, readStored, writeSession } from '../storage';
import { count } from '../stats';
import { dayStreak, daysLabel, daysUsed, recordActiveDay } from '../daily';
import { todaysMistakes, useMistakeCount } from '../mistakes';
import { LESSONS } from './lessons';
import LessonPlayer from './LessonPlayer';
import Placement from './Placement';
import { mixedReview } from './mix';
import { glide } from '../motion';

// the game against the bot (its search, its review of the game): its code when a game opens, not with the first lesson
const BotGame = lazy(() => import('./BotGame'));
import { Stars } from './Stars';
import { continueWith, lessonState, nextLesson, readProgress, recordExercise, useProgress, type Progress } from './progress';
import { InstallCard } from '../InstallCard';
import { useFitBoard } from '../useFitBoard';
import Loading from '../Loading';

const TRACKS = [
  { id: 'a', title: trKey('From zero'), sub: trKey('From the rules to your first full game') },
  { id: 'b', title: trKey('Getting better'), sub: trKey('Staying safe, tactics and mates') },
] as const;

// The bot's lab, for the QA only (scripts/qa/basics.py --only bot): with ?botlab=1 the page lends the bot and the
// engine to the test, which plays bot against bot and counts the mistakes by level
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('botlab'))
  void import('./botLab').then((m) => m.openLab());

/** The lessons whose first completion is counted on their own: where learners stop on the way (the funnel). */
const FUNNEL = new Set(['a1', 'a2', 'a4', 'a6', 'a8', 'a10', 'a12', 'a14', 'a17', 'b1', 'b6', 'b12']);

/**
 * An exercise solved: kept (the best stars), and counted (each a "+1 today", nothing else): the first exercise ever,
 * and a lesson finished for the first time, which is also a day of Basics for the streak.
 */
function solvedExercise(id: string, stars: number) {
  const before = readProgress();
  if (!Object.keys(before).length) count('basics_started');
  recordExercise(id, stars);
  const lesson = LESSONS.find((l) => l.exercises.some((e) => e.id === id));
  if (!lesson) return;
  if (lessonState(lesson, before).stars === null && lessonState(lesson, readProgress()).stars !== null) {
    count('basics_lesson_done');
    if (FUNNEL.has(lesson.id)) count(`basics_done_${lesson.id}` as 'basics_done_a2');
    recordActiveDay();
  }
}

/**
 * The game against the friendly bot, from the Play tab (PlayChoice.tsx): Basics' own game (the lesson "The whole game",
 * its level, its stars and a game left in the middle), shown in Play, so the tab bar still says where you are.
 */
export function PlayBot({ onBack, onLessons, onLesson }: { onBack: () => void; onLessons: () => void; onLesson: (id: string) => void }) {
  const lesson = LESSONS.find((l) => l.exercises[0]?.opponent === 'bot')!;
  const ex = lesson.exercises[0];
  return <Suspense fallback={<Loading />}><BotGame lesson={lesson} ex={ex} head={null} backLabel={trKey('Back')} onBack={onBack} onLessons={onLessons} onFinish={(stars) => solvedExercise(ex.id, stars)} onLesson={onLesson} /></Suspense>;
}

/** The positions of Basics to review today (in My mistakes, with the others). */
const basicsDue = () => todaysMistakes().filter((m) => m.repertoire === 'basics').length;

/**
 * "Basics": learning chess from zero. The map of the lessons, and the lesson that is open (or the placement test).
 * `onDrill` opens My mistakes; `onOpenings` the openings (after a placement test that found them the right place).
 */
export default function Basics({ head, onDrill, onOpenings }: { head: ReactNode; onDrill: (first?: string) => void; onOpenings: () => void }) {
  const [lessonId, setLessonId] = useState<string | null>(() => {
    const id = readSession<string | null>('basics-lesson', null);
    // a lesson finished in this tab (its end card was on the screen) opens the map, the next one picked, not its first
    // exercise again: a phone keeps the tab, and the next day began with the lesson done the day before
    const at = readSession<{ id: string; stars: unknown[] } | null>('basics-at', null);
    const l = LESSONS.find((x) => x.id === id);
    return l && at?.id === id && Array.isArray(at.stars) && at.stars.length >= l.exercises.length ? null : id;
  });
  useEffect(() => {
    writeSession('basics-lesson', lessonId);
    // the placement test left (Back, another lesson): its answers and its result are not kept for the next time
    if (lessonId !== 'placement') for (const k of ['basics-exam', 'basics-placement']) writeSession(k, null);
  }, [lessonId]);
  // an open lesson is an entry of the browser's history: Back (or the phone's gesture) returns to the map, not out
  // of the app; one lesson after another replaces it, so Back still goes to the map
  const nav = useNav();
  const shownRef = useRef(lessonId);
  const mounted = useRef(false);
  useEffect(() => {
    const was = shownRef.current;
    shownRef.current = lessonId;
    if ((nav.lesson ?? null) === lessonId) return;
    // on opening, the history's entry is this one's (a reload): the lesson finished there is replaced by the map
    if (!mounted.current && !lessonId && nav.lesson) replaceNav({ lesson: null });
    else if (lessonId && was && nav.lesson) replaceNav({ lesson: lessonId });
    else goNav({ lesson: lessonId });
  }, [lessonId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { mounted.current = true; }, []); // after the one above: its first run is the opening
  const navLesson = nav.lesson ?? null;
  const navBefore = useRef(navLesson);
  useEffect(() => {
    // Back or Forward moved the history: show what it says (a change only: on mounting, the lesson above wins)
    const changed = navBefore.current !== navLesson;
    navBefore.current = navLesson;
    if (!changed || nav.screen !== 'learn' || navLesson === shownRef.current) return;
    shownRef.current = navLesson;
    setLessonId(navLesson);
  }, [navLesson]); // eslint-disable-line react-hooks/exhaustive-deps
  const progress = useProgress();
  const lesson = LESSONS.find((l) => l.id === lessonId && !l.soon);
  const due = useMistakeCount(basicsDue);
  const streak = useMemo(() => dayStreak(), [progress]); // eslint-disable-line react-hooks/exhaustive-deps

  // the mixed practice: chosen when it opens (a new set each time)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mix = useMemo(() => (lessonId === 'mix' ? mixedReview(readProgress()) : null), [lessonId]);
  const canMix = useMemo(() => !!mixedReview(progress), [progress]);
  if (mix?.exercises.length) {
    const lastId = mix.exercises[mix.exercises.length - 1].id;
    return (
      <LessonPlayer
        key="mix"
        lesson={mix}
        head={head}
        onBack={() => setLessonId(null)}
        // the practice done: a day of Basics for the streak
        onExercise={(id, stars) => { recordExercise(id, stars); if (id === lastId) recordActiveDay(); }}
        onSkip={() => {}}
        onLesson={setLessonId} // a puzzle's line "From the lesson: …" opens it
      />
    );
  }

  if (lessonId === 'placement')
    return <Placement head={head} onBack={() => setLessonId(null)} onLesson={setLessonId} onOpenings={() => { setLessonId(null); onOpenings(); }} />;

  if (lesson?.exercises[0]?.opponent === 'bot') {
    // a whole game against the bot: a screen of its own
    const ex = lesson.exercises[0];
    const next = nextLesson(lesson);
    return <Suspense fallback={<Loading />}><BotGame key={lesson.id} lesson={lesson} ex={ex} head={head} next={next ? () => setLessonId(next.id) : undefined} onBack={() => setLessonId(null)} onFinish={(stars) => solvedExercise(ex.id, stars)} onLesson={setLessonId} /></Suspense>;
  }
  if (lesson) {
    const next = nextLesson(lesson);
    return (
      <LessonPlayer
        key={lesson.id}
        lesson={lesson}
        head={head}
        next={next ? () => setLessonId(next.id) : undefined}
        nextLesson={next ?? undefined}
        onBack={() => setLessonId(null)}
        onExercise={solvedExercise}
        // passed the quick check: every exercise counts as done (two stars; the three answered keep theirs)
        onSkip={() => lesson.exercises.forEach((e) => solvedExercise(e.id, 2))}
      />
    );
  }

  return (
    <LessonMap
      head={head}
      progress={progress}
      due={due}
      streak={streak}
      canMix={canMix}
      onLesson={setLessonId}
      onDrill={() => onDrill('basics')}
      onOpenings={onOpenings}
    />
  );
}

/**
 * The map of the lessons, in the app's layout (the room of a board, and a panel beside it; no page scroll): a track's
 * lessons as numbered dots, the arrows on its sides to the other track; the panel says what the dot picked is (the
 * lesson to do next, at first), with the button that opens it, and what there is today.
 */
function LessonMap({ head, progress, due, streak, canMix, onLesson, onDrill, onOpenings }: {
  head: ReactNode; progress: Progress; due: number; streak: number; canMix: boolean;
  onLesson: (id: string) => void; onDrill: () => void; onOpenings: () => void;
}) {
  const go = continueWith(progress, readStored<string | null>('basics-start', null));
  const [trackIdx, setTrackIdx] = useState(() => Math.max(0, TRACKS.findIndex((t) => t.id === (go?.lesson.track ?? 'a'))));
  const [picked, setPicked] = useState<string | null>(go?.lesson.id ?? null);
  // a dot tapped low in the map of a low phone: the lesson's card (above the map, not sticky) comes into view with its
  // "Start", not left scrolled away
  const pickCard = useRef<HTMLDivElement>(null);
  const pickedBefore = useRef(picked);
  useEffect(() => {
    if (pickedBefore.current === picked) return;
    pickedBefore.current = picked;
    const card = pickCard.current, start = card?.querySelector('button.primary');
    const bar = document.querySelector('.tabs')?.getBoundingClientRect().top ?? innerHeight;
    const end = bar > 100 ? bar : innerHeight;
    // to the card's top (8px under the screen's edge): to Start's nearest edge, the card's title was left above the screen
    if (card && start && (card.getBoundingClientRect().top < 0 || start.getBoundingClientRect().bottom > end))
      window.scrollBy({ top: card.getBoundingClientRect().top - 8, behavior: glide() });
  }, [picked]);
  const fit = useFitBoard<HTMLElement>();
  const offerInstall = daysUsed() >= 2;
  const fresh = !Object.keys(progress).length;
  const begun = Object.values(progress).some((r) => r.tries > 0); // not only known, from the placement test
  const gameDone = !!progress['a16.1'];
  // track B finished: on to the openings
  const trackDone = LESSONS.filter((l) => l.track === 'b').every((l) => lessonState(l, progress).stars !== null);

  const track = TRACKS[trackIdx];
  const lessons = LESSONS.filter((l) => l.track === track.id);
  const built = lessons.filter((l) => !l.soon);
  const finished = built.filter((l) => lessonState(l, progress).stars !== null).length;
  const toTrack = (i: number) => {
    setTrackIdx(i);
    // the panel follows: the next lesson of that track (its first one not finished)
    const ls = LESSONS.filter((l) => l.track === TRACKS[i].id && !l.soon);
    setPicked((go && go.lesson.track === TRACKS[i].id ? go.lesson : ls.find((l) => lessonState(l, progress).stars === null) ?? ls[0])?.id ?? null);
  };
  const sel = LESSONS.find((l) => l.id === picked && !l.soon) ?? null;
  const selState = sel ? lessonState(sel, progress) : null;

  return (
    <>
      <header className="stage-head">{head}</header>
      <main className="basics-home">
        <section className="card basics-path" ref={fit} aria-label={tr(track.title)}>
          <div className="basics-path-head">
            <button className="ghost basics-path-arrow" onClick={() => toTrack(trackIdx - 1)} disabled={trackIdx === 0} aria-label={tr('Previous')}><span dir="ltr">{dir() === 'rtl' ? '›' : '‹'}</span></button>
            <div className="basics-path-title">
              <h2>
                {tr(track.title)} <span className="basics-track-count">{`${finished}/${built.length}`}</span>
              </h2>
              <p className="muted">{tr(track.sub)}</p>
              <div className="basics-track-bar" aria-hidden>
                <span style={{ width: `${built.length ? (100 * finished) / built.length : 0}%` }} />
              </div>
            </div>
            <button className="ghost basics-path-arrow" onClick={() => toTrack(trackIdx + 1)} disabled={trackIdx === TRACKS.length - 1} aria-label={tr('Next')}><span dir="ltr">{dir() === 'rtl' ? '‹' : '›'}</span></button>
          </div>
          <ol className="basics-nodes">
            {lessons.map((l) => {
              const s = lessonState(l, progress);
              const cls = ['basics-node', s.stars !== null || s.known ? 'done' : s.done ? 'started' : '', go?.lesson.id === l.id ? 'next' : '', picked === l.id ? 'picked' : '']
                .filter(Boolean).join(' ');
              return (
                <li key={l.id}>
                  <button className={cls} disabled={l.soon} aria-pressed={picked === l.id} onClick={() => setPicked(l.id)} onDoubleClick={() => !l.soon && onLesson(l.id)}>
                    <span className="basics-node-dot">{l.order}</span>
                    <span className="basics-node-name">{tr(l.title)}</span>
                    {l.soon ? <span className="muted basics-node-stars">{tr('Soon')}</span> : (
                      <span className="basics-node-stars">{s.known ? <span className="basics-known">✓</span> : <Stars n={s.stars ?? 0} label={s.stars === null ? tr('Not started') : undefined} />}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="basics-path-dots" aria-hidden>
            {TRACKS.map((t, i) => <span key={t.id} className={i === trackIdx ? 'on' : ''} />)}
          </div>
        </section>
        <aside className="basics-home-side">
          {sel && selState && (
            <div className="card basics-pick" ref={pickCard}>
              <span className="basics-pick-label">
                {go?.lesson.id === sel.id ? (go.started ? tr('Continue') : begun ? tr('Continue here') : tr('Start here')) : tr(msg`Lesson ${sel.order}`)}
                {/* how far it is, where the line under it is not shown (a low phone) */}
                {selState.done > 0 && selState.stars === null && <span className="basics-pick-at"> · {`${selState.done}/${selState.total}`}</span>}
              </span>
              <strong className="basics-pick-title">
                {tr(sel.title)}
                {sel.bonus && <>{' '}<span className="basics-bonus">{tr('Bonus')}</span></>}
              </strong>
              <p>{tr(sel.intro)}</p>
              <span className="basics-pick-state">
                {selState.known ? <span className="basics-known">✓ {tr('Known')}</span>
                  : selState.stars !== null ? <Stars n={selState.stars} />
                  : selState.done ? <span className="muted">{tr(msg`Started · ${`${selState.done}/${selState.total}`}`)}</span>
                  : <Stars n={0} label={tr('Not started')} />}
              </span>
              <button className="primary" onClick={() => onLesson(sel.id)}>
                {selState.stars !== null || selState.known ? tr('Do it again') : selState.done ? tr('Continue') : tr('Start')}
              </button>
            </div>
          )}
          {trackDone && (
            <div className="card notice tone-ok basics-ready">
              <strong>{tr('You finished “Getting better”!')}</strong>
              <span>{tr('You are ready for the openings: we suggest three to start with, and you learn them line by line.')}</span>
              <button className="primary" onClick={onOpenings}>{tr('To the openings')}</button>
            </div>
          )}
          {/* today: the positions to review, a practice, a game against the bot; and the streak */}
          <section className="basics-today" aria-label={tr('Today')}>
            {due > 0 && (
              // the positions of Basics first (My mistakes has the openings' too, oldest first)
              <button className="basics-today-row" onClick={onDrill}>
                🔁 {due === 1 ? tr('Review 1 position') : tr(msg`Review ${due} positions`)}
              </button>
            )}
            {canMix && (
              <button className="basics-today-row" onClick={() => onLesson('mix')}>
                🧩 {tr('Mixed practice: 6 puzzles')}
              </button>
            )}
            {gameDone && (
              <button className="basics-today-row" onClick={() => onLesson('a16')}>
                ♟ {tr('Play a game against the bot')}
              </button>
            )}
            {streak > 0 && <span className="muted basics-streak">🔥 {daysLabel(streak)}</span>}
            {fresh && (
              <button className="link basics-skip" onClick={() => onLesson('placement')}>
                {tr('Know the rules already? A short test shows where to start')}
              </button>
            )}
          </section>
          {/* after two days of lessons, the suggestion to install the app (as in the openings) */}
          {offerInstall && <InstallCard />}
        </aside>
      </main>
    </>
  );
}

