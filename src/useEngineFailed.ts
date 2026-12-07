import { useEffect, useState } from 'react';
import { ENGINE_STATUS } from './engine';

/** The engine did not start (no connection, a file that did not come): true until one starts after all. */
export function useEngineFailed(): boolean {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const onStatus = (e: Event) => setFailed(!(e as CustomEvent<boolean>).detail);
    window.addEventListener(ENGINE_STATUS, onStatus);
    return () => window.removeEventListener(ENGINE_STATUS, onStatus);
  }, []);
  return failed;
}
