import { useEffect, useState } from 'react';
import { tr } from './i18n';

/** A screen's code on its way: nothing for a moment (a fast phone sees no flicker), then a quiet word that it is coming. */
export default function Loading() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(id);
  }, []);
  return late ? <p className="muted loading-line screen-loading" role="status"><span className="spinner" aria-hidden /> {tr('Loading…')}</p> : null;
}
