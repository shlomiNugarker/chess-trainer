import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { go as goNav, replace as replaceNav, useNav } from '../nav';
import { msg, tr, trKey } from '../i18n';
import { readSession, readStored, writeSession } from '../storage';
import { count } from '../stats';
import { dayStreak, daysLabel, daysUsed, recordActiveDay } from '../daily';
import { todaysMistakes, useMistakeCount } from '../mistakes';
import { LESSONS, type Lesson } from './lessons';
import LessonPlayer from './LessonPlayer';
import BotGame from './BotGame';
import Placement from './Placement';
import { mixedReview } from './mix';
import { Stars } from './Stars';
import { continueWith, lessonState, nextLesson, recordExercise, useProgress, type Progress } from './progress';
import { InstallCard } from '../InstallCard';

const TRACKS = [
  { id: 'a', title: trKey('From zero'), sub: trKey('From the rules to your first full game') },
  { id: 'b', title: trKey('Getting better'), sub: trKey('Staying safe, tactics and mates') },
] as const;

// The bot's lab, for the QA only (scripts/qa/basics.py --only bot): with ?botlab=1 the page lends the bot and the
// engine to the test, which plays bot against bot and counts the mistakes by level
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('botlab'))
  void import('./botLab').then((m) => m.openLab());

/** The lessons whose first completion is counted on their own: where learners stop on the way (the funnel). */
const FUNNEL = new Set(['a2', 'a6', 'a10', 'a14', 'b1', 'b6', 'b12']);

/**
 * An exercise solved: kept (the best stars), and counted (each a "+1 today", nothing else): the first exercise ever,
 * and a lesson finished for the first time, which is also a day of Basics for the streak.
 */
function solvedExercise(id: string, stars: number) {
  const before = readStored<Progress>('basics', {});
  if (!Object.keys(before).length) count('basics_started');
  recordExercise(id, stars);
  const lesson = LESSONS.find((l) => l.exercises.some((e) => e.id === id));
  if (!lesson) return;
  if (lessonState(lesson, before).stars === null && lessonState(lesson, readStored<Progress>('basics', {})).stars !== null) {
    count('basics_lesson_done');
    if (FUNNEL.has(lesson.id)) count(`basics_done_${lesson.id}` as 'basics_done_a2');
    recordActiveDay();
  }
}

/** The positions of Basics to review today (in My mistakes, with the others). */
const basicsDue = () => todaysMistakes().filter((m) => m.repertoire === 'basics').length;

/**
 * "Basics": learning chess from zero. The map of the lessons, and the lesson that is open (or the placement test).
 * `onDrill` opens My mistakes; `onOpenings` the openings (after a placement test that found them the right place).
 */
