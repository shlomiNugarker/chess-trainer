import { useState, type ReactNode } from 'react';
import { msg, tr } from '../i18n';
import { count } from '../stats';
import { LESSONS, PLACEMENT, PLACEMENT_LESSON, placementStart } from './lessons';
import LessonPlayer from './LessonPlayer';
import { recordExercise } from './progress';
import { readStored } from '../storage';
import type { Progress } from './progress';

/** The lessons before the start, marked done (one star each: known, not practiced here), so the map shows where you are. */
function markKnown(start: string) {
  const at = LESSONS.find((l) => l.id === start)!.order;
  const p = readStored<Progress>('basics', {});
  for (const l of LESSONS.filter((x) => x.track === 'a' && x.order < at && !x.soon))
    for (const e of l.exercises) if (!p[e.id]) recordExercise(e.id, 1, true);
}

/** Where a placement position is taught: its lesson, or track B (coming). */
function lessonName(id: string): string {
  const l = LESSONS.find((x) => x.id === PLACEMENT_LESSON[id]);
  return l ? tr(l.title) : `${tr('Getting better')} (${tr('Soon')})`;
}

/** "I know the rules": six positions, then where to start (a lesson, or the openings). */
export default function Placement({ head, onBack, onLesson, onOpenings }: {
  head: ReactNode;
  onBack: () => void;
  onLesson: (id: string) => void;
  onOpenings: () => void;
}) {
  const [right, setRight] = useState<boolean[] | null>(null);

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
          count('placement_done');
          setRight(answers);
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
              <button className="primary" onClick={onOpenings}>{tr('To the openings')}</button>
              <button onClick={() => onLesson('a16')}>{tr(lesson.title)}</button>
            </div>
          </>
        ) : (
          <>
            <p>
              {start.lesson === 'a16'
                ? tr('You know the rules. Play a full game against the bot: lessons on tactics are coming soon.')
                : tr(msg`Start with the lesson “${tr(lesson.title)}”. The lessons before it are marked as known.`)}
            </p>
            <div className="buttons">
              <button className="primary" onClick={() => onLesson(start.lesson)}>{tr(lesson.title)} ›</button>
              <button className="ghost" onClick={onBack}>{tr('Lessons')}</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
