'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { analyticsAllowedOrigin, queueAnalyticsEvent, takePendingAnalyticsEvents } from './analytics-events';
import { analyticsPath } from './analytics-paths';
import { analyticsMeasurementId } from './analytics-config';

const subscribe = () => () => {};
const serverDisabled = () => false;

function AnalyticsFrame({ path }: { path: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const previousPath = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow &&
        event.data?.type === 'analytics-ready') setReady(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!ready || !frame.current?.contentWindow || previousPath.current === path) return;
    const target = frame.current.contentWindow;
    previousPath.current = path;
    target.postMessage({ type: 'event', name: 'page_view', path }, window.location.origin);
    for (const event of takePendingAnalyticsEvents()) {
      target.postMessage({ type: 'event', name: event.name, path: event.path ?? path }, window.location.origin);
    }
  }, [path, ready]);

  return <iframe ref={frame} title="Analytics" hidden tabIndex={-1}
    sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src="/analytics-frame"
    onLoad={() => {
      frame.current?.contentWindow?.postMessage({ type: 'init', measurementId: analyticsMeasurementId }, window.location.origin);
    }} />;
}

export function Analytics() {
  const pathname = usePathname();
  const path = pathname ? analyticsPath(pathname) : null;
  const enabled = useSyncExternalStore(subscribe, analyticsAllowedOrigin, serverDisabled);

  useEffect(() => {
    if (!enabled || !path) return;
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target && link.target !== '_self') return;
      const destination = new URL(link.href, window.location.origin);
      if (destination.origin === window.location.origin && destination.pathname === '/register') queueAnalyticsEvent('create_account_click');
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [enabled, path]);

  return enabled && path ? <AnalyticsFrame path={path} /> : null;
}
