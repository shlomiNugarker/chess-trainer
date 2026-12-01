import { Component, Fragment, type ReactNode } from 'react';
import { errorReport, logError } from './errorLog';
import { tr } from './i18n';

type Props = { where: string; children: ReactNode; onClose?: () => void };
type State = { error: Error | null; attempt: number; copied: boolean };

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
    void navigator.clipboard?.writeText(text).then(
      () => this.setState({ copied: true }),
      () => {},
    );
  };

  render() {
    const { error, attempt, copied } = this.state;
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
      </div>
    );
  }
}
