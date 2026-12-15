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
 * the first move ("You left the line") in an opening never chosen. The friendly bot of Basics is offered instead, and
 * the training beside it (App.tsx decides who sees this): two options, each with what it is.
 */
export default function PlayChoice({ onBot, onTraining }: { onBot: () => void; onTraining: () => void }) {
  useEffect(() => count('playchoice_shown'), []);
  const record = useBotRecord();
  return (
    <div className="play-choice" role="main">
      <div className="card play-option">
        <h2>♟ {tr('Play against the bot')}</h2>
        <p>{tr('A whole game against a friendly bot. Stuck? Ask for a hint, see what the bot threatens, or take back a move.')}</p>
        <button className="primary" onClick={() => { count('playchoice_bot'); onBot(); }}>♟ {tr('Play a game against the bot')}</button>
        {record.games > 0 && LEVEL_NAMES[record.level] && <p className="muted play-option-level">{tr(msg`Your level: ${tr(LEVEL_NAMES[record.level])}`)}</p>}
      </div>
      <div className="card play-option">
        <h2>📖 {tr('Opening training')}</h2>
        <p>{tr('Play your openings against the computer: every step off the line is stopped and corrected.')}</p>
        <button onClick={() => { count('playchoice_training'); onTraining(); }}>{tr('Start the training')}</button>
      </div>
    </div>
  );
}
