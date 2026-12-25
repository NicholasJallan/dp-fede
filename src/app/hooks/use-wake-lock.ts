// DP Assistant — Écran maintenu allumé pendant le suivi : la tablette posée sur
// le pont ne se verrouille pas tant qu'une palanquée est attendue.

import { errorMessage } from '../../api/errors.ts';
import { useEffect } from 'react';

/** @param {boolean} active */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return undefined;
    /** @type {WakeLockSentinel|null} */
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (released) await next.release();
        else lock = next;
      } catch (err) {
        // Refus du système (batterie faible) : le suivi continue sans.
        console.warn('[DP] écran non maintenu allumé :', errorMessage(err));
      }
    };
    // Le système libère le verrou quand l'application passe en arrière-plan.
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
