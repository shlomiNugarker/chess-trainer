import { useEffect, useRef, useState } from 'react';
import { msg, tr, trKey, useLang } from './i18n';

const PIECES: Record<string, string> = {
  wK: trKey('white king'),
  wQ: trKey('white queen'),
  wR: trKey('white rook'),
  wB: trKey('white bishop'),
  wN: trKey('white knight'),
  wP: trKey('white pawn'),
  bK: trKey('black king'),
  bQ: trKey('black queen'),
  bR: trKey('black rook'),
  bB: trKey('black bishop'),
  bN: trKey('black knight'),
  bP: trKey('black pawn'),
};

const TYPE_NAMES: Record<string, string> = {
  K: trKey('king'),
  Q: trKey('queen'),
  R: trKey('rook'),
  B: trKey('bishop'),
  N: trKey('knight'),
  P: trKey('pawn'),
};
const TYPE_ORDER = 'KQRBNP';

/** The pieces of a position in words, by color and kind in a fixed order: "White: rook a1. Black: knight a6, pawn b7." */
export function describePieces(fen: string): string {
  const pieces = [...placement(fen)];
  const side = (c: 'w' | 'b') => {
    const mine = pieces.filter(([, p]) => p[0] === c).sort((x, y) => TYPE_ORDER.indexOf(x[1][1]) - TYPE_ORDER.indexOf(y[1][1]) || x[0].localeCompare(y[0]));
    return `${c === 'w' ? tr('White') : tr('Black')}: ${mine.length ? mine.map(([sq, p]) => `${tr(TYPE_NAMES[p[1]])} ${sq}`).join(', ') : tr('no pieces')}.`;
  };
  return `${side('w')} ${side('b')}`;
}

/** One row or column of the board in words: only what stands on it ("Row 4: d4, white rook."). */
function describeLine(fen: string, line: string): string {
  const pieces = placement(fen);
  const squares = /\d/.test(line) ? [...'abcdefgh'].map((f) => f + line) : [1, 2, 3, 4, 5, 6, 7, 8].map((r) => line + r);
  const filled = squares.filter((sq) => pieces.has(sq)).map((sq) => `${sq}, ${tr(PIECES[pieces.get(sq)!])}`);
  const name = /\d/.test(line) ? tr(msg`Row ${line}`) : tr(msg`Column ${line}`);
  return `${name}: ${filled.length ? filled.join('; ') : tr('empty')}.`;
}

/** Placement of a FEN as square -> piece code ("e4" -> "wN"). */
function placement(fen: string): Map<string, string> {
  const out = new Map<string, string>();
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch);
        else {
          out.set(`${'abcdefgh'[f]}${8 - r}`, `${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toUpperCase()}`);
          f++;
        }
      }
    });
  return out;
}

/**
 * The board for screen readers and the keyboard, beside a react-chessboard with options.id = `id`: every square is a
 * button named by its square and piece ("e4, white knight"); one Tab reaches the board, the arrows move between the
 * squares (as they are shown: also when the board is turned), and Enter or Space taps a square, which is how a move is
 * made by clicking (useClickToMove); the piece picked is named so ("e2, white pawn, selected") and Escape puts it down.
 * The pieces' own drag handles leave the Tab order. The last move is announced, and a hint (the board shows it as an
 * arrow or a marked square, which a screen reader does not see).
 */
