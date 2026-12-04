import { useEffect, useState, type ReactNode } from 'react';
import { msg, tr, trKey } from '../i18n';
import { readSession, writeSession } from '../storage';
import { LESSONS, type Lesson } from './lessons';
import LessonPlayer from './LessonPlayer';
import BotGame from './BotGame';
import { Stars } from './Stars';
import { continueWith, lessonState, nextLesson, recordExercise, useProgress, type Progress } from './progress';

const TRACKS = [
  { id: 'a', title: trKey('From zero'), sub: trKey('From the rules to your first full game') },
  { id: 'b', title: trKey('Getting better'), sub: trKey('Staying safe, tactics and mates') },
] as const;

// The bot's lab, for the QA only (scripts/qa/basics.py --only bot): with ?botlab=1 the page lends the bot and the
// engine to the test, which plays bot against bot and counts the mistakes by level
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('botlab'))
  void import('./botLab').then((m) => m.openLab());

/** "Basics": learning chess from zero. The map of the lessons, and the lesson that is open. */
export default function Basics({ head }: { head: ReactNode }) {
  const [lessonId, setLessonId] = useState<string | null>(() => readSession<string | null>('basics-lesson', null));
  useEffect(() => writeSession('basics-lesson', lessonId), [lessonId]);
  const progress = useProgress();
  const lesson = LESSONS.find((l) => l.id === lessonId && !l.soon);

  if (lesson?.exercises[0]?.opponent === 'bot') {
    // a whole game against the bot: a screen of its own
    const ex = lesson.exercises[0];
    return <BotGame key={lesson.id} lesson={lesson} ex={ex} head={head} onBack={() => setLessonId(null)} onFinish={(stars) => recordExercise(ex.id, stars)} />;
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
        onExercise={recordExercise}
        // passed the quick check: every exercise counts as done (two stars; the three answered keep theirs)
        onSkip={() => lesson.exercises.forEach((e) => recordExercise(e.id, 2))}
      />
    );
  }

  const go = continueWith(progress);
  return (
    <>
      <header className="stage-head">{head}</header>
      <div className="card basics-map" role="main">
        <h2>{tr('Learn to play, step by step')}</h2>
        <p className="muted">{tr('Short exercises, a mini-game at the end of each lesson, and nothing to memorize.')}</p>
        {go && (
          <button className="basics-continue" onClick={() => setLessonId(go.lesson.id)}>
            <span className="basics-continue-label">{go.started ? tr('Continue') : tr('Start here')}</span>
            <strong>{tr(go.lesson.title)}</strong>
          </button>
        )}
        {TRACKS.map((t) => {
          const lessons = LESSONS.filter((l) => l.track === t.id);
          const list = (
            <ol className="basics-lessons">
              {lessons.map((l) => (
                <li key={l.id}>
                  <LessonCard lesson={l} progress={progress} onOpen={() => setLessonId(l.id)} />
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
              <h3>{tr(t.title)}</h3>
              <p className="muted">{tr(t.sub)}</p>
              {list}
            </section>
          );
        })}
      </div>
    </>
  );
}

function LessonCard({ lesson, progress, onOpen }: { lesson: Lesson; progress: Progress; onOpen: () => void }) {
  const title = (
    <span className="basics-lesson-title">
      <span className="basics-lesson-number">{lesson.order}</span> {tr(lesson.title)}
    </span>
  );
  if (lesson.soon)
    return (
      <div className="basics-lesson soon" title={tr(lesson.intro)}>
        {title}
        <span className="basics-lesson-stars muted">{tr('Soon')}</span>
      </div>
    );
  const { done, total, stars } = lessonState(lesson, progress);
  return (
    <button className="basics-lesson" onClick={onOpen}>
      {title}
      <span className="muted">{tr(lesson.intro)}</span>
      <span className="basics-lesson-stars">
        {stars !== null ? (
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
