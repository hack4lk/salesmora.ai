'use client';

import { useState } from 'react';
import { intersectAICustomerManagementGrants, intersectAIModuleGrants } from '@salesmora/contracts';
import { AIConsent, type AIConsentProps } from '../ai-consent/ai-consent';
import { aiConsentData } from '../ai-consent/ai-consent.data';

export type ReviewProps = {
  flow: string;
  account: string;
  application: AIConsentProps['application'];
  review?: Pick<AIConsentProps, 'workspaceId' | 'workspaceName' | 'role' | 'grants'>;
  onDecision?: AIConsentProps['onDecision'];
};

export function ConnectionReview({ flow, account, application, review, onDecision }: ReviewProps) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!review)
    return (
      <section className="grid w-full max-w-lg gap-4 rounded-2xl border border-line bg-paper p-6 text-ink">
        <p className="m-0 text-sm font-semibold text-muted">{aiConsentData.apps[application]}</p>
        <h1 className="m-0 text-2xl font-semibold">Connection unavailable</h1>
        <p className="m-0 wrap-anywhere text-sm text-muted">{account}</p>
        <p role="alert" className="m-0 text-sm leading-6">
          This app can’t connect right now. Ask an owner or admin to check your AI access, plan and available
          connections.
        </p>
        <a className="text-sm font-semibold text-primary underline" href="/ai-connections">
          Back to AI Connections
        </a>
      </section>
    );

  async function submit(decision: Parameters<AIConsentProps['onDecision']>[0]) {
    if (pending || !review) return;
    if (onDecision) return onDecision(decision);
    setPending(true);
    try {
      const response = await fetch('/ai-connections/decision', {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flow, workspaceId: review.workspaceId, decision,
          customerGrants: intersectAICustomerManagementGrants(review.grants),
          moduleGrants: intersectAIModuleGrants(review.grants),
        }),
      });
      if (!response.ok) throw Error('Unavailable');
      const result = await response.json();
      window.location.replace(result.url);
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <div className="grid w-full max-w-lg gap-3">
      {failed && (
        <p className="m-0 text-sm text-error" role="alert">
          Couldn’t complete the request. Check your access and available connections, then start again in{' '}
          {aiConsentData.apps[application]}.
        </p>
      )}
      <AIConsent
        requestId={flow}
        application={application}
        account={account}
        {...review}
        pending={pending}
        onDecision={submit}
      />
    </div>
  );
}
