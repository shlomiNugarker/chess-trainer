import { tr } from './i18n';
import { feedbackPossible, openFeedback } from './feedback';

/** "Something unclear? Tell us": a small link where there is something to say (the end of a lesson, a game, a test). */
export function FeedbackLink({ where, label }: { where: string; label?: string }) {
  if (!feedbackPossible()) return null;
  return (
    <button className="link feedback-link" onClick={() => openFeedback(where)}>
      💬 {label ?? tr('Something unclear? Tell us')}
    </button>
  );
}
