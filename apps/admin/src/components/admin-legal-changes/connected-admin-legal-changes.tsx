'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  adminLegalCancellationResultSchema, adminLegalConfirmationResultSchema, adminLegalScheduleResultSchema,
  adminPlatformSettingsStartSchema, adminPlatformSettingsVerifiedSchema,
} from '@salesmora/contracts';
import { getAdminPasskeyResponse } from '../admin-sign-in/admin-sign-in';
import { AdminLegalChanges, type AdminLegalChangesProps, type LegalChangeAction } from './admin-legal-changes';

type Props = Omit<AdminLegalChangesProps, 'onStartVerification' | 'onVerifyAndCommit'>;
type ActionKind = LegalChangeAction['kind'];

export async function requestLegalChange(body: unknown) {
  let response: Response;
  try {
    response = await fetch('/api/admin/legal-changes', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch {
    throw Error('Legal change management is unavailable. Try again.');
  }
  let result: unknown;
  try { result = await response.json(); }
  catch { throw Error('The legal change response was invalid.'); }
  if (!response.ok) {
    throw Error(result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
      ? result.error : 'The legal change request failed. Refresh and review before trying again.');
  }
  return result;
}

export function ConnectedAdminLegalChanges(props: Props) {
  const router = useRouter();
  const verificationState = useRef<{ token: string; kind: ActionKind; verified: boolean } | null>(null);

  async function start(action: LegalChangeAction) {
    const operation = action.kind === 'schedule' ? 'start-schedule'
      : action.kind === 'cancel' ? 'start-cancellation' : 'start-confirmation';
    const input = action.kind === 'schedule' ? action.draft
      : action.kind === 'cancel' ? { changeId: action.changeId, reason: action.reason }
        : { changeId: action.changeId, publicOrigin: action.publicOrigin, termsDocumentId: action.termsDocumentId,
          privacyDocumentId: action.privacyDocumentId, attested: action.attested };
    const response = adminPlatformSettingsStartSchema.safeParse(await requestLegalChange({ operation, input }));
    if (!response.success) throw Error('The verification response was invalid.');
    verificationState.current = { token: response.data.token, kind: action.kind, verified: false };
    return response.data;
  }

  async function verifyAndCommit(
    verification: Parameters<AdminLegalChangesProps['onVerifyAndCommit']>[0],
    method: Parameters<AdminLegalChangesProps['onVerifyAndCommit']>[1], code?: string,
  ) {
    const state = verificationState.current;
    if (!state || state.token !== verification.token) throw Error('The verification expired. Start again.');
    if (!state.verified) {
      const factor = method === 'totp' ? { method, code } : {
        method, response: await getAdminPasskeyResponse(verification.options),
      };
      const result = await requestLegalChange({ operation: 'factor', token: verification.token, ...factor });
      if (!adminPlatformSettingsVerifiedSchema.safeParse(result).success) throw Error('The verification response was invalid.');
      state.verified = true;
    }
    const operation = state.kind === 'schedule' ? 'commit-schedule'
      : state.kind === 'cancel' ? 'commit-cancellation' : 'commit-confirmation';
    const result = await requestLegalChange({ operation, token: state.token });
    const parsed = state.kind === 'schedule' ? adminLegalScheduleResultSchema.safeParse(result)
      : state.kind === 'cancel' ? adminLegalCancellationResultSchema.safeParse(result)
        : adminLegalConfirmationResultSchema.safeParse(result);
    if (!parsed.success) throw Error('The legal change response was invalid. Refresh before trying again.');
    verificationState.current = null;
    router.refresh();
  }

  return <AdminLegalChanges {...props} onStartVerification={start} onVerifyAndCommit={verifyAndCommit} />;
}
