import { useRef } from 'react';
import { useDialog } from './useDialog';
import { useSheetSwipe } from './useSheetSwipe';
import { msg, tr } from './i18n';

const ISSUES = 'https://github.com/shlomiNugarker/chess-trainer/issues';

/** What the app keeps and where: opened from the account panel, or at /privacy (src/nav.ts). */
export default function Privacy({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialog(panel, true, onClose);
  useSheetSwipe(panel, onClose);

  return (
    <>
      <div className="account-backdrop" onClick={onClose} />
      <div ref={panel} className="account-panel privacy-panel card" role="dialog" aria-modal="true" aria-label={tr('Privacy')}>
        <div className="sheet-handle" aria-hidden />
        <div className="account-head">
          <h2>{tr('Privacy')}</h2>
          <button className="ghost icon-btn" onClick={onClose} aria-label={tr('Close')}>✕</button>
        </div>
        <div className="privacy-body">
          <p>{tr('Chess Trainer needs no account and shows no ads. This is everything it keeps, and where.')}</p>

          <h3>{tr('Without signing in')}</h3>
          <p>{tr('Your progress (lines, puzzles, rating, mistakes and settings, with the Chess.com or Lichess username you typed) is kept in this browser, on this device. It is not sent anywhere, except as described below.')}</p>
          <p>{tr('If something goes wrong in the app, its last errors are kept on this device too, so that you can copy them into a bug report from the settings. They are never sent anywhere.')}</p>

          <h3>{tr('With Google sign-in')}</h3>
          <p>
            {tr('Only to keep your devices in sync, your progress is stored in Google Firebase (Cloud Firestore) under your Google user id, in users/{uid}, which only you can read. To sign you in, Firebase Authentication keeps your Google account (name, email and the link to your profile picture); the picture is loaded from Google to show it in the app. Nothing is shared with anyone. Without signing in, nothing is sent to Firebase.')}
          </p>

          <h3>Chess.com</h3>
          <p>{tr('When you load your games, the username you type is sent to the public Chess.com API to get your public games. They are analyzed in your browser.')}</p>

          <h3>Lichess</h3>
          <p>{tr('When you load your games from Lichess, the username you type is sent to the public Lichess API to get your public games; the games read are kept in this browser, so the next load asks only for new ones. They are analyzed in your browser. The puzzles come from the Lichess puzzle database, but they are part of this site: nothing is sent to Lichess for them.')}</p>

          <h3>{tr('Usage counts')}</h3>
          <p>{tr('We count page views with Vercel Web Analytics: anonymous, without cookies, and not across other sites.')}</p>
          <p>{tr('We also count, anonymously, what is done in the app, to know whether it helps: the visits of a day, how many devices came back in the week after their first visit, and how many tests, games, puzzles, positions reviewed and games loaded there were, by language and kind of device. Only numbers are sent, as “add one to this counter today”, to this app’s Google Firebase project: no name, no id, no cookie, and nothing that ties two of them to one device. The date of your first visit stays on your device.')}</p>
          <p>{tr('You can turn it off in the settings (“Count my use anonymously”). When your browser asks sites not to track you (Global Privacy Control or Do Not Track), nothing is counted.')}</p>
          <p>{tr('Everything else the app needs (the font, the chess engine, the puzzles) comes from this site.')}</p>

          <h3>{tr('Feedback')}</h3>
          <p>{tr('When you send feedback (“Tell us”), we keep what you wrote, your 👍 or 👎, and where in the app you wrote it, with the language, the kind of device, the app’s version and the date. No name, no id, and not your account even when you are signed in. It is kept in this app’s Google Firebase project, where only we can read it, and it is deleted after a year. The last errors of the device are added only if you tick it. Please do not write your name, phone or email in it. It is sent only when you press “Send”.')}</p>

          <h3>{tr('Children')}</h3>
          <p>{tr('Basics (learning chess from zero) suits children too: there is no account to open, no chat, no ads and nothing to buy. The progress stays on the device. Of Basics we count only “a lesson was finished today”, “a game against the bot was played today” and the like, like the rest of the counts: no name and no id.')}</p>
          <p>{tr('Feedback is never asked by itself: it is a small link, and it is kept without any id.')}</p>

          <h3>{tr('Deleting your data')}</h3>
          <p>
            {tr(msg`On a device: sign out, then clear this site’s data in the browser settings. In the cloud: in the account panel, “${tr('Delete my cloud data')}” deletes your progress in the cloud and your sign-in to this app.`)}
          </p>
          <p>
            <a href={ISSUES} target="_blank" rel="noreferrer">{tr('For anything else, write to us in a GitHub issue.')}</a>
          </p>
          <p className="muted">{tr('Last updated: December 2026')}</p>
        </div>
      </div>
    </>
  );
}
