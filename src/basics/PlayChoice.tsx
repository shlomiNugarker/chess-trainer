import { useEffect } from 'react';
import { tr } from '../i18n';
import { count } from '../stats';

/**
 * Play, for someone who chose no opening (came for Basics, or went straight to the tab): the tab trains an opening, which stopped a beginner at
 * the first move ("You left the line") in an opening never chosen. The friendly bot of Basics is offered instead, and
 * the training beside it (App.tsx decides who sees this).
 */
export default function PlayChoice({ onBot, onTraining }: { onBot: () => void; onTraining: () => void }) {
  useEffect(() => count('playchoice_shown'), []);
  return (
    <div className="card welcome play-choice" role="main">
      <h2>{tr('Want to play?')}</h2>
      <p>{tr('A whole game against a friendly bot. Stuck? Ask for a hint, see what the bot threatens, or take back a move.')}</p>
      <button className="primary" onClick={() => { count('playchoice_bot'); onBot(); }}>♟ {tr('Play a game against the bot')}</button>
      <button onClick={() => { count('playchoice_training'); onTraining(); }}>{tr('Opening training')}</button>
    </div>
  );
}
