// A fact (facts.ts) said in one sentence: what happened, why, and (after a second mistake) what to do instead.
// A sentence about a piece is translated with the piece as its context ('|q'), for the languages whose words agree
// with it (Hebrew: the queen is feminine; Spanish: the rook and the queen); the others use the text without one.

import { msg, tr } from '../i18n.ts';
import type { EngineFact } from './engineFacts.ts';
import { PIECE_NAMES } from './rules.ts';

const name = (piece: string) => tr(PIECE_NAMES[piece]);

/** A move in words ("Qxh7#": "the queen to h7"): nothing in the lessons says what Q, x or # are. */
export function moveWords(san: string): string {
  if (san.startsWith('O-O')) return tr('castling');
  const to = san.match(/([a-h][1-8])(=[QRBN])?[+#]?$/)?.[1];
  if (!to) return san;
  const piece = /^[KQRBN]/.test(san) ? san[0].toLowerCase() : 'p';
  return tr(msg`the ${name(piece)} to ${to}`, piece);
}

/**
 * The sentence of a fact. `fix`: add what to do instead (said after a second mistake, not the first). `ask`: before the
 * move is made (the bot's "Sure?"): what it would lose, not what it lost.
 */
export function explain(f: EngineFact, { fix = false, ask = false } = {}): string {
  switch (f.kind) {
    case 'mateAllowed':
      return tr(msg`After this move, ${moveWords(f.move)} is checkmate. Look at your opponent's checks before you move.`);
    case 'mateMissed':
      return tr(msg`You had checkmate: ${moveWords(f.move)}.`);
    case 'badTrade':
      if (ask) return tr(msg`The ${name(f.got)} on ${f.on} is protected: you would give a ${name(f.gave)} for a ${name(f.got)}.`, f.got);
      return tr(msg`That capture loses: the ${name(f.got)} on ${f.on} was protected, so you give a ${name(f.gave)} for a ${name(f.got)}.`, f.got);
    case 'hangsMoved':
    case 'leftHanging': {
      // protected, and lost all the same (a pawn takes a knight): another protector is no help
      if (f.guarded) {
        const said = tr(msg`Your ${name(f.piece)} on ${f.square} can be taken by the ${name(f.by.piece)} on ${f.by.square}, and taking back does not make up for it.`, f.piece);
        return fix ? `${said} ${tr('Move it to a square no piece attacks.', f.piece)}` : said;
      }
      const said = f.kind === 'hangsMoved'
        ? tr(msg`Your ${name(f.piece)} on ${f.square} can be taken: the ${name(f.by.piece)} on ${f.by.square} attacks it, and nothing protects it.`, f.piece)
        : tr(msg`Your ${name(f.piece)} on ${f.square} is left unprotected: the ${name(f.by.piece)} on ${f.by.square} can take it.`, f.piece);
      return fix ? `${said} ${tr('Move it to a square no piece attacks, or protect it.', f.piece)}` : said;
    }
    case 'forkAllowed':
      return tr(msg`Now ${moveWords(f.move)} attacks your ${name(f.targets[0].piece)} and your ${name(f.targets[1].piece)} at once.`);
    case 'skewerAllowed':
      return tr(msg`Now ${moveWords(f.move)} attacks your ${name(f.front.piece)}; when it steps aside, your ${name(f.behind.piece)} behind it is lost.`, f.front.piece);
    case 'pinAllowed':
      return tr(msg`Now ${moveWords(f.move)} pins your ${name(f.pinned.piece)} to your king: it cannot move away, and it can be taken.`, f.pinned.piece);
    case 'freeMissed':
      return f.free
        ? tr(msg`You could have taken the ${name(f.piece)} on ${f.square} for free.`)
        : tr(msg`You could have won material by taking the ${name(f.piece)} on ${f.square}.`);
    case 'threatIgnored':
      return tr(msg`There was a threat, and now it happens: ${moveWords(f.move)}. Before you move, ask what your opponent wants.`);
    case 'mateSoon':
      return tr(msg`Now your opponent has checkmate in ${f.moves} moves. Look at their checks before you move.`);
    case 'losesMaterial':
      return f.pawns === 1
        ? tr(msg`This move loses about a pawn. Better was ${moveWords(f.better)}.`)
        : tr(msg`This move loses about ${f.pawns} pawns. Better was ${moveWords(f.better)}.`);
  }
}
