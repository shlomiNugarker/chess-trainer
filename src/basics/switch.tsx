import { tr } from '../i18n';
import { readSession, writeSession } from '../storage';

export type LearnView = 'openings' | 'basics';

/** Shown only in the preview (?basics=1 once, kept for the visit): nothing changes for anyone else. */
export function basicsPreview(): boolean {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('basics') === '1') writeSession('basics-preview', true);
  return readSession('basics-preview', false);
}

/** "Basics | Openings", at the head of Learn. */
export function LearnSwitch({ view, onView }: { view: LearnView; onView: (v: LearnView) => void }) {
  return (
    <div className="segmented" role="tablist">
      <button role="tab" aria-selected={view === 'basics'} className={view === 'basics' ? 'active' : ''} onClick={() => onView('basics')}>
        🌱 {tr('Basics')}
      </button>
      <button role="tab" aria-selected={view === 'openings'} className={view === 'openings' ? 'active' : ''} onClick={() => onView('openings')}>
        📖 {tr('Openings')}
      </button>
    </div>
  );
}
