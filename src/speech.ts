// Reading aloud (Basics, for children who do not read well yet): a 🔊 button, never by itself (a screen reader has a
// voice of its own, and two voices at once help nobody). Offered only when the device has a voice in the app's
// language. Moves and squares are said in words ("knight to f3"), not as "Nf3" (spoken() makes the text to say;
// scripts/check-moments.ts checks it).

import { useEffect, useState } from 'react';
import { getLang, tr, trKey, useLang, type Lang } from './i18n.ts';

const SPEAK_LANG: Record<Lang, string[]> = { he: ['he', 'iw'], en: ['en'], es: ['es'] }; // old Android: iw

/** The best voice for a language: one on the device first (it works offline). */
function voiceFor(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const ok = speechSynthesis.getVoices().filter((v) => SPEAK_LANG[lang].some((p) => v.lang.toLowerCase().startsWith(p)));
  return ok.find((v) => v.localService) ?? ok[0] ?? null;
}

/** Is there a voice for the app's language (it follows a change of language, and the voices arriving late)? */
export function useCanSpeak(): boolean {
  const lang = useLang();
  const [can, setCan] = useState(() => !!voiceFor(lang));
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const check = () => setCan(!!voiceFor(lang));
    check();
    speechSynthesis.addEventListener('voiceschanged', check);
    return () => speechSynthesis.removeEventListener('voiceschanged', check);
  }, [lang]);
  return can;
}

const PIECES: Record<string, string> = { P: trKey('pawn'), K: trKey('king'), Q: trKey('queen'), R: trKey('rook'), B: trKey('bishop'), N: trKey('knight') };
// said around a move: "knight to f 3", "pawn takes on d 5"
const TO = trKey('{0} to {1}');
const TAKES = trKey('{0} takes on {1}');
const PROMOTES = trKey('{0}, and it becomes a {1}');
const CHECK = trKey('{0}, check');
const CASTLE = trKey('castles');
const CASTLE_LONG = trKey('castles long');
const OF = trKey('{0} of {1}'); // "exercise 1/8" said as "1 of 8"
// the letters of the board as they are said (a Hebrew voice reads "f" badly)
const FILE_NAMES: Record<string, string> = {
  a: trKey('a'), b: trKey('b'), c: trKey('c'), d: trKey('d'),
  e: trKey('e'), f: trKey('f'), g: trKey('g'), h: trKey('h'),
};

/** The text as it is said (in the app's language): moves (SAN) and squares in words, without the print marks. */
export function spoken(text: string): string {
  const square = (s: string) => `${tr(FILE_NAMES[s[0]])} ${s[1]}`;
  const marks = /[\u2066-\u2069\u200e\u200f]/g; // the isolates around a move or a square, and the direction marks
  return text
    .replace(marks, '')
    .replace(/\bO-O-O\b[+#]?/g, () => tr(CASTLE_LONG))
    .replace(/\bO-O\b[+#]?/g, () => tr(CASTLE))
    .replace(/\b([KQRBN])?([a-h][1-8]?)?(x)?([a-h][1-8])(=([QRBN]))?([+#])?(?!\w)/g, (_all, piece, _from, x, to, _p, promo, mark) => {
      if (!piece && !x && !promo && !mark) return square(to); // a square alone ("e4" as a pawn move reads the same)
      let out = tr({ key: x ? TAKES : TO, values: [tr(PIECES[piece ?? 'P']), square(to)] });
      if (promo) out = tr({ key: PROMOTES, values: [out, tr(PIECES[promo])] });
      if (mark === '+') out = tr({ key: CHECK, values: [out] }); // a mate: the sentence around it says so
      return out;
    })
    .replace(/\b(\d+)\/(\d+)\b/g, (_all, n, of) => tr({ key: OF, values: [n, of] }))
    // a column alone ("column e"), in Hebrew only (in English or Spanish "a" and "e" are words)
    .replace(/(^|[^A-Za-z])([a-h])(?![A-Za-z0-9])/g, (all, before, f) => (getLang() === 'he' ? before + tr(FILE_NAMES[f]) : all))
    .replace(marks, ''); // and those the sentences above put back
}

/** Says the text in the app's language (what was being said stops). */
export function speak(text: string) {
  if (typeof speechSynthesis === 'undefined') return;
  const lang = getLang();
  const voice = voiceFor(lang);
  if (!voice) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(spoken(text));
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

export const stopSpeaking = () => {
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
};

export const isSpeaking = () => typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
