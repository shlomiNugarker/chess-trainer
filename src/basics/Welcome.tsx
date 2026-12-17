import { useEffect, type CSSProperties } from 'react';
import { defaultPieces } from 'react-chessboard';
import { LAST_MOVE } from '../chessUtils';
import { tr } from '../i18n';
import { count } from '../stats';
import { readStored } from '../storage';
import { WELCOME_PUZZLE } from './welcomePuzzle';

export type WelcomeAnswer = 'beginner' | 'rules' | 'player';

const at = (file: number, row: number): CSSProperties => ({ left: `${file * 12.5}%`, top: `${row * 12.5}%` });

/** A small picture of a position, White below: decoration, with nothing in it to tap or to reach by the keyboard. */
function BoardPicture({ fen, last }: { fen: string; last: string[] }) {
  return (
    <span className="board-picture" dir="ltr" translate="no" aria-hidden>
      {last.map((s) => <i key={s} style={{ ...at(s.charCodeAt(0) - 97, 8 - Number(s[1])), background: LAST_MOVE }} />)}
      {fen.split(' ')[0].split('/').flatMap((rank, row) =>
        [...rank.replace(/\d/g, (n) => '.'.repeat(Number(n)))].map((c, file) => {
          if (c === '.') return null;
          const piece = c === c.toUpperCase() ? `w${c}` : `b${c.toUpperCase()}`;
          return <b key={`${file}${row}`} data-pictured={`${'abcdefgh'[file]}${8 - row}${piece}`} style={at(file, row)}>{defaultPieces[piece]()}</b>;
        }),
      )}
    </span>
  );
}

/**
 * The first visit: do you already play? A beginner goes straight to the first lesson of Basics, someone who knows the
 * rules to the placement test, a player to the openings (the opening picker, as before). Shown in Learn before the
 * picker, while nothing was chosen and nothing done in Basics (Learn.tsx).
 * Under the answers, a puzzle to solve at once, for who came to look: until any puzzle was played (the question comes
 * back with Learn after it, and the same puzzle again would be stale).
 */
export default function Welcome({ onAnswer, onPuzzle }: { onAnswer: (a: WelcomeAnswer) => void; onPuzzle?: (id: string) => void }) {
  // seen: after as long as a visit takes to count (stats.ts), so a page closed at once still counts as no visit
  useEffect(() => {
    const t = setTimeout(() => count('welcome_seen'), 5000);
    return () => clearTimeout(t);
  }, []);
  const answer = (a: WelcomeAnswer) => {
    count('welcome_seen'); // answered sooner (once per device: the timer does not count it again)
    count(`welcome_${a}`);
    onAnswer(a);
  };
  const offerPuzzle = !!onPuzzle && !((readStored<{ played?: number }>('puzzles', {}).played ?? 0) > 0);
  return (
    <div className="card welcome" role="main">
      {/* on a phone there is no top bar: the app's name, for who just opened it from a link (the h1 says it to a screen reader) */}
      <div className="welcome-brand" aria-hidden>
        <img src="/favicon.svg" alt="" width={34} height={34} />
        <span>{tr('Chess Trainer')}</span>
      </div>
      <h2>{tr('Welcome! Do you already know how to play?')}</h2>
      <button className="welcome-answer primary" onClick={() => answer('beginner')}>
        <strong>🌱 {tr('I’m just starting')}</strong>
        <span>{tr('Learn the pieces and the rules, step by step, with short exercises.')}</span>
      </button>
      <button className="welcome-answer" onClick={() => answer('rules')}>
        <strong>♞ {tr('I know the rules')}</strong>
        <span>{tr('Six quick positions show where to start.')}</span>
      </button>
      <button className="welcome-answer" onClick={() => answer('player')}>
        <strong>📖 {tr('I already play')}</strong>
        <span>{tr('Choose your openings and learn their lines.')}</span>
      </button>
      {offerPuzzle && (
        <button className="welcome-puzzle" onClick={() => { count('welcome_seen'); onPuzzle(WELCOME_PUZZLE.id); }}>
          <span className="welcome-puzzle-words">
            <strong>🧩 {tr('Or solve a puzzle')}</strong>
            <span>{tr('White to move: mate in one. Can you find it?')}</span>
          </span>
          <BoardPicture fen={WELCOME_PUZZLE.fen} last={WELCOME_PUZZLE.last} />
        </button>
      )}
    </div>
  );
}
