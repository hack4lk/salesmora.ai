'use client';

import { LegalAcceptancePage } from './legal-acceptance-page';
import type { LegalAcceptanceDialogProps } from '../legal-acceptance-dialog/legal-acceptance-dialog';

type Props = Omit<LegalAcceptanceDialogProps, 'onAccept' | 'onSignOut'>;

export function LegalAcceptanceRoute(props: Props) {
  return <LegalAcceptancePage {...props} onAccept={async documents => {
    const response = await fetch('/api/legal/acceptance', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...documents, agreed: true }),
    });
    if (response.status === 409) return { ok: false, message: 'The documents have changed. Reload this page to review them.' };
    if (!response.ok) return { ok: false };
    window.location.assign('/setup');
    return { ok: true };
  }} onSignOut={async () => {
    const response = await fetch('/api/auth/sign-out', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    if (!response.ok) throw Error('Sign out failed');
    window.location.replace('/login');
  }}/>;
}
