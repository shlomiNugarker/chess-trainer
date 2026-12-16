import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { GameSummary } from './chesscom';
import { Engine } from './engine';
import { REPERTOIRES, moveLabel, repName } from './repertoire';
import { CUSTOM_CHANGED, addCustomLine, loadCustom, withCustom } from './customLines';
import { useHiddenRepertoires } from './hiddenReps';
import { findDeviationsChunked, knownDeviations, movesText, type OpponentDeviation, type UserDeviation } from './deviations';
import { MISTAKES_CHANGED, loadMistakes, savedMistake, saveMistake } from './mistakes';
import { ltr } from './chessUtils';
import { msg, tr, useLang } from './i18n';
import { useEngineFailed } from './useEngineFailed';

const SHOW = 5;
const ANSWER_PLIES = 5; // the answer, then two more moves for each side
const gamesLabel = (n: number) => (n === 1 ? tr('1 game') : tr(msg`${n} games`));

/**
 * "Where your games leave your lines": opponent moves the repertoire doesn't answer (add Stockfish's answer as a
 * branch), and places where you played something else than the line (practice them in "My mistakes").
 */
export default function Branches({
  games,
  onLearn,
  onDrill,
}: {
  games: GameSummary[];
  onLearn: (repId: string, moves: string) => void;
  onDrill: (first?: string) => void; // first: the position to start with
}) {
  useLang();
  const [version, setVersion] = useState(0); // bumps when a branch is added or removed, here or in Learn (My games stays open behind it)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(CUSTOM_CHANGED, bump);
    return () => window.removeEventListener(CUSTOM_CHANGED, bump);
  }, []);
  // the openings shown in Learn only: a hidden one is out of the way here too (its positions would not come up)
  const { hidden } = useHiddenRepertoires();
  const reps = useMemo(() => REPERTOIRES.filter((r) => !hidden.includes(r.id)).map(withCustom), [version, hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  // games walked before show at once; new ones are walked in slices, the page stays responsive meanwhile
  const known = useMemo(() => knownDeviations(games, reps), [games, reps]);
  const [late, setLate] = useState<{ games: GameSummary[]; reps: typeof reps; dv: NonNullable<typeof known> } | null>(null);
  useEffect(() => {
    if (known) return;
    let off = false;
    void findDeviationsChunked(games, reps, () => off).then((dv) => !off && dv && setLate({ games, reps, dv }));
    return () => {
      off = true;
    };
  }, [known, games, reps]);
  const dv = known ?? (late?.games === games && late.reps === reps ? late.dv : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [addedHere, setAdded] = useState<{ repId: string; moves: string; answer: string }[]>([]);
  const added = addedHere.filter((x) => loadCustom(x.repId).some((c) => c.moves === x.moves)); // one removed since is not "added"
  // positions already in "My mistakes" show "Added" (also after a reload): practicing one again would reset its progress
  const [queued, setQueued] = useState(loadMistakes);
  useEffect(() => {
    const refresh = () => setQueued(loadMistakes());
    window.addEventListener(MISTAKES_CHANGED, refresh);
    return () => window.removeEventListener(MISTAKES_CHANGED, refresh);
  }, []);
  const [failed, setFailed] = useState(false);
  // the engine did not start: no answer is coming, the buttons are free again and it is said
  const engineFailed = useEngineFailed();
  const working = engineFailed ? null : busy;

  if (!dv)
    return (
      <section className="card branches-card" aria-busy="true">
        <h2>{tr('Where your games leave your lines')}</h2>
        <p className="muted loading-line"><span className="spinner" aria-hidden="true" /> {tr('Checking your games against your openings…')}</p>
      </section>
    );
  if (!dv.opp.length && !dv.mine.length && !added.length) return null;
  const rep = (id: string) => REPERTOIRES.find((r) => r.id === id)!;

  const addBranch = async (d: OpponentDeviation) => {
    const key = d.prefix.join(' ');
    setBusy(key);
    setFailed(false);
    const engine = new Engine();
    try {
      const c = new Chess();
      for (const s of d.prefix) c.move(s);
      const a = await engine.analyze(c.fen(), 'depth 16');
      const answer: string[] = [];
      // the answer and a few moves after it; it does not stop in the middle of a trade or after a check (up to two
      // more half-moves), and it ends on a move of yours
      const userColor = REPERTOIRES.find((r) => r.id === d.repId)?.userColor;
      for (const [i, u] of a.pv.entries()) {
        const last = answer[answer.length - 1];
        const unfinished = !!last && (/[x+]/.test(last) || c.turn() === userColor);
        if (i >= ANSWER_PLIES && !(unfinished && i < ANSWER_PLIES + 2)) break;
        try {
          answer.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
        } catch {
          break;
        }
      }
      // never ending on the opponent's move: what is learned is your answer
      while (answer.length > 1 && c.turn() === userColor) {
        c.undo();
        answer.pop();
      }
      if (!answer.length) throw new Error('no move');
      const moves = [...d.prefix, ...answer];
      addCustomLine(d.repId, moves, d.label);
      const shown = movesText(moves).split(' ').slice(-answer.length);
      // an answer that starts with Black's move gets its number too ("3...d5", not "d5")
      if (d.prefix.length % 2 === 1) shown[0] = `${(d.prefix.length + 1) / 2}...${shown[0]}`;
      setAdded((x) => [...x, { repId: d.repId, moves: moves.join(' '), answer: shown.join(' ') }]);
    } catch {
      setFailed(true);
    } finally {
      engine.terminate();
      setBusy(null);
    }
  };

  const practice = (d: UserDeviation) => {
    saveMistake({ fen: d.fen, played: d.played, correct: d.expected[0], source: 'book', repertoire: d.repId, gameUrl: d.lastUrl });
  };

  return (
    <section className="card branches-card">
      <h2>{tr('Where your games leave your lines')}</h2>
      <p className="muted">
        {tr('From your games in the repertoire openings: opponent moves your lines don’t answer, and places where you left the line yourself.')}
      </p>

      {added.length > 0 && (
        <ul className="branch-list">
          {added.map((x) => (
            <li key={x.moves} className="branch-added">
              <span>
                ✓ {tr('Branch added')} · {repName(rep(x.repId))}: <span dir="ltr">{ltr(x.answer)}</span>
              </span>
              <button className="small" onClick={() => onLearn(x.repId, x.moves)}>{tr('Learn it ›')}</button>
            </li>
          ))}
        </ul>
      )}

      {dv.opp.length > 0 && (
        <>
          <h3>{tr('Opponents played a move you have no line for')}</h3>
          <ul className="branch-list">
            {dv.opp.slice(0, SHOW).map((d) => {
              const key = d.prefix.join(' ');
              return (
                <li key={key}>
                  <span>
                    <b>{repName(rep(d.repId))}</b> · <span dir="ltr">{ltr(movesText(d.prefix))}</span>{' '}
                    <span className="muted">· {gamesLabel(d.count)}</span>
                  </span>
                  <button className="small primary" onClick={() => addBranch(d)} disabled={working !== null}>
                    {working === key ? tr('Stockfish is thinking…') : tr('Add a branch')}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted small-print">
            {tr('"Add a branch" adds Stockfish’s answer and two more moves for each side to your repertoire. It shows up in Learn and in training.')}
          </p>
          {(failed || (engineFailed && busy !== null)) && <p className="sync-status warn">{tr('The engine could not analyze the position. Try again.')}</p>}
        </>
      )}

      {dv.mine.length > 0 && (
        <>
          <h3>{tr('Here you left the line')}</h3>
          <ul className="branch-list">
            {dv.mine.slice(0, SHOW).map((d) => {
              const key = `${d.repId}|${d.fen}|${d.played}`;
              // there, and with the line's answer (the engine's entry for this position may ask for another move)
              const done = d.expected.includes(savedMistake({ fen: d.fen, played: d.played, source: 'book', repertoire: d.repId }, queued)?.correct ?? '');
              return (
                <li key={key}>
                  <span>
                    <b>{repName(rep(d.repId))}</b> · <span dir="ltr">{ltr(movesText(d.prefix))}</span> —{' '}
                    {tr(msg`you played ${moveLabel(d.prefix.length, d.played)} instead of ${d.label}`)}{' '}
                    <span className="muted">· {gamesLabel(d.count)}</span>
                  </span>
                  {done ? (
                    <button className="small" onClick={() => onDrill(d.fen)}>{tr('Added — practice ›')}</button>
                  ) : (
                    <button className="small primary" onClick={() => practice(d)}>{tr('Practice', 'verb')}</button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
