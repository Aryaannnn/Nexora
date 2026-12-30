import { useEffect } from 'react';

/**
 * Keeps the screen of a phone on. Without this it turns itself off while Nexora thinks,
 * and a dark screen ends the conversation.
 */
export function useScreenOn(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let isOver = false;
    async function keepOn() {
      if (document.hidden) return;
      try {
        // Older browsers do not know it.
        const next = await navigator.wakeLock?.request('screen');
        if (isOver) await next?.release();
        else lock = next;
      } catch {
        // For example, the battery is nearly empty.
      }
    }
    void keepOn();
    // The browser lets go of it whenever the page is hidden.
    document.addEventListener('visibilitychange', keepOn);
    return () => {
      isOver = true;
      document.removeEventListener('visibilitychange', keepOn);
      void lock?.release().catch(() => {});
    };
  }, []);
}
