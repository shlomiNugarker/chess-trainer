import { useEffect, useRef } from 'react';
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
export function BoardA11y({ id, fen, lastMove, label, selected, onCancel, hint, marks }: {
  id: string;
  fen: string;
  lastMove?: string;
  label?: string;
  selected?: string | null; // the square picked by a tap or Enter (useClickToMove)
  onCancel?: () => void; // puts it down (Escape)
  hint?: string; // a hint shown on the board (an arrow, a marked square), said in words
  marks?: Record<string, string>; // what else a square shows, in words ("star"), said after its piece
}) {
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
  }, [id, fen, label, lang, selected, marks]);

  return (
    <div className="sr-only" aria-live="polite">
      {hint || (lastMove ? tr(msg`Last move: ${lastMove}`) : '')}
    </div>
  );
}
