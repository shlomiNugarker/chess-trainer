import { useEffect } from 'react';
import { tr } from '../i18n';
import { count } from '../stats';

export type WelcomeAnswer = 'beginner' | 'rules' | 'player';

/**
 * The first visit: do you already play? A beginner goes straight to the first lesson of Basics, someone who knows the
 * rules to the placement test, a player to the openings (the opening picker, as before). Shown in Learn before the
 * picker, while nothing was chosen and nothing done in Basics (Learn.tsx).
 */
export default function Welcome({ onAnswer }: { onAnswer: (a: WelcomeAnswer) => void }) {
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
    </div>
  );
}
