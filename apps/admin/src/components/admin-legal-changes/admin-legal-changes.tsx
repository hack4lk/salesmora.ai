'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import styles from './admin-legal-changes.module.css';

export type LegalDocumentOption = { id: string; version: string; href: string };
export type LegalChangeDraft = {
  termsDocumentId: string;
  privacyDocumentId: string;
  expectedCurrent: { termsDocumentId: string; privacyDocumentId: string };
  effectiveAt: string;
  mode: 'normal' | 'urgent';
  urgentBasis?: 'legal' | 'security';
  reason: string;
};
export type LegalChangeAction =
  | { kind: 'schedule'; draft: LegalChangeDraft }
  | { kind: 'cancel'; changeId: string; reason: string }
  | { kind: 'confirm-publication'; changeId: string; publicOrigin: string;
      termsDocumentId: string; privacyDocumentId: string; attested: true };
export type LegalChangeVerification = { token: string; options: PublicKeyCredentialRequestOptionsJSON };
export type LegalChangeMethod = 'passkey' | 'totp';
export type UpcomingLegalChange = {
  id: string;
  terms: LegalDocumentOption;
  privacy: LegalDocumentOption;
  announcedAt: string;
  effectiveAt: string;
  mode: 'normal' | 'urgent';
  held: boolean;
  accepted: number;
  retryPending: number;
  failed: number;
  publicOrigin: string;
  publicationConfirmedAt: string | null;
};
export interface AdminLegalChangesProps {
  current: { terms: LegalDocumentOption; privacy: LegalDocumentOption };
  available: { terms: LegalDocumentOption[]; privacy: LegalDocumentOption[] };
  upcoming: UpcomingLegalChange | null;
  canManage: boolean;
  methods: LegalChangeMethod[];
  onStartVerification: (action: LegalChangeAction) => Promise<LegalChangeVerification>;
  onVerifyAndCommit: (verification: LegalChangeVerification, method: LegalChangeMethod, code?: string) => Promise<void>;
}

function utc(value: string) {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';
}

