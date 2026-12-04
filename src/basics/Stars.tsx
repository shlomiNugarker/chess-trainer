import { msg, tr } from '../i18n';

/** Three stars, the ones earned in gold and the others grey (an empty outline was too close to a full star). */
export function Stars({ n, label }: { n: number; label?: string }) {
  return (
    <span className="stars" role="img" aria-label={label ?? tr(msg`${n} stars of 3`)}>
      <span className="stars-on">{'★'.repeat(n)}</span>
      <span className="stars-off">{'★'.repeat(3 - n)}</span>
    </span>
  );
}
