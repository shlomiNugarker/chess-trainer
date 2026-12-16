import { tr } from '../i18n';
import { hiddenIds } from '../hiddenReps';
import { hasAnyMastery } from '../mastery';
import { loadMistakes } from '../mistakes';
import { readSession, readStored, writeSession } from '../storage';

export type LearnView = 'openings' | 'basics';

/**
 * What Learn opens on when it was never chosen on this device (the choice is the device's, it does not sync): Basics for
 * who has done something there and chose no opening, as on a new device after a sign-in, after a backup was restored, or
 * after a first game against the bot in Play; a child landed on "which openings do you play?". Else the openings, whose
 * first visit asks. An opening trained in Play without being chosen counts as one too: its moves learned, a branch added,
 * a position of it in My mistakes.
 */
export function defaultLearnView(): LearnView {
  if (readStored('openings-chosen', false) || hiddenIds().length > 0 || hasAnyMastery()) return 'openings';
  const some = (key: string) => Object.values(readStored<Record<string, unknown>>(key, {})).some((x) => !!x && typeof x === 'object' && Object.keys(x).length > 0);
  const mistakes = loadMistakes();
  const own = new Set(['basics', 'chesscom', 'puzzle']); // not of an opening
  if (some('learned') || some('custom-lines') || mistakes.some((m) => !own.has(m.repertoire))) return 'openings';
  return Object.keys(readStored<object>('basics', {})).length > 0 || mistakes.some((m) => m.repertoire === 'basics') ? 'basics' : 'openings';
}

/** A link to Basics (?basics=1, as shared or in the docs): Learn opens on it. */
export function basicsLinked(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('basics') === '1';
}

/**
 * A link to Basics opened by someone who has not solved an exercise yet (the posts, with their picture of the first
 * exercise): the first lesson opens, not the map to choose from. Once a tab (a reload or Back to the map stays there);
 * called before the first render, so Basics reads it whether Learn opens on it now or a moment later.
 */
export function openFirstLessonFromLink() {
  if (!basicsLinked() || readSession('basics-link-opened', false)) return;
  writeSession('basics-link-opened', true);
  const progress = readStored<unknown>('basics', {});
  const started = !!progress && typeof progress === 'object' && Object.keys(progress).length > 0;
  if (!started && readSession<string | null>('basics-lesson', null) === null) writeSession('basics-lesson', 'a1');
}

/** "Basics | Openings", at the head of Learn. */
export function LearnSwitch({ view, onView }: { view: LearnView; onView: (v: LearnView) => void }) {
  return (
    // on a phone only the icons (the opening and line buttons beside it need the room); the names stay for screen readers
    <div className="segmented learn-switch" role="tablist">
      <button role="tab" aria-selected={view === 'basics'} className={view === 'basics' ? 'active' : ''} onClick={() => onView('basics')} title={tr('Basics')}>
        <span aria-hidden>🌱</span> <span className="learn-switch-name">{tr('Basics')}</span>
      </button>
      <button role="tab" aria-selected={view === 'openings'} className={view === 'openings' ? 'active' : ''} onClick={() => onView('openings')} title={tr('Openings')}>
        <span aria-hidden>📖</span> <span className="learn-switch-name">{tr('Openings')}</span>
      </button>
    </div>
  );
}
