/**
 * "To the start" (⏮) and "To the end" (⏭) of a stepper, drawn: the characters are emoji on iPhones (a blue square)
 * and plain glyphs elsewhere. `flip`: turned around in a right-to-left language, like the arrows beside it.
 */
export default function StepIcon({ to, flip }: { to: 'start' | 'end'; flip?: boolean }) {
  return (
    <svg className={`step-icon${flip ? ' rtl-flip' : ''}`} viewBox="0 0 16 12" width="16" height="12" aria-hidden="true" focusable="false">
      <g fill="currentColor" transform={to === 'start' ? undefined : 'translate(16 0) scale(-1 1)'}>
        <rect x="1" y="1" width="2" height="10" rx="0.5" />
        <path d="M9 1 3.5 6 9 11z M15 1 9.5 6 15 11z" />
      </g>
    </svg>
  );
}
