/**
 * The tab bar's icons, drawn in one style (24x24, one line weight, the text's color): the emoji and signs that were there
 * looked different on every phone, and three of the five could not take the color of the tab chosen. The shapes that
 * close (`fill`) are tinted in the chosen tab (App.css).
 */
const SHAPES = {
  // an open book
  learn: <path d="M12 6.5C10 5 7 4.5 3 4.8v13.4c4-.3 7 .2 9 1.7 2-1.5 5-2 9-1.7V4.8c-4-.3-7 .2-9 1.7Zm0 0v13.4" />,
  // a pawn
  play: <path d="M12 3.2a3.6 3.6 0 0 1 2.3 6.4h1.4v2.2h-1.9c.2 2.7 1.2 4.5 3.2 5.9H7c2-1.4 3-3.2 3.2-5.9H8.3V9.6h1.4A3.6 3.6 0 0 1 12 3.2ZM5.8 17.7h12.4v3H5.8Z" />,
  // a piece of a puzzle: a knob above and at the side, a hole at the other
  drill: <path d="M4.5 8h4.3a2.7 2.7 0 1 1 5.2 0h4v4.3a2.7 2.7 0 1 1 0 5.2v3.3H4.5v-3.7a2.6 2.6 0 1 0 0-5Z" />,
  // a game's score sheet
  review: <><rect x="5" y="3.2" width="14" height="17.6" rx="2.2" /><path d="M8.5 8h2.5M13.5 8h2M8.5 12h2.5M13.5 12h2M8.5 16h2.5" /></>,
  // a person
  account: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.3c.5-4 3.5-6.1 7.5-6.1s7 2.1 7.5 6.1Z" /></>,
};

export default function TabIcon({ of }: { of: keyof typeof SHAPES }) {
  return (
    <svg className="tab-svg" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {SHAPES[of]}
    </svg>
  );
}