export function BoardA11y({ id, fen, lastMove, label, selected, onCancel, hint, marks, reading, keys }: {
  id: string;
  fen: string;
  lastMove?: string;
  label?: string;
  selected?: string | null; // the square picked by a tap or Enter (useClickToMove)
  onCancel?: () => void; // puts it down (Escape)
  hint?: string; // a hint shown on the board (an arrow, a marked square), said in words
  marks?: Record<string, string>; // what else a square shows, in words ("star"), said after its piece
  reading?: boolean; // keys that read the board aloud: P the pieces, Shift+1-8 a row, Shift+A-H a column (Basics)
  keys?: Record<string, () => string>; // more keys of the screen, said the same way ('s': the stars left)
}) {
  const screenKeys = useRef(keys);
  useEffect(() => {
    screenKeys.current = keys;
  });
  // what a reading key said: shown in the live region until the position or the hint changes
  const [spoken, setSpoken] = useState<{ text: string; fen: string; hint?: string } | null>(null);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });
  const lang = useLang();
  const focused = useRef<string | null>(null); // the square that keeps the Tab stop
  const byKeyboard = useRef(false); // the square in focus got it from Tab, the arrows or a screen reader — not a click or a tap
  const pointedAt = useRef(-Infinity); // the last click or tap on the board (a tap gives the focus only when the finger lifts)

  useEffect(() => {
    const board = document.getElementById(`${id}-board`);
    if (!board) return;
    const pieces = placement(fen);
    const squares = () => [...board.querySelectorAll<HTMLElement>('[data-square]')];
    const set = (el: Element, name: string, value: string) => el.getAttribute(name) !== value && el.setAttribute(name, value);
    const apply = () => {
      set(board, 'role', 'group');
      set(board, 'aria-label', label ?? tr('Chess board'));
      const all = squares();
      const stop = all.find((s) => s.dataset.square === focused.current) ?? all[0];
      for (const sq of all) {
        const piece = pieces.get(sq.dataset.square!);
        set(sq, 'role', 'button');
        set(sq, 'tabindex', sq === stop ? '0' : '-1');
        set(sq, 'aria-label', `${sq.dataset.square}, ${piece ? tr(PIECES[piece]) : tr('empty')}${marks?.[sq.dataset.square!] ? `, ${marks[sq.dataset.square!]}` : ''}${sq.dataset.square === selected ? `, ${tr('selected')}` : ''}`);
        // the drag handle of the piece: not a control inside the square's button (no role, no Tab stop), and not read
        for (const h of sq.querySelectorAll('[aria-roledescription]')) {
          if (h.hasAttribute('role')) h.removeAttribute('role');
          if (h.hasAttribute('tabindex')) h.removeAttribute('tabindex');
          set(h, 'aria-hidden', 'true');
        }
      }
      // the drag library's own announcements ("Picked up draggable item e2"), in English and "assertive": silent; the
      // move is announced below, in the app's language
      for (const r of document.querySelectorAll('[id^="DndLiveRegion-"]')) set(r, 'aria-live', 'off');
    };
    apply();
    const watch = new MutationObserver(apply); // the board renders its squares again after a move or a drag
    watch.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'tabindex', 'aria-hidden'] });

    const onKey = (e: KeyboardEvent) => {
      const sq = (e.target as HTMLElement).closest<HTMLElement>('[data-square]');
      if (sq && reading && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        const text = e.shiftKey && /^Digit[1-8]$/.test(e.code)
          ? describeLine(fen, e.code.slice(5))
          : e.shiftKey && /^Key[A-H]$/.test(e.code)
            ? describeLine(fen, e.code.slice(3).toLowerCase())
            : !e.shiftKey && k === 'p'
              ? describePieces(fen)
              : !e.shiftKey && screenKeys.current?.[k]
                ? screenKeys.current[k]()
                : null;
        if (text) {
          e.preventDefault();
          e.stopPropagation();
          // the same words twice are still said again (a live region speaks only when its text changes)
          setSpoken((s) => ({ text: s?.text === text ? `${text}\u200b` : text, fen, hint }));
          return;
        }
      }
      // a square focused by a click or a tap: the keys stay the screen's (the arrows step through the moves). Known
      // from the pointer when the focus came: a key pressed on a clicked square makes it :focus-visible at once
      if (!sq || !byKeyboard.current) return;
      const all = squares();
      const i = all.indexOf(sq);
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
      if (step !== undefined) {
        e.preventDefault();
        e.stopPropagation(); // not the move stepper of the screen
        const next = i + step;
        if (next < 0 || next >= all.length || (Math.abs(step) === 1 && Math.floor(next / 8) !== Math.floor(i / 8))) return;
        focused.current = all[next].dataset.square!;
        apply();
        all[next].focus();
      } else if (e.key === 'Escape' && selected && cancel.current) {
        e.preventDefault();
        e.stopPropagation(); // the piece is put down; the screen does not close
        cancel.current();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        focused.current = sq.dataset.square!;
        sq.click();
      }
    };
    const onFocus = (e: FocusEvent) => {
      const sq = (e.target as HTMLElement).closest<HTMLElement>('[data-square]');
      if (!sq) return;
      focused.current = sq.dataset.square!;
      byKeyboard.current = performance.now() - pointedAt.current > 1500;
    };
    const onPointer = () => (pointedAt.current = performance.now());
    board.addEventListener('keydown', onKey);
    board.addEventListener('focusin', onFocus);
    board.addEventListener('pointerdown', onPointer, true);
    return () => {
      watch.disconnect();
      board.removeEventListener('keydown', onKey);
      board.removeEventListener('focusin', onFocus);
      board.removeEventListener('pointerdown', onPointer, true);
    };
  }, [id, fen, label, lang, selected, marks, reading, hint]);

  return (
    <div className="sr-only" aria-live="polite">
      {spoken && spoken.fen === fen && spoken.hint === hint ? spoken.text : hint || (lastMove ? tr(msg`Last move: ${lastMove}`) : '')}
    </div>
  );
}
