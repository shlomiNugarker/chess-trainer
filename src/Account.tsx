import { useEffect, useRef, useState } from 'react';
import { useDialog } from './useDialog';
import { useSheetSwipe } from './useSheetSwipe';
import { clearThisDevice, deleteCloudData, preloadCloud, signIn, signOut, useCloud } from './cloud';
import { go } from './nav';
import { InstallRow } from './InstallCard';
import { inAppBrowser } from './install';
import { ERROR_LOG_CHANGED, clearErrorLog, errorReport, readErrorLog } from './errorLog';
import { feedbackPossible, openFeedback } from './feedback';
import { explanationsNote } from './repertoire';
import { readStored } from './storage';
import { count, setStatsOff, statsOffByBrowser, statsPossible } from './stats';
import { LANGS, hasExplanations, langName, locale, setLang, msg, tr, useLang } from './i18n';
import { setSoundOn, useSoundOn } from './sound';
import { backupSharable, readBackup, restoreBackup, saveBackup } from './backup';

/** The account panel: Google sign-in (to keep progress in sync between devices) and the language. */
export default function Account({ onClose }: { onClose: () => void }) {
  const cloud = useCloud();
  const lang = useLang();
  const title = cloud.enabled ? tr('Account') : tr('Settings');

  useEffect(preloadCloud, []);

  const [askDelete, setAskDelete] = useState(false);
  const [askClear, setAskClear] = useState(false);
  const [clearFailed, setClearFailed] = useState<'unsaved' | 'signed-in' | null>(null);
  const [inApp] = useState(inAppBrowser);
  const panel = useRef<HTMLDivElement>(null);
  const asking = askDelete || askClear;
  useDialog(panel, !asking, onClose); // while a question is open, Escape and Tab belong to it
  useSheetSwipe(panel, onClose, !asking); // and a swipe does not close the panel behind it

  const time = cloud.lastSync ? new Date(cloud.lastSync).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  const statusText = {
    idle: '',
    'signing-in': tr('Signing in…'),
    syncing: tr('Syncing…'),
    synced: time ? tr(msg`Synced ✓ · ${time}`) : tr('Synced ✓'),
    offline: tr('Offline — will sync when you are back online'),
    error: tr('Sync failed — will try again soon'),
    'too-big': tr('There is too much data to sync, so it is kept on this device only'),
    'no-room': tr('No room on this device to keep the previous account’s data, so this account is not syncing'),
    'device-full': tr('This device’s storage is full, so the latest changes from your other devices are not here. They are kept in the cloud.'),
    deleting: tr('Deleting your cloud data…'),
    'delete-failed': tr('Deleting did not work. Please try again.'),
    deleted: '',
    'deleted-elsewhere': '',
  }[cloud.status];
  const deleted = {
    deleted: tr('Your cloud data and your account here were deleted. Your progress on this device stays.'),
    'deleted-elsewhere': tr('This account’s cloud data was deleted on another device, so this device signed out. Your progress here stays.'),
  }[cloud.status as 'deleted' | 'deleted-elsewhere'];

  return (
    <>
      <div className="account-backdrop" onClick={onClose} />
      <div ref={panel} className="account-panel card" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-handle" aria-hidden />
        <div className="account-head">
          <h2>{title}</h2>
          <button className="ghost icon-btn" onClick={onClose} aria-label={tr('Close')}>✕</button>
        </div>

        {cloud.enabled &&
          (cloud.user ? (
            <div className="account-user">
              {cloud.user.photo ? (
                <img className="avatar" src={cloud.user.photo} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="avatar avatar-letter" aria-hidden>{(cloud.user.name || cloud.user.email || '?')[0]}</span>
              )}
              <div className="account-who">
                <strong>{cloud.user.name || cloud.user.email}</strong>
                {cloud.user.name && <span className="muted">{cloud.user.email}</span>}
                <span className={['error', 'offline', 'too-big', 'no-room', 'device-full', 'delete-failed'].includes(cloud.status) ? 'sync-status warn' : 'sync-status'}>{statusText}</span>
              </div>
              <button className="ghost" onClick={() => void signOut()} disabled={cloud.status === 'deleting'}>{tr('Sign out')}</button>
              <button className="link delete-data" onClick={() => setAskDelete(true)} disabled={cloud.status === 'deleting'}>
                {tr('Delete my cloud data')}
              </button>
            </div>
          ) : (
            <div className="account-signin">
              {inApp ? (
                // Google's page would only say "Access blocked" there, and the sign-in could not come back
                <p className="sync-status warn">{tr('Google does not allow signing in inside this app’s browser. To sign in, open the page in your browser: the ⋮ or ⋯ menu, then “Open in browser”.')}</p>
              ) : (
                <button className="google-btn" onClick={() => void signIn()} disabled={cloud.status === 'signing-in'}>
                  <GoogleMark />
                  {cloud.status === 'signing-in' ? tr('Signing in…') : tr('Sign in with Google')}
                </button>
              )}
              <p className="muted">
                {tr('Your progress (lines, puzzles, rating, mistakes and streak) syncs between phone and computer, and is kept even if the browser is cleared.')}
              </p>
              {cloud.status === 'error' && <p className="sync-status warn">{tr('Sign-in did not work. Please try again.')}</p>}
              {deleted && <p className="sync-status deleted-note" role="status">{deleted}</p>}
            </div>
          ))}

        <div className="account-row">
          <span>{tr('Language')}</span>
          <div className="chips">
            {LANGS.map((l) => (
              <button key={l.id} className={l.id === lang ? 'chip active' : 'chip'} aria-pressed={l.id === lang} onClick={() => { if (l.id !== lang) count('lang_changed'); setLang(l.id); }} lang={l.id}>{langName(l.id)}</button>
            ))}
          </div>
        </div>
        {!hasExplanations() && <p className="muted lang-note">{explanationsNote()}</p>}
        <SoundRow />
        <InstallRow />
        <StatsRow />
        <ErrorLogRow />
        <BackupRow />
        {/* for everyone, signed in or not: a browser inside another app has no way to clear a site's data */}
        <div className="account-row clear-device-row">
          <span>{tr('Data on this device')}</span>
          <button className="link delete-data" onClick={() => { setClearFailed(null); setAskClear(true); }}>{tr('Delete the data on this device')}</button>
        </div>
        {clearFailed && (
          <p className="sync-status warn" role="status">
            {clearFailed === 'unsaved'
              ? tr('Your latest progress is not saved in the cloud yet, so nothing was deleted. Check your connection and try again, or sign out first.')
              : tr('Signing out did not work, so nothing was deleted. Check your connection and try again.')}
          </p>
        )}
        {feedbackPossible() && (
          <div className="account-row feedback-row">
            <span>{tr('Feedback')}</span>
            {/* the settings close first: the feedback window is a panel of its own */}
            <button className="chip" onClick={() => { onClose(); openFeedback('settings'); }}>💬 {tr('Tell us what you think')}</button>
          </div>
        )}

        {/* GPL: whoever gets the app (and the Stockfish engine in it) can get the source */}
        <p className="muted account-foot">
          <button className="link" onClick={() => go({ privacy: true })}>{tr('Privacy')}</button> ·{' '}
          {lang === 'he' && <><a href="/openings">{tr('Pages about openings')}</a> ·{' '}</>}
          {/* kept apart: in Hebrew its closing parenthesis, between "GPL-3.0" and the link "GitHub", joined their left-to-right
              run and was drawn out of place */}
          <bdi>{tr('Open source (GPL-3.0)')}</bdi> ·{' '}
          <a href="https://github.com/shlomiNugarker/chess-trainer" target="_blank" rel="noreferrer">GitHub</a> ·{' '}
          <a href="https://github.com/shlomiNugarker/chess-trainer/blob/main/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">
            {tr('Licenses')}
          </a>
        </p>
      </div>
      {askDelete && (
        <DeleteQuestion
          title={tr('Delete your cloud data?')}
          text={`${tr('This deletes your synced progress from the cloud and your sign-in to this app. It cannot be undone.')} ${tr('Progress on this device stays, unless you also clear this site’s data in the browser.')}`}
          onCancel={() => setAskDelete(false)}
          onDelete={() => {
            setAskDelete(false);
            void deleteCloudData();
          }}
        />
      )}
      {askClear && (
        <DeleteQuestion
          title={tr('Delete the data on this device?')}
          text={
            tr('This deletes everything this app keeps in this browser: your progress (lines, puzzles, rating, mistakes, Basics and streak), your settings and the games loaded. It cannot be undone.') +
            (cloud.user ? ` ${tr('You will be signed out first. Your cloud data stays: to delete it too, use “Delete my cloud data”.')}` : '')
          }
          onCancel={() => setAskClear(false)}
          onDelete={() => {
            setAskClear(false);
            void clearThisDevice().then((done) => done !== 'cleared' && setClearFailed(done));
          }}
        />
      )}
    </>
  );
}