export function AdminLegalChanges({ current, available, upcoming, canManage, methods, onStartVerification, onVerifyAndCommit }: AdminLegalChangesProps) {
  const id = useId();
  const [stage, setStage] = useState<'idle' | 'schedule' | 'cancel' | 'review' | 'verification'>('idle');
  const [terms, setTerms] = useState(current.terms.id);
  const [privacy, setPrivacy] = useState(current.privacy.id);
  const [effective, setEffective] = useState('');
  const [mode, setMode] = useState<'normal' | 'urgent'>('normal');
  const [basis, setBasis] = useState<'legal' | 'security'>('legal');
  const [reason, setReason] = useState('');
  const [action, setAction] = useState<LegalChangeAction | null>(null);
  const [verification, setVerification] = useState<LegalChangeVerification | null>(null);
  const [method, setMethod] = useState<LegalChangeMethod>(methods.includes('passkey') ? 'passkey' : 'totp');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [publicationChecked, setPublicationChecked] = useState(false);
  const [confirmedPublication, setConfirmedPublication] = useState<Extract<LegalChangeAction, { kind: 'confirm-publication' }> | null>(null);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const hasChangedDocument = !!upcoming && (upcoming.terms.id !== current.terms.id || upcoming.privacy.id !== current.privacy.id);
  const activationHeld = !!upcoming && (upcoming.held || (upcoming.mode === 'normal' && !upcoming.publicationConfirmedAt));
  const recentlyConfirmed = !!upcoming && !!confirmedPublication && confirmedPublication.changeId === upcoming.id
    && confirmedPublication.publicOrigin === upcoming.publicOrigin && confirmedPublication.termsDocumentId === upcoming.terms.id
    && confirmedPublication.privacyDocumentId === upcoming.privacy.id;

  function close() {
    setStage('idle'); setAction(null); setVerification(null); setCode(''); setReason(''); setError(''); setPublicationChecked(false);
  }
  function edit(kind: 'schedule' | 'cancel') {
    setSuccess(''); setError(''); setReason(''); setTerms(current.terms.id); setPrivacy(current.privacy.id);
    setEffective(''); setMode('normal'); setBasis('legal'); setStage(kind);
  }
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 2000) { setError('Enter a reason of 1–2,000 characters.'); return; }
    if (stage === 'cancel') {
      if (!upcoming) { setError('The scheduled change is no longer available. Refresh and try again.'); return; }
      setAction({ kind: 'cancel', changeId: upcoming.id, reason: trimmed });
    } else {
      if (terms === current.terms.id && privacy === current.privacy.id) { setError('Choose at least one different document version.'); return; }
      if (!available.terms.some(document => document.id === terms) || !available.privacy.some(document => document.id === privacy)) {
        setError('A selected document is unavailable. Refresh and try again.'); return;
      }
      const time = new Date(`${effective}:00Z`);
      const lead = time.getTime() - Date.now();
      if (!effective || !Number.isFinite(lead) || lead <= 0 || (mode === 'normal' && lead < 30 * 24 * 60 * 60 * 1000)) {
        setError(mode === 'normal' ? 'Choose an effective time at least 30 days from now.' : 'Choose a future effective time.'); return;
      }
      setAction({ kind: 'schedule', draft: { termsDocumentId: terms, privacyDocumentId: privacy,
        expectedCurrent: { termsDocumentId: current.terms.id, privacyDocumentId: current.privacy.id },
        effectiveAt: time.toISOString(), mode, ...(mode === 'urgent' ? { urgentBasis: basis } : {}), reason: trimmed } });
    }
    setStage('review');
  }
  function reviewPublication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!upcoming || upcoming.publicationConfirmedAt || !hasChangedDocument || !publicationChecked || !canManage || !methods.length) return;
    setSuccess(''); setError('');
    setAction({ kind: 'confirm-publication', changeId: upcoming.id, publicOrigin: upcoming.publicOrigin,
      termsDocumentId: upcoming.terms.id, privacyDocumentId: upcoming.privacy.id, attested: true });
    setStage('review');
  }
  async function beginVerification() {
    if (!action || locked.current) return;
    locked.current = true; setPending(true); setError('');
    try {
      if (!canManage) throw Error('Your current role cannot change legal documents.');
      if (!methods.length) throw Error('Enroll a passkey or authenticator app before changing legal documents.');
      setVerification(await onStartVerification(action));
      setMethod(methods.includes('passkey') ? 'passkey' : 'totp');
      setStage('verification');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Verification could not be started.'); }
    finally { locked.current = false; setPending(false); }
  }
  async function commit() {
    if (!verification || !action || locked.current) return;
    if (!canManage || !methods.includes(method)) { setError('Your verification method is no longer available. Refresh and try again.'); return; }
    if (method === 'totp' && !/^\d{6}$/.test(code.trim())) { setError('Enter a six-digit authenticator code.'); return; }
    locked.current = true; setPending(true); setError('');
    try {
      await onVerifyAndCommit(verification, method, method === 'totp' ? code.trim() : undefined);
      if (action.kind === 'confirm-publication') setConfirmedPublication(action);
      setSuccess(action.kind === 'schedule' ? 'The legal change was scheduled.'
        : action.kind === 'cancel' ? 'The scheduled change was cancelled.' : 'Public availability was confirmed.');
      close();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The legal change could not be completed.'); }
    finally { locked.current = false; setPending(false); }
  }
  const selectedTerms = available.terms.find(document => document.id === terms);
  const selectedPrivacy = available.privacy.find(document => document.id === privacy);

  return <div className={styles.page}>
    <header className={styles.header}><h1 id="admin-title">Legal document changes</h1>
      <p>Schedule approved Terms or Privacy Policy versions, review notice delivery, and see whether an upcoming change can take effect.</p></header>
    {success && <p className={styles.success} role="status">{success}</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.layout}><div className={styles.stack}>
      <section className={styles.panel} aria-labelledby={`${id}-current`}>
        <h2 id={`${id}-current`}>Current documents</h2>
        <p className={styles.muted}>People registering agree to the current Terms and acknowledge the current Privacy Policy.</p>
        <div className={styles.documents}>{([['Terms of Service', current.terms], ['Privacy Policy', current.privacy]] as const).map(([label, document]) =>
          <div className={styles.document} key={label}><strong>{label}</strong><span>Version {document.version}</span><a href={document.href} target="_blank" rel="noopener noreferrer">View {label} (opens in a new tab)</a></div>)}</div>
      </section>
      {!upcoming ? <section className={styles.panel} aria-labelledby={`${id}-upcoming`}>
        <h2 id={`${id}-upcoming`}>No upcoming change</h2>
        <p className={styles.muted}>Only one future change can be scheduled at a time. Choose approved archived versions before announcing a change.</p>
        {stage === 'idle' && <button className={styles.button} type="button" disabled={!canManage || !methods.length} onClick={() => edit('schedule')}>Schedule a change</button>}
      </section> : <>
        <section className={styles.panel} aria-labelledby={`${id}-upcoming`}>
          <div className={styles.panelHeader}><h2 id={`${id}-upcoming`}>Upcoming change</h2><strong className={activationHeld ? styles.held : styles.badge}>{activationHeld ? 'Activation held' : upcoming.mode === 'urgent' ? 'Urgent exception' : 'Scheduled'}</strong></div>
          <p className={styles.muted}>Announced {utc(upcoming.announcedAt)} · Effective {utc(upcoming.effectiveAt)}</p>
          <div className={styles.documents}>{([['Terms of Service', upcoming.terms], ['Privacy Policy', upcoming.privacy]] as const).map(([label, document]) =>
            <div className={styles.document} key={label}><strong>{label}</strong><span>Version {document.version}</span><a href={document.href} target="_blank" rel="noopener noreferrer">View {label} (opens in a new tab)</a></div>)}</div>
          <p className={styles.notice}>{activationHeld ? upcoming.mode === 'urgent'
            ? 'This urgent change is not yet eligible for activation. Outstanding notices continue to retry.'
            : 'Activation is held until public availability is confirmed and required notices are accepted by the provider, with at least 30 days after confirmation and every required notice.'
            : upcoming.mode === 'urgent' ? 'This urgent legal or security exception is approved. Outstanding notices continue to retry.'
              : 'New registrants see the upcoming change and accept the current documents; they do not delay activation.'}</p>
          <section className={styles.publication} aria-labelledby={`${id}-publication`}>
            <h3 id={`${id}-publication`}>Confirm public availability</h3>
            {upcoming.publicationConfirmedAt || recentlyConfirmed
              ? <p className={styles.muted}>{upcoming.publicationConfirmedAt
                ? `Confirmed ${utc(upcoming.publicationConfirmedAt)} for ${upcoming.publicOrigin}.`
                : 'Confirmation saved. Refresh to see the recorded time.'}</p>
              : <>
                <p className={styles.muted}>In a signed-out browser, check the notice on each affected public page and every changed document at the intended public origin.</p>
                <p className={styles.muted}>Public origin: {upcoming.publicOrigin}</p>
                {!hasChangedDocument && <p className={styles.error} role="alert">No changed document is available to review. Refresh before confirming.</p>}
                <div className={styles.publicationLinks}>{([
                  ['Terms', 'terms', upcoming.terms, current.terms],
                  ['Privacy Policy', 'privacy', upcoming.privacy, current.privacy],
                ] as const).filter(([, , next, active]) => next.id !== active.id).map(([label, path, document]) =>
                  <div key={path}>
                    <a href={new URL(`/${path}`, upcoming.publicOrigin).href} target="_blank" rel="noopener noreferrer">Check public {label} notice (opens in a new tab)</a>
                    <a href={new URL(`/legal-changes/${encodeURIComponent(upcoming.id)}/documents/${encodeURIComponent(document.id)}`, upcoming.publicOrigin).href} target="_blank" rel="noopener noreferrer">Check changed {label} (opens in a new tab)</a>
                  </div>)}</div>
                {stage === 'idle' && <form onSubmit={reviewPublication}>
                  <label className={styles.attestation}><input type="checkbox" required checked={publicationChecked}
                    disabled={!canManage || !methods.length || !hasChangedDocument} onChange={event => setPublicationChecked(event.target.checked)} />
                    <span>I checked the public notice and every changed document for this change at the displayed origin.</span></label>
                  <p className={styles.muted}>Confirmation records the staff member, change, origin, and time. A normal change remains held until at least 30 days after confirmation and all required provider-accepted notices.</p>
                  <button className={styles.secondary} type="submit" disabled={!canManage || !methods.length || !hasChangedDocument}>Review confirmation</button>
                </form>}
              </>}
          </section>
          {stage === 'idle' && <div className={styles.actions}><button className={styles.secondary} type="button" onClick={() => edit('cancel')} disabled={!canManage || !methods.length}>Cancel scheduled change</button></div>}
        </section>
        <section className={styles.panel} aria-labelledby={`${id}-delivery`}>
          <h2 id={`${id}-delivery`}>Notice delivery</h2><p className={styles.muted}>Accounts existing when the change was announced.</p>
          <div className={styles.counts}>{([[upcoming.accepted, 'Accepted by provider'], [upcoming.retryPending, 'Retry pending'], [upcoming.failed, 'Needs attention']] as const).map(([count, label]) => <div key={label}><strong>{count}</strong><span>{label}</span></div>)}</div>
          <p className={styles.muted}>Provider acceptance is not proof of inbox delivery. A normal change waits at least 30 days after every required notice is accepted. Notices needing attention are recorded in worker logs.</p>
        </section>
      </>}
      {!canManage ? <p className={styles.notice}>Your current role can view but not change legal documents.</p>
        : !methods.length && <p className={styles.notice}>A verified passkey or authenticator app is required to change legal documents.</p>}
      {(stage === 'schedule' || stage === 'cancel') && <form className={styles.panel} onSubmit={review}>
        <h2>{stage === 'schedule' ? 'Schedule a change' : 'Cancel scheduled change'}</h2>
        {stage === 'schedule' && <div className={styles.form}>
          <label className={styles.field} htmlFor={`${id}-terms`}>Terms version<select id={`${id}-terms`} value={terms} onChange={event => setTerms(event.target.value)}>{available.terms.map(document => <option value={document.id} key={document.id}>Version {document.version}</option>)}</select></label>
          <label className={styles.field} htmlFor={`${id}-privacy`}>Privacy Policy version<select id={`${id}-privacy`} value={privacy} onChange={event => setPrivacy(event.target.value)}>{available.privacy.map(document => <option value={document.id} key={document.id}>Version {document.version}</option>)}</select></label>
          {selectedTerms && <a href={selectedTerms.href} target="_blank" rel="noopener noreferrer">Review selected Terms (opens in a new tab)</a>}
          {selectedPrivacy && <a href={selectedPrivacy.href} target="_blank" rel="noopener noreferrer">Review selected Privacy Policy (opens in a new tab)</a>}
          <label className={styles.field} htmlFor={`${id}-mode`}>Change type<select id={`${id}-mode`} value={mode} onChange={event => setMode(event.target.value === 'urgent' ? 'urgent' : 'normal')}><option value="normal">Normal change · at least 30 days&apos; notice</option><option value="urgent">Urgent legal or security exception</option></select></label>
          {mode === 'urgent' && <label className={styles.field} htmlFor={`${id}-basis`}>Urgent basis<select id={`${id}-basis`} value={basis} onChange={event => setBasis(event.target.value === 'security' ? 'security' : 'legal')}><option value="legal">Legal requirement</option><option value="security">Security</option></select></label>}
          <label className={styles.field} htmlFor={`${id}-effective`}>Effective date and time (UTC)<input id={`${id}-effective`} type="datetime-local" required value={effective} onChange={event => setEffective(event.target.value)} /></label>
          <p className={styles.muted}>{mode === 'urgent' ? 'Record the legal or security basis. Outstanding notices continue to retry.' : 'Normal changes require at least 30 days between announcement and the effective time and after each required notice is accepted. Delayed notices can postpone activation.'}</p>
        </div>}
        <label className={`${styles.field} ${styles.reason}`} htmlFor={`${id}-reason`}>Reason for this change<textarea id={`${id}-reason`} required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <div className={styles.actions}><button className={styles.button} type="submit">Review change</button><button className={styles.secondary} type="button" onClick={close}>Cancel</button></div>
      </form>}
      {stage === 'review' && action && <section className={styles.panel} aria-labelledby={`${id}-review`}>
        <h2 id={`${id}-review`}>Review before verification</h2>
        {action.kind === 'schedule' ? <p className={styles.muted}>Terms: version {selectedTerms?.version} · Privacy: version {selectedPrivacy?.version} · {action.draft.mode} change{action.draft.urgentBasis ? ` · Basis: ${action.draft.urgentBasis}` : ''} · Effective {utc(action.draft.effectiveAt)} · Reason: {action.draft.reason}</p>
          : action.kind === 'cancel' ? <p className={styles.muted}>Cancel the scheduled change. Reason: {action.reason}</p>
            : <p className={styles.muted}>Confirm that the public notice and every changed document for change {action.changeId} were accessible at {action.publicOrigin}.</p>}
        <p className={styles.muted}>Verify with a passkey or authenticator app before committing this action.</p>
        <div className={styles.actions}><button className={styles.button} disabled={pending} type="button" onClick={() => void beginVerification()}>{pending ? 'Working…' : 'Continue to verification'}</button><button className={styles.secondary} disabled={pending} type="button" onClick={() => action.kind === 'confirm-publication' ? close() : setStage(action.kind)}>Back to edit</button></div>
      </section>}
      {stage === 'verification' && <section className={styles.panel} aria-labelledby={`${id}-verify`}>
        <h2 id={`${id}-verify`}>Verify legal change</h2><p className={styles.muted}>The action is committed only after verification.</p>
        {methods.map(availableMethod => <label className={styles.radio} key={availableMethod}><input type="radio" name={`${id}-method`} checked={method === availableMethod} onChange={() => setMethod(availableMethod)} />{availableMethod === 'passkey' ? 'Passkey' : 'Authenticator app'}</label>)}
        {method === 'totp' && <label className={styles.field} htmlFor={`${id}-code`}>Six-digit authenticator code<input id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value)} /></label>}
        <div className={styles.actions}><button className={styles.button} type="button" disabled={pending} onClick={() => void commit()}>{pending ? 'Working…' : 'Verify and save'}</button><button className={styles.secondary} type="button" disabled={pending} onClick={close}>Cancel</button></div>
      </section>}
    </div><aside className={styles.panel}><h2>Before scheduling</h2><ol className={styles.list}><li>Review and approve the archived document snapshots.</li><li>Choose an effective time and document the reason.</li><li>Review the notice and verify with a second factor.</li><li>Monitor delivery and resolve failures before activation.</li></ol></aside></div>
  </div>;
}
