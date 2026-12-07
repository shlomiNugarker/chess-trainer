import { useEffect, useState } from 'react';
import { ENGINE_STATUS } from './engine';

// the last word of any engine (from the start of the app): a screen opened after an engine failed knows it at once,
// instead of "thinking" until its own engine fails too, half a minute later
let lastFailed = false;
if (typeof window !== 'undefined') window.addEventListener(ENGINE_STATUS, (e) => (lastFailed = !(e as CustomEvent<boolean>).detail));

/** The engine did not start (no connection, a file that did not come): true until one starts after all. */
export function useEngineFailed(): boolean {
  const [failed, setFailed] = useState(lastFailed);
  useEffect(() => {
    const onStatus = (e: Event) => setFailed(!(e as CustomEvent<boolean>).detail);
    window.addEventListener(ENGINE_STATUS, onStatus);
    return () => window.removeEventListener(ENGINE_STATUS, onStatus);
  }, []);
  return failed;
}
