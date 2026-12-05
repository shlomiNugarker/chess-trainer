// The titles of the lessons a mistake can link to (a moment of a game against the bot): small, so that My mistakes
// names the lesson without loading the lessons themselves (lessons.ts takes its titles from here).

import { trKey } from '../i18n.ts';

export const LINKED_TITLES: Record<string, string> = {
  b1: trKey('Is it safe?'),
  b2: trKey('Piece values and trades'),
  b4: trKey('Checks, captures, threats'),
  b5: trKey('Back-rank mate and mate in two'),
  b6: trKey('Defending against threats'),
  b7: trKey('Double attack'),
  b8: trKey('The knight fork'),
  b9: trKey('Pins and skewers'),
};
