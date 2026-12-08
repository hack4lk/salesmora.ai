'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  adminLegalCorrectionResultSchema, adminLegalNoticeCorrectionReviewSchema, adminLegalNoticeCorrectionSchema,
  adminPlatformSettingsStartSchema, adminPlatformSettingsVerifiedSchema, type AdminLegalNoticeCorrectionReview,
} from '@salesmora/contracts';
import { getAdminPasskeyResponse } from '../admin-sign-in/admin-sign-in';
import { requestLegalChange } from './connected-admin-legal-changes';
import type { LegalChangeMethod, LegalChangeVerification } from './admin-legal-changes';
import styles from './admin-legal-changes.module.css';

export function AdminLegalNoticeCorrection({ methods }: { methods: LegalChangeMethod[] }) {
  const id = useId();
  const router = useRouter();
  const [deliveryId, setDeliveryId] = useState('');
  const [review, setReview] = useState<AdminLegalNoticeCorrectionReview | null>(null);
  const [reason, setReason] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [verification, setVerification] = useState<LegalChangeVerification | null>(null);
  const [method, setMethod] = useState<LegalChangeMethod>(methods.includes('passkey') ? 'passkey' : 'totp');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const locked = useRef(false);
  const verified = useRef(false);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError('');
    setSuccess('');
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The notice could not be corrected.'); }
    finally { locked.current = false; setPending(false); }
  }

  function reset() {
    setReview(null); setReason(''); setAcknowledged(false); setVerification(null); setCode('');
    verified.current = false;
  }

  function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      reset();
      const result = adminLegalNoticeCorrectionReviewSchema.safeParse(await requestLegalChange({
        operation: 'review-correction', deliveryId: deliveryId.trim(),
      }));
      if (!result.success) throw Error('The notice review response was invalid.');
      setReview(result.data);
    });
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const input = adminLegalNoticeCorrectionSchema.safeParse({
        ...review, reason: reason.trim(), duplicateRiskAcknowledged: acknowledged,
      });
      if (!input.success) throw Error('A valid account email, reason, and duplicate-risk acknowledgment are required.');
      const result = adminPlatformSettingsStartSchema.safeParse(await requestLegalChange({ operation: 'start-correction', input: input.data }));
      if (!result.success) throw Error('The verification response was invalid.');
      verified.current = false;
      setVerification(result.data);
      setMethod(methods.includes('passkey') ? 'passkey' : 'totp');
    });
  }

  function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      if (!verification || !methods.includes(method)) throw Error('The verification expired. Start again.');
      if (!verified.current) {
        const factor = method === 'totp' ? { method, code: code.trim() }
          : { method, response: await getAdminPasskeyResponse(verification.options) };
        const result = await requestLegalChange({ operation: 'factor', token: verification.token, ...factor });
        if (!adminPlatformSettingsVerifiedSchema.safeParse(result).success) throw Error('The verification response was invalid.');
        verified.current = true;
      }
      const result = adminLegalCorrectionResultSchema.safeParse(await requestLegalChange({
        operation: 'commit-correction', token: verification.token,
      }));
      if (!result.success) throw Error('The correction response was invalid. Refresh before trying again.');
      reset();
      setDeliveryId('');
      setSuccess(`The notice was queued for retry with delivery ID ${result.data.newDeliveryId}.`);
      router.refresh();
    });
  }

  return <section className={styles.panel} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>Resolve a logged notice issue</h2>
    <p className={styles.muted}>Enter the delivery ID from the worker log. A retry may produce a duplicate if an earlier send was accepted.</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {success && <p className={styles.success} role="status">{success}</p>}
    {!review && <form onSubmit={lookup}>
      <label className={styles.field} htmlFor={`${id}-delivery`}>Delivery ID
        <input id={`${id}-delivery`} value={deliveryId} onChange={event => setDeliveryId(event.target.value)} required />
      </label>
      <button className={styles.secondary} type="submit" disabled={pending || !methods.length}>Review notice</button>
    </form>}
    {review && !verification && <form onSubmit={start}>
      <p>Issue: {review.issue} · Change: {review.changeId}</p>
      <p>Current account email: {review.currentEmail}</p>
      <p>Previous delivery email: {review.previousEmail ?? 'None'}</p>
      <p className={styles.muted}>If the account email is invalid or incorrect, correct it through the authorized account workflow first, then review this notice again.</p>
      <label className={styles.field} htmlFor={`${id}-reason`}>Reason for retry
        <textarea id={`${id}-reason`} value={reason} onChange={event => setReason(event.target.value)} required maxLength={2000} />
      </label>
      <label className={styles.attestation}><input type="checkbox" checked={acknowledged}
        onChange={event => setAcknowledged(event.target.checked)} required />
        <span>I reviewed the notice and accept that the retry may send a duplicate.</span></label>
      <div className={styles.actions}><button className={styles.button} type="submit" disabled={pending}>Continue to verification</button>
        <button className={styles.secondary} type="button" disabled={pending} onClick={reset}>Cancel</button></div>
    </form>}
    {verification && <form onSubmit={commit}>
      <p>Verify this retry with a passkey or authenticator app.</p>
      {methods.map(item => <label className={styles.radio} key={item}><input type="radio" name={`${id}-method`}
        checked={method === item} onChange={() => setMethod(item)} />{item === 'passkey' ? 'Passkey' : 'Authenticator app'}</label>)}
      {method === 'totp' && <label className={styles.field} htmlFor={`${id}-code`}>Six-digit authenticator code
        <input id={`${id}-code`} value={code} onChange={event => setCode(event.target.value)}
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} required pattern="[0-9]{6}" />
      </label>}
      <div className={styles.actions}><button className={styles.button} type="submit" disabled={pending}>Verify and retry</button>
        <button className={styles.secondary} type="button" disabled={pending} onClick={reset}>Cancel</button></div>
    </form>}
  </section>;
}
