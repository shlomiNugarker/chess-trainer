import { tr } from '../i18n';

export type WelcomeAnswer = 'beginner' | 'rules' | 'player';

/**
 * The first visit: do you already play? A beginner goes straight to the first lesson of Basics, someone who knows the
 * rules to the placement test, a player to the openings (the opening picker, as before). Shown in Learn before the
 * picker, while nothing was chosen and nothing done in Basics (Learn.tsx).
 */
export default function Welcome({ onAnswer }: { onAnswer: (a: WelcomeAnswer) => void }) {
  return (
    <div className="card welcome" role="main">
      <h2>{tr('Welcome! Do you already know how to play?')}</h2>
      <button className="welcome-answer primary" onClick={() => onAnswer('beginner')}>
        <strong>🌱 {tr('I’m just starting')}</strong>
        <span>{tr('Learn the pieces and the rules, step by step, with short exercises.')}</span>
      </button>
      <button className="welcome-answer" onClick={() => onAnswer('rules')}>
        <strong>♞ {tr('I know the rules')}</strong>
        <span>{tr('Six quick positions show where to start.')}</span>
      </button>
      <button className="welcome-answer" onClick={() => onAnswer('player')}>
        <strong>📖 {tr('I already play')}</strong>
        <span>{tr('Choose your openings and learn their lines.')}</span>
      </button>
    </div>
  );
}
