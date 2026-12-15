import { useState } from 'react';
import { getLang, tr } from './i18n';
import { Sheet } from './LearnSheets';
import { readErrorLog } from './errorLog';
import { readStored, writeStored } from './storage';
import { count } from './stats';
import { MAX_TEXT, makeFeedback, sendFeedback } from './feedback';

/** An email address, or a phone number (7 digits or more, with spaces, dashes, dots or a +). */
const CONTACT = /[^\s@]+@[^\s@]+\.[a-z]{2,}|(?:\+?\d[\s.-]?){7,}/i;

type State = 'edit' | 'sending' | 'sent' | 'queued' | 'refused' | 'wait';

/** "Tell us": a vote and a short text, sent with where it was asked from (feedback.ts); no name, no id. */
export default function FeedbackWindow({ where, onClose }: { where: string; onClose: () => void }) {
  const [vote, setVote] = useState<'up' | 'down' | undefined>();
  const [text, setText] = useState('');
  const [withErrors, setWithErrors] = useState(false);
  const [state, setState] = useState<State>('edit');
  const hasErrors = readErrorLog().length > 0;
  const empty = !text.trim() && !vote;

  const send = async () => {
    if (empty || state === 'sending') return;
    // one a minute from a device: against a double press, not against anyone who wants to flood (the rules limit that)
    if (Date.now() - readStored<number>('feedback-last', 0) < 60_000) return setState('wait');
    setState('sending');
    const r = await sendFeedback(makeFeedback({ text, vote, where, lang: getLang(), withErrors }));
    if (r !== 'refused') {
      writeStored('feedback-last', Date.now());
      count('feedback_sent');
    }
    setState(r);
  };

  if (state === 'sent' || state === 'queued')
    return (
      <Sheet title={tr('Tell us')} onClose={onClose} className="feedback-sheet">
        <p className="feedback-thanks" role="status">
          {state === 'sent' ? tr('Thank you! We read every one.') : tr('Thank you! It could not be sent now. It is kept on this device, and the app will try again later.')}
        </p>
        <button className="primary sheet-wide" onClick={onClose}>{tr('Close')}</button>
      </Sheet>
    );

  return (
    <Sheet title={tr('Tell us')} onClose={onClose} className="feedback-sheet">
      <p className="muted">{tr('What was good, what was unclear, what is missing?')}</p>
      <div className="feedback-vote" role="group" aria-label={tr('How was it?')}>
        <button className={vote === 'up' ? 'active' : ''} aria-pressed={vote === 'up'} onClick={() => setVote(vote === 'up' ? undefined : 'up')}>👍 {tr('Good')}</button>
        <button className={vote === 'down' ? 'active' : ''} aria-pressed={vote === 'down'} onClick={() => setVote(vote === 'down' ? undefined : 'down')}>👎 {tr('Not good')}</button>
      </div>
      <label className="feedback-text">
        <span className="sr-only">{tr('Your feedback')}</span>
        <textarea value={text} maxLength={MAX_TEXT} rows={4} onChange={(e) => setText(e.target.value)} placeholder={tr('Write here…')} />
      </label>
      <p className="muted feedback-meta">
        <span>{tr('Please do not write a name, phone or email: the feedback does not need them.')}</span>
        <span aria-live="off">{`${text.length}/${MAX_TEXT}`}</span>
      </p>
      {/* the text is sent as it is: an email or a phone number in it would go too, so say so while it can be changed */}
      {CONTACT.test(text) && <p className="feedback-error" role="status">{tr('That looks like an email or a phone number: it would be sent as written.')}</p>}
      {hasErrors && (
        <label className="feedback-errors">
          <input type="checkbox" checked={withErrors} onChange={(e) => setWithErrors(e.target.checked)} />
          {tr('Add the last errors of this device (for a bug)')}
        </label>
      )}
      {state === 'wait' && <p className="muted" role="status">{tr('One moment: you just sent one. Try again in a minute.')}</p>}
      {state === 'refused' && <p className="feedback-error" role="status">{tr('It could not be sent. Please try again later.')}</p>}
      <button className="primary sheet-wide" onClick={send} disabled={empty || state === 'sending'}>
        {state === 'sending' ? tr('Sending…') : tr('Send')}
      </button>
      <p className="muted feedback-where">{tr('Sent with: where you are in the app, the language, phone or computer, and the version.')}</p>
    </Sheet>
  );
}
