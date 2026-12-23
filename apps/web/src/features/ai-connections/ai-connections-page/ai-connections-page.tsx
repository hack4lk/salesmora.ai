'use client';

import { useState } from 'react';
import type { AIConnectionChange, AIConnections } from '@salesmora/contracts';
import { apiRequest, ApiRequestError } from '../../api/api-request';
import { ConnectionPanel } from '../connection-panel/connection-panel';
import { applyConnectionChange, pageTitle } from './ai-connections-page.data';

async function saveChange(change: AIConnectionChange) {
  await apiRequest('/api/ai-connections', {
    method: 'POST',
    body: change,
    failureMessage: 'Couldn’t save AI connections.',
    parse(raw) {
      if (!raw || typeof raw !== 'object' || !('ok' in raw) || raw.ok !== true)
        throw Error('Unexpected response');
    },
  });
}

type PageProps =
  | { state: 'loading' | 'expired' | 'unavailable' }
  | { state: 'error'; retry: () => void }
  | { state: 'ready'; initial: AIConnections; serverUrl?: string; save?: typeof saveChange };

export function AIConnectionsPage(props: PageProps) {
  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="m-0 text-heading font-semibold text-ink sm:text-heading-lg">{pageTitle}</h1>
      {props.state === 'ready' ? (
        <Management key={JSON.stringify([props.initial.workspaceId, props.initial.viewerId])} {...props} />
      ) : (
        <PageNotice {...props} />
      )}
    </div>
  );
}

function PageNotice(props: Exclude<PageProps, { state: 'ready' }>) {
  if (props.state === 'loading') return <p role="status">Loading AI connections…</p>;
  return (
    <div
      role="alert"
      className="grid justify-items-start gap-3 rounded-2xl border border-line bg-paper p-5 text-ink"
    >
      {props.state === 'expired' ? (
        <>
          Your session expired. Sign in to manage AI connections.
          <a className="font-semibold text-primary underline" href="/login">
            Sign in
          </a>
        </>
      ) : props.state === 'error' ? (
        <>
          Couldn’t load AI connections.
          <button
            className="seafoam-action min-h-11 cursor-pointer rounded-xl px-4 font-semibold focus-visible:focus-ring"
            type="button"
            onClick={props.retry}
          >
            Try again
          </button>
        </>
      ) : (
        <>
          Your access or the connection has changed.{' '}
          <a className="font-semibold text-primary underline" href="/home">
            Return to workspace
          </a>
        </>
      )}
    </div>
  );
}

function Management({ initial, serverUrl, save = saveChange }: Extract<PageProps, { state: 'ready' }>) {
  const [source, setSource] = useState(initial);
  const [data, setData] = useState(initial);
  const [denied, setDenied] = useState<'expired' | 'unavailable'>();
  // A server refresh can replace access and connection data for the same viewer.
  if (source !== initial) {
    setSource(initial);
    setData(initial);
    setDenied(undefined);
  }
  if (denied) return <PageNotice state={denied} />;
  return (
    <ConnectionPanel
      data={data}
      serverUrl={serverUrl}
      onChange={async (change) => {
        try {
          await save(change);
          setData((current) => applyConnectionChange(current, change));
        } catch (error) {
          if (error instanceof ApiRequestError) {
            if (error.status === 401) setDenied('expired');
            else if ([403, 404, 423, 428].includes(error.status)) setDenied('unavailable');
          }
          throw error;
        }
      }}
    />
  );
}
