import { lazy, Suspense } from 'react';
import { msg, tr } from './i18n';
import type { DrillFirst } from './mistakes';
import Loading from './Loading';

export type PracticeView = 'puzzles' | 'mistakes';

// the puzzles and My mistakes: each one's code when it is first shown
const Drill = lazy(() => import('./Drill'));
const Puzzles = lazy(() => import('./Puzzles'));

/** The "Practice" tab: puzzles, and the spaced-repetition review of your own mistakes. */
export default function Practice({ view, onView, due, first, onLesson }: { view: PracticeView; onView: (v: PracticeView) => void; due: number; first?: DrillFirst; onLesson?: (id: string) => void }) {
  // the switch sits in the screen's own header row (one row of the same height on every tab: the board does not move)
  const head = (
    <div className="segmented" role="tablist">
      <button role="tab" aria-selected={view === 'puzzles'} className={view === 'puzzles' ? 'active' : ''} onClick={() => onView('puzzles')}>
        🧩 {tr('Puzzles')}
      </button>
      <button role="tab" aria-selected={view === 'mistakes'} className={view === 'mistakes' ? 'active' : ''} onClick={() => onView('mistakes')}>
        ↻ {tr('My mistakes')}
        {due > 0 && (
          <>
            <span className="badge" aria-hidden>{due}</span>
            <span className="sr-only">, {due === 1 ? tr('Review 1 position') : tr(msg`Review ${due} positions`)}</span>
          </>
        )}
      </button>
    </div>
  );
  return (
    <div className="practice screen">
      <Suspense fallback={<Loading />}>{view === 'puzzles' ? <Puzzles head={head} onMistakes={() => onView('mistakes')} /> : <Drill first={first} head={head} onLesson={onLesson} onPuzzles={() => onView('puzzles')} />}</Suspense>
    </div>
  );
}
