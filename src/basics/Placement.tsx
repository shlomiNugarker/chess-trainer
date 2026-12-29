import { useState, type ReactNode } from 'react';
import { msg, tr } from '../i18n';
import { count } from '../stats';
import { LESSONS, PLACEMENT, PLACEMENT_LESSON, placementStart } from './lessons';
import LessonPlayer from './LessonPlayer';
import { readProgress, recordExercise } from './progress';
import { readSession, writeSession, writeStored } from '../storage';

/** The lessons before the start, marked done (one star each: known, not practiced here), so the map shows where you are. */
function markKnown(start: string) {
  // a start in track B: all of track A is known (but its full game)
  const l = LESSONS.find((x) => x.id === start)!;
  const at = l.track === 'a' ? l.order : 16;
  const p = readProgress();
  for (const l of LESSONS.filter((x) => x.track === 'a' && x.order < at && !x.soon))
    for (const e of l.exercises) if (!p[e.id]) recordExercise(e.id, 1, true);
}

/** Where a placement position is taught: its lesson, or track B (coming). */
function lessonName(id: string): string {
  const l = LESSONS.find((x) => x.id === PLACEMENT_LESSON[id]);
  return l ? tr(l.title) : '';
}

const RESULT_KEY = 'basics-placement';

/** "I know the rules": six positions, then where to start (a lesson, or the openings). */
export default function Placement({ head, onBack, onLesson, onOpenings }: {
  head: ReactNode;
  onBack: () => void;
  onLesson: (id: string) => void;
  onOpenings: () => void;
}) {
  // the result stays for this tab until one of its ways on is taken (another tab, a reload: it is still there)
  const [right, setRight] = useState<boolean[] | null>(() => {
    const kept = readSession<boolean[] | null>(RESULT_KEY, null);
    return kept && kept.length === PLACEMENT.exercises.length && kept.every((a) => typeof a === 'boolean') ? kept : null;
  });
  const leave = (go: () => void) => () => {
    writeSession(RESULT_KEY, null);
    go();
  };

  if (!right)
    return (
      <LessonPlayer
        lesson={PLACEMENT}
        head={head}
        onBack={onBack}
        onExercise={() => {}}
        onSkip={() => {}}
        exam={(answers) => {
          const start = placementStart(answers);
          markKnown(start.lesson);
          writeStored('basics-start', start.openings ? null : start.lesson); // the map offers it first
          count('placement_done');
          setRight(answers);
          writeSession(RESULT_KEY, answers);
        }}
      />
    );

  const n = right.filter(Boolean).length;
  const start = placementStart(right);
  const lesson = LESSONS.find((l) => l.id === start.lesson)!;
  return (
    <>
      <header className="stage-head">{head}</header>
      <div className="card basics-map basics-placement" role="main">
        <h2>{tr('Placement test')}</h2>
        <strong>{tr(msg`${`${n}/${right.length}`} right`)}</strong>
        <ol className="basics-placement-list">
          {PLACEMENT.exercises.map((e, i) => (
            <li key={e.id} className={right[i] ? 'placement-ok' : 'placement-miss'}>
              <span aria-hidden>{right[i] ? '✓' : '✗'}</span> {tr(e.goal)}
              {/* a miss says where it is taught */}
              {!right[i] && <span className="muted"> · {lessonName(e.id)}</span>}
              <span className="sr-only">{right[i] ? tr('Right.') : tr('Not quite')}</span>
            </li>
          ))}
        </ol>
        {start.openings ? (
          <>
            <p>{tr('You know the rules and see the tactics: go on to the openings, or play a full game first.')}</p>
            <div className="buttons">
              <button className="primary" onClick={leave(onOpenings)}>{tr('To the openings')}</button>
              <button onClick={leave(() => onLesson('a16'))}>{tr(msg`To the lesson: ${tr(lesson.title)}`)}</button>
            </div>
          </>
        ) : (
          <>
            <p>
              {lesson.track === 'b'
                ? tr(msg`You know the rules. Start with the lesson “${tr(lesson.title)}”, in “Getting better”. The lessons of “From zero” are marked as known.`)
                : tr(msg`Start with the lesson “${tr(lesson.title)}”. The lessons before it are marked as known.`)}
            </p>
            <div className="buttons">
              <button className="primary" onClick={leave(() => onLesson(start.lesson))}>{tr(msg`To the lesson: ${tr(lesson.title)}`)} ›</button>
              <button className="ghost" onClick={leave(onBack)}>{tr('Lessons')}</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