export default function Basics({ head, onDrill, onOpenings }: { head: ReactNode; onDrill: (first?: string) => void; onOpenings: () => void }) {
  const [lessonId, setLessonId] = useState<string | null>(() => readSession<string | null>('basics-lesson', null));
  useEffect(() => {
    writeSession('basics-lesson', lessonId);
    // the placement test left (Back, another lesson): its answers and its result are not kept for the next time
    if (lessonId !== 'placement') for (const k of ['basics-exam', 'basics-placement']) writeSession(k, null);
  }, [lessonId]);
  // an open lesson is an entry of the browser's history: Back (or the phone's gesture) returns to the map, not out
  // of the app; one lesson after another replaces it, so Back still goes to the map
  const nav = useNav();
  const shownRef = useRef(lessonId);
  useEffect(() => {
    const was = shownRef.current;
    shownRef.current = lessonId;
    if ((nav.lesson ?? null) === lessonId) return;
    if (lessonId && was && nav.lesson) replaceNav({ lesson: lessonId });
    else goNav({ lesson: lessonId });
  }, [lessonId]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const mix = useMemo(() => (lessonId === 'mix' ? mixedReview(readStored<Progress>('basics', {})) : null), [lessonId]);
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
      />
    );
  }

  if (lessonId === 'placement')
    return <Placement head={head} onBack={() => setLessonId(null)} onLesson={setLessonId} onOpenings={() => { setLessonId(null); onOpenings(); }} />;

  if (lesson?.exercises[0]?.opponent === 'bot') {
    // a whole game against the bot: a screen of its own
    const ex = lesson.exercises[0];
    return <BotGame key={lesson.id} lesson={lesson} ex={ex} head={head} onBack={() => setLessonId(null)} onFinish={(stars) => solvedExercise(ex.id, stars)} onLesson={setLessonId} />;
  }
  if (lesson) {
    const next = nextLesson(lesson);
    return (
      <LessonPlayer
        key={lesson.id}
        lesson={lesson}
        head={head}
        next={next ? () => setLessonId(next.id) : undefined}
        onBack={() => setLessonId(null)}
        onExercise={solvedExercise}
        // passed the quick check: every exercise counts as done (two stars; the three answered keep theirs)
        onSkip={() => lesson.exercises.forEach((e) => solvedExercise(e.id, 2))}
      />
    );
  }

  const go = continueWith(progress);
  const offerInstall = daysUsed() >= 2;
  const fresh = !Object.keys(progress).length;
  const gameDone = !!progress['a16.1'];
  // track B finished: on to the openings
  const trackDone = LESSONS.filter((l) => l.track === 'b').every((l) => lessonState(l, progress).stars !== null);
  return (
    <>
      <header className="stage-head">{head}</header>
      <div className="card basics-map" role="main">
        <div className="basics-map-head">
          <h2>{tr('Learn to play, step by step')}</h2>
          <p className="muted">{tr('Short exercises, a mini-game at the end of each lesson, and nothing to memorize.')}</p>
        </div>
        {/* beside the lessons on a wide screen (and in view while they scroll); above them on a phone */}
        <div className="basics-map-side">
          {trackDone && (
            <div className="card notice tone-ok basics-ready">
              <strong>{tr('You finished “Getting better”!')}</strong>
              <span>{tr('You are ready for the openings: we suggest three to start with, and you learn them line by line.')}</span>
              <button className="primary" onClick={onOpenings}>{tr('To the openings')}</button>
            </div>
          )}
          {/* today: the next lesson, the positions to review, a game against the bot; and the streak */}
          <section className="basics-today" aria-label={tr('Today')}>
            {go && (
              <button className="basics-continue" onClick={() => setLessonId(go.lesson.id)}>
                <span className="basics-continue-label">{go.started ? tr('Continue') : tr('Start here')}</span>
                <strong>{tr(go.lesson.title)}</strong>
              </button>
            )}
            {due > 0 && (
              // the positions of Basics first (My mistakes has the openings' too, oldest first)
              <button className="basics-today-row" onClick={() => onDrill('basics')}>
                🔁 {due === 1 ? tr('Review 1 position') : tr(msg`Review ${due} positions`)}
              </button>
            )}
            {canMix && (
              <button className="basics-today-row" onClick={() => setLessonId('mix')}>
                🧩 {tr('Mixed practice: 6 puzzles')}
              </button>
            )}
            {gameDone && (
              <button className="basics-today-row" onClick={() => setLessonId('a16')}>
                ♟ {tr('Play a game against the bot')}
              </button>
            )}
            {streak > 0 && <span className="muted basics-streak">🔥 {daysLabel(streak)}</span>}
            {fresh && (
              <button className="link basics-skip" onClick={() => setLessonId('placement')}>
                {tr('Know the rules already? A short test shows where to start')}
              </button>
            )}
          </section>
          {/* after two days of lessons, the suggestion to install the app (as in the openings) */}
          {offerInstall && <InstallCard />}
        </div>
        <div className="basics-map-tracks">
          {TRACKS.map((t) => {
            const lessons = LESSONS.filter((l) => l.track === t.id);
            const built = lessons.filter((l) => !l.soon);
            const finished = built.filter((l) => lessonState(l, progress).stars !== null).length;
            const list = (
              <ol className="basics-lessons">
                {lessons.map((l) => (
                  <li key={l.id}>
                    <LessonCard lesson={l} progress={progress} next={go?.lesson.id === l.id} onOpen={() => setLessonId(l.id)} />
                  </li>
                ))}
              </ol>
            );
            // a track with nothing built yet is folded: its titles are the plan, not things to do
            return lessons.every((l) => l.soon) ? (
              <details key={t.id} className="basics-track">
                <summary>
                  <h3>{tr(t.title)}</h3> <span className="muted">· {tr('Soon')}</span>
                </summary>
                <p className="muted">{tr(t.sub)}</p>
                {list}
              </details>
            ) : (
              <section key={t.id} className="basics-track">
                <div className="basics-track-head">
                  <h3>{tr(t.title)}</h3>
                  {/* how far the track is: lessons finished of those built */}
                  <span className="basics-track-count" aria-hidden>{`${finished}/${built.length}`}</span>
                </div>
                <div className="basics-track-bar" aria-hidden>
                  <span style={{ width: `${built.length ? (100 * finished) / built.length : 0}%` }} />
                </div>
                <p className="muted">{tr(t.sub)}</p>
                {list}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}

function LessonCard({ lesson, progress, next, onOpen }: { lesson: Lesson; progress: Progress; next?: boolean; onOpen: () => void }) {
  const title = (
    <span className="basics-lesson-title">
      <span className="basics-lesson-number">{lesson.order}</span> {tr(lesson.title)}
      {lesson.bonus && <>{' '}<span className="basics-bonus">{tr('Bonus')}</span></>}
    </span>
  );
  if (lesson.soon)
    return (
      <div className="basics-lesson soon" title={tr(lesson.intro)}>
        {title}
        <span className="basics-lesson-stars muted">{tr('Soon')}</span>
      </div>
    );
  const { done, total, stars, known } = lessonState(lesson, progress);
  return (
    <button className={`basics-lesson${next ? ' next' : ''}${stars !== null || known ? ' done' : ''}`} onClick={onOpen}>
      {title}
      <span className="muted">{tr(lesson.intro)}</span>
      <span className="basics-lesson-stars">
        {known ? (
          <span className="basics-known">✓ {tr('Known')}</span>
        ) : stars !== null ? (
          <Stars n={stars} />
        ) : done ? (
          <span className="muted">{tr(msg`Started · ${`${done}/${total}`}`)}</span>
        ) : (
          <Stars n={0} label={tr('Not started')} />
        )}
      </span>
    </button>
  );
}
