'use client';

import { useEffect } from 'react';
import { legalGateExempt } from '../../../server/auth/legal-gate-paths';

export function LegalGateWatcher() {
  useEffect(() => {
    let active = true;
    let running = false;
    const controller = new AbortController();
    async function check() {
      if (running || document.visibilityState !== 'visible' || legalGateExempt(window.location.pathname, 'GET')) return;
      running = true;
      try {
        const response = await fetch('/api/legal/status', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (response.status === 401) return;
        if (!response.ok) throw Error('Legal status unavailable');
        const result: unknown = await response.json();
        if (typeof result !== 'object' || result === null || !('required' in result) || typeof result.required !== 'boolean')
          throw Error('Invalid legal status');
        if (active && result.required && !legalGateExempt(window.location.pathname, 'GET'))
          window.location.replace('/legal-acceptance');
      } catch (error) {
        if (!controller.signal.aborted) console.error('Legal status could not be checked.', error instanceof Error ? error.name : 'UnknownError');
      } finally {
        running = false;
      }
    }
    const timer = setInterval(() => void check(), 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    void check();
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return null;
}