/** "Delete…?" (the cloud data, or this device's) — asked in a dialog of its own, above the account panel. */
function DeleteQuestion({ title, text, onCancel, onDelete }: { title: string; text: string; onCancel: () => void; onDelete: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, true, onCancel);
  return (
    <>
      <div className="account-backdrop confirm-backdrop" onClick={onCancel} />
      <div ref={box} className="confirm-dialog card" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-text">
        <h2 id="delete-title">{title}</h2>
        <p id="delete-text">{text}</p>
        <div className="buttons">
          <button className="ghost" onClick={onCancel}>{tr('Cancel')}</button>
          <button className="danger" onClick={onDelete}>{tr('Delete')}</button>
        </div>
      </div>
    </>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.6 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** The anonymous counts (stats.ts): on unless turned off here, and off whenever the browser asks not to be tracked. */
/** The sounds of every board (moves, mistakes, success): here, where they are looked for, as well as in Play's options. */
function SoundRow() {
  const on = useSoundOn();
  return (
    <div className="account-row sound-row">
      <label className="toggle">
        <input type="checkbox" checked={on} onChange={(e) => setSoundOn(e.target.checked)} />
        <span className="toggle-track" aria-hidden />
        {tr('Sounds')}
      </label>
    </div>
  );
}

function StatsRow() {
  const [off, setOff] = useState(() => readStored('stats-off', false));
  if (!statsPossible()) return null;
  const browserSays = statsOffByBrowser();
  return (
    <div className="account-row stats-row">
      <label className="toggle">
        <input
          type="checkbox"
          checked={!off && !browserSays}
          disabled={browserSays}
          onChange={(e) => {
            setStatsOff(!e.target.checked);
            setOff(!e.target.checked);
          }}
        />
        <span className="toggle-track" aria-hidden />
        {tr('Count my use anonymously')}
      </label>
      <p className="muted small-print">{browserSays ? tr('Your browser asks sites not to track you, so nothing is counted.') : tr('Numbers only, like “a puzzle was solved today”: no name and no id. Details on the privacy page.')}</p>
    </div>
  );
}

/** Only when something went wrong on this device: its errors, to copy into a bug report (sent only with a feedback, when ticked there). */
function ErrorLogRow() {
  const [count, setCount] = useState(() => readErrorLog().length);
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState<string | null>(null); // the clipboard refused: the text, to copy by hand
  useEffect(() => {
    const on = () => setCount(readErrorLog().length);
    window.addEventListener(ERROR_LOG_CHANGED, on);
    return () => window.removeEventListener(ERROR_LOG_CHANGED, on);
  }, []);
  if (!count) return null;
  return (
    <div className="account-row error-log-row">
      <span>{count === 1 ? tr('1 error on this device') : tr(msg`${count} errors on this device`)}</span>
      <div className="chips">
        <button
          className="chip"
          onClick={() => {
            const text = errorReport();
            if (!navigator.clipboard) return setByHand(text);
            void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setByHand(text));
          }}
        >
          {copied ? tr('Copied ✓') : tr('Copy for a bug report')}
        </button>
        <button className="chip" onClick={() => { clearErrorLog(); setCopied(false); setByHand(null); }}>{tr('Clear')}</button>
      </div>
      {byHand && <textarea className="error-report" readOnly rows={6} dir="ltr" value={byHand} onFocus={(e) => e.currentTarget.select()} aria-label={tr('Copy for a bug report')} />}
    </div>
  );
}

/** A backup of the progress in a file, and its restore (merged with what is here: nothing is lost). backup.ts */
function BackupRow() {
  const file = useRef<HTMLInputElement>(null);
  const [inAppNoShare] = useState(() => inAppBrowser() && !backupSharable());
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const restore = async (f: File | undefined) => {
    if (!f) return;
    const backup = readBackup(await f.text().catch(() => ''));
    if (!backup) return setNote({ ok: false, text: tr('This file is not a backup of this app.') });
    try {
      restoreBackup(backup);
    } catch {
      return setNote({ ok: false, text: tr('The backup could not be restored: this browser did not let the app save it.') });
    }
    setNote({ ok: true, text: tr('Restored. The app opens again with it…') });
    setTimeout(() => location.reload(), 1200);
  };
  return (
    <>
      <div className="account-row backup-row">
        <span>{tr('Backup')}</span>
        <div className="chips">
          <button className="chip save-backup" onClick={() => { setNote(null); void saveBackup(); }}>💾 {tr('Save to a file')}</button>
          <button className="chip restore-backup" onClick={() => { setNote(null); file.current?.click(); }}>📂 {tr('Restore')}</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>
      <p className="muted backup-note">{tr('Your progress in a file: to keep it, or to bring it to another device without signing in. A restore adds it to what is here.')}</p>
      {/* the browser inside Facebook or Instagram may not save a file at all (and no share sheet to send it): said */}
      {inAppNoShare && <p className="sync-status warn backup-inapp">{tr('This app’s browser may not save the file. To save it, open the page in your browser: the ⋮ or ⋯ menu, then “Open in browser”.')}</p>}
      {note && <p className={note.ok ? 'sync-status' : 'sync-status warn'} role="status">{note.text}</p>}
    </>
  );
}
