import { tr } from '../i18n';

export type LearnView = 'openings' | 'basics';

/** A link to Basics (?basics=1, as shared or in the docs): Learn opens on it. */
export function basicsLinked(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('basics') === '1';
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
