import { setTimeout as delay } from 'node:timers/promises';

export function healthcheckUrl(value: string, errorMessage: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(errorMessage);
  }
  if (
    url.protocol !== 'https:' ||
    !['hc-ping.com', 'hchk.io'].includes(url.hostname) ||
    url.port || url.username || url.password || url.search || url.hash ||
    !/^\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/?$/i.test(url.pathname)
  ) throw new Error(errorMessage);
  return url;
}

export async function sendHealthcheckHeartbeat(url: URL): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // Retry without logging the secret URL or request error.
    }
    if (attempt < 2) await delay((attempt + 1) * 1000);
  }
  throw new Error('Healthcheck heartbeat failed');
}
