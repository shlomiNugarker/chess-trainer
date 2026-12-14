import { tr } from './i18n';
import { feedbackPossible, openFeedback } from './feedback';

/** "Something unclear? Tell us": a small link where there is something to say (the end of a lesson, a game, a test). */
export function FeedbackLink({ where, label, className }: { where: string; label?: string; className?: string }) {
  if (!feedbackPossible()) return null;
  return (
    <button className={className ? `link feedback-link ${className}` : 'link feedback-link'} onClick={() => openFeedback(where)}>
      💬 <span className="feedback-label">{label ?? tr('Something unclear? Tell us')}</span>
    </button>
  );
}
