import { Component, Fragment, type ReactNode } from 'react';
import { errorReport, logError } from './errorLog';
import { count } from './stats';
import { tr } from './i18n';

/** What Chrome, Safari and Firefox say when a screen's code file did not load. */
const MISSING_CODE = /dynamically imported module|importing a module script failed|error loading dynamically imported module/i;

type Props = { where: string; children: ReactNode; onClose?: () => void };
type State = { error: Error | null; attempt: number; copied: boolean; byHand?: string };

/** QA: sessionStorage "chess-trainer:qa-crash" set to a screen's name makes that screen throw (scripts/qa/screens.py). */
function Probe({ where }: { where: string }) {
  let crash = false;
  try {
    crash = sessionStorage.getItem('chess-trainer:qa-crash') === where;
  } catch {
    /* no session storage */
  }
  if (crash) throw new Error(`QA crash in ${where}`);
  return null;
}

/**
 * One screen (or window) that throws while it renders shows what happened and the way back, instead of taking the
 * whole app down to an empty page: the tab bar and the other screens go on working. The error goes to the log.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    const where = info.componentStack?.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' ‹ ');
    if (!MISSING_CODE.test(error.message)) count('screen_error'); // a file of the old version, or no connection: not a screen that fell
    logError(`screen ${this.props.where}`, Object.assign(new Error(error.message), { stack: `${error.stack ?? ''}\n${where ?? ''}` }));
  }

  private retry = () => {
    try {
      sessionStorage.removeItem('chess-trainer:qa-crash');
    } catch {
      /* no session storage */
    }
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 })); // a new key: the screen starts afresh
  };

  private copy = () => {
    const { error } = this.state;
    const text = errorReport([{ at: Date.now(), where: this.props.where, message: error?.message ?? '', stack: error?.stack }]);
    // the clipboard refused (or there is none): the text is shown, to copy by hand
    if (!navigator.clipboard) return this.setState({ byHand: text });
    void navigator.clipboard.writeText(text).then(
      () => this.setState({ copied: true }),
      () => this.setState({ byHand: text }),
    );
  };

  render() {
    const { error, attempt, copied } = this.state;
    // the screen's code did not come: a page left open while a new version was put up asks for a file of the old one
    // (gone), or there is no connection. Not a bug of the screen: said as what it is, with what fixes it.
    if (error && MISSING_CODE.test(error.message))
      return (
        <div className="card notice screen-error" role="alert">
          <strong>{navigator.onLine ? tr('The app was updated') : tr('This screen did not load')}</strong>
          <p className="muted">
            {navigator.onLine ? tr('Reload to open this screen in the new version. Your progress is kept.') : tr('Check your internet connection and try again.')}
          </p>
          <div className="buttons">
            {/* a reload, also offline: a screen loaded with lazy() keeps its failed file for the page's life ("Try again"
                would fail the same way, even once the connection is back) */}
            <button className="primary" onClick={() => location.reload()}>{tr('Reload the app')}</button>
            {this.props.onClose && <button className="ghost" onClick={this.props.onClose}>{tr('Close')}</button>}
          </div>
        </div>
      );
    if (!error) {
      return (
        <Fragment key={attempt}>
          <Probe where={this.props.where} />
          {this.props.children}
        </Fragment>
      );
    }
    return (
      <div className="card notice tone-error screen-error" role="alert">
        <strong>{tr('Something went wrong on this screen')}</strong>
        <p className="muted">{tr('The rest of the app still works. Try again, or reload the app if it happens again.')}</p>
        <div className="buttons">
          <button className="primary" onClick={this.retry}>{tr('Try again')}</button>
          <button className="ghost" onClick={() => location.reload()}>{tr('Reload the app')}</button>
          {this.props.onClose && <button className="ghost" onClick={this.props.onClose}>{tr('Close')}</button>}
          <button className="link" onClick={this.copy}>{copied ? tr('Copied ✓') : tr('Copy the details')}</button>
        </div>
        {this.state.byHand && <textarea className="error-report" readOnly rows={6} dir="ltr" value={this.state.byHand} onFocus={(e) => e.currentTarget.select()} aria-label={tr('Copy the details')} />}
      </div>
    );
  }
}
