import { useEffect } from 'react';
import { msg, tr, trKey } from '../i18n';
import { count } from '../stats';
import { useBotRecord } from './botLevel';

// the bot's levels, as its game names them (BotGame.tsx; its code comes only when a game opens)
const LEVEL_NAMES: Record<number, string> = {
  200: trKey('Bot 200 (beginner)'),
  400: trKey('Bot 400'),
  600: trKey('Bot 600'),
  800: trKey('Bot 800'),
  1000: trKey('Bot 1000'),
};

/**
 * Play, for someone who chose no opening (came for Basics, or went straight to the tab): the tab trains an opening, which stopped a beginner at
 * the first move ("You left the line") in an opening never chosen. A question instead, and three answers, each with what
 * it is: the friendly bot of Basics, a normal game, the training (App.tsx decides who sees this; "Another kind of game" in
 * Play's settings brings it back).
 */
export default function PlayChoice({ onBot, onGame, onTraining }: { onBot: () => void; onGame: () => void; onTraining: () => void }) {
  useEffect(() => count('playchoice_shown'), []);
  const record = useBotRecord();
  return (
    <div className="card welcome play-choice" role="main">
      <h2>{tr('What would you like to play?')}</h2>
      <button className="welcome-answer play-option primary" onClick={() => { count('playchoice_bot'); onBot(); }}>
        <strong>🌱 {tr('A friendly bot')}</strong>
        <span>{tr('For beginners: ask for a hint, see what the bot threatens, take back a move.')}</span>
        {record.games > 0 && LEVEL_NAMES[record.level] && <span>{tr(msg`Your level: ${tr(LEVEL_NAMES[record.level])}`)}</span>}
      </button>
      <button className="welcome-answer play-option" onClick={onGame}>
        <strong>♞ {tr('A game against the computer')}</strong>
        <span>{tr('A normal game: you choose the level and your color.')}</span>
      </button>
      <button className="welcome-answer play-option" onClick={() => { count('playchoice_training'); onTraining(); }}>
        <strong>📖 {tr('Opening training')}</strong>
        <span>{tr('Play your openings against the computer: every step off the line is stopped and corrected.')}</span>
      </button>
    </div>
  );
}
