'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { legalAcceptanceDialogData as copy } from './legal-acceptance-dialog.data';
import styles from './legal-acceptance-dialog.module.css';

export interface LegalAcceptanceDocument {
  id: string;
  version: string;
  href: string;
}

export interface LegalAcceptanceDialogProps {
  terms: LegalAcceptanceDocument;
  privacy: LegalAcceptanceDocument;
  cancellationHref?: string;
  exportHref?: string;
  deletionHref?: string;
  deletionSupportHref?: string;
  supportHref: string;
  onAccept: (documents: { termsDocumentId: string; privacyDocumentId: string }) => Promise<{ ok: true } | { ok: false; message?: string }>;
  onSignOut: () => Promise<void>;
}

export function LegalAcceptanceDialog({ terms, privacy, cancellationHref, exportHref, deletionHref, deletionSupportHref, supportHref, onAccept, onSignOut }: LegalAcceptanceDialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [acceptedIds, setAcceptedIds] = useState<{ terms: string; privacy: string }>();
  const [pending, setPending] = useState<'accept' | 'signout'>();
  const [error, setError] = useState('');
  const checked = acceptedIds?.terms === terms.id && acceptedIds.privacy === privacy.id;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked || locked.current) return;
    locked.current = true;
    setPending('accept');
    setError('');
    try {
      const result = await onAccept({ termsDocumentId: terms.id, privacyDocumentId: privacy.id });
      if (result.ok) return;
      setError(result.message?.trim() || copy.error);
    } catch {
      setError(copy.error);
    }
    locked.current = false;
    setPending(undefined);
  }

  async function signOut() {
    if (locked.current) return;
    locked.current = true;
    setPending('signout');
    setError('');
    try {
      await onSignOut();
      return;
    } catch {
      setError(copy.signOutError);
    }
    locked.current = false;
    setPending(undefined);
  }

  return <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
    onCancel={event => event.preventDefault()} className={styles.dialog}>
    <div className={styles.content}>
      <p className={styles.eyebrow}>{copy.eyebrow}</p>
      <h1 id={`${id}-title`} className={styles.title}>{copy.title}</h1>
      <p id={`${id}-description`} className={styles.intro}>{copy.description}</p>
      <div className={styles.documents}>
        {[{ label: copy.terms, document: terms }, { label: copy.privacy, document: privacy }].map(({ label, document }) =>
          <a key={document.id} className={styles.document} href={document.href} target="_blank" rel="noopener noreferrer">
            <span><strong>{label}</strong><small>{copy.version(document.version)}</small></span><span className={styles.arrow} aria-hidden="true">↗</span>
          </a>)}
      </div>
      <form aria-busy={!!pending} onSubmit={event => void submit(event)}>
        <label className={styles.check}><input type="checkbox" required checked={checked} disabled={!!pending}
          onChange={event => { setAcceptedIds(event.target.checked ? { terms: terms.id, privacy: privacy.id } : undefined); setError(''); }}/><span>{copy.agreement}</span></label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button type="submit" className={styles.primary} disabled={!checked || !!pending}>
          {pending === 'accept' ? copy.submitting : copy.continue}
        </button>
      </form>
      <div className={styles.alternatives}>
        <p>{copy.alternatives}</p>
        <div className={styles.links}>
          {cancellationHref && <a href={cancellationHref}>{copy.cancel}</a>}
          {exportHref && <a href={exportHref}>{copy.export}</a>}
          {deletionHref && <a href={deletionHref}>{copy.delete}</a>}
          {deletionSupportHref && <a href={deletionSupportHref}>{copy.requestDeletion}</a>}
          <a href={supportHref}>{copy.support}</a>
          <button type="button" disabled={!!pending} onClick={() => void signOut()}>{pending === 'signout' ? copy.signingOut : copy.signOut}</button>
        </div>
      </div>
    </div>
  </dialog>;
}
