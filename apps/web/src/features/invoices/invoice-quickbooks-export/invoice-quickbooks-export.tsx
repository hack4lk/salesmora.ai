'use client';

import { useRef, useState } from 'react';
import { quickBooksInvoiceExportPreviewSchema } from '@salesmora/contracts';
import { ConfirmDialog, FormFeedback, SeafoamButton } from '@salesmora/ui';
import { apiRequest, ApiRequestError } from '../../api/api-request';
import { documentPanel } from '../../documents/document-ui';
import { saveReportCSV } from '../../reports/save-report-csv';
import { invoiceQuickBooksExportData as copy } from './invoice-quickbooks-export.data';

export type InvoiceQuickBooksExportProps = {
  workspaceId: string;
  invoiceId: string;
  invoiceNumber: string;
  snapshotHash: string;
};

export function InvoiceQuickBooksExport({ workspaceId, invoiceId, invoiceNumber, snapshotHash }: InvoiceQuickBooksExportProps) {
  const endpoint = `/api/invoices/${encodeURIComponent(invoiceId)}/quickbooks?workspace=${encodeURIComponent(workspaceId)}`;
  const [preview, setPreview] = useState<{ generatedBefore: boolean }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [generated, setGenerated] = useState(false);
  const inFlight = useRef(false);

  async function review() {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(undefined);
    setGenerated(false);
    try {
      setPreview(await apiRequest(`${endpoint}&snapshotHash=${encodeURIComponent(snapshotHash)}`, {
        parse: quickBooksInvoiceExportPreviewSchema.parse, failureMessage: copy.unavailable, signal: AbortSignal.timeout(15_000),
      }));
    } catch (failure) {
      setError(failure instanceof ApiRequestError && failure.status === 422 ? failure.message : copy.unavailable);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  async function download() {
    if (!preview) return;
    setError(undefined);
    const response = await fetch(endpoint, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshotHash, allowRepeat: preview.generatedBefore }),
    });
    if (response.status === 409) {
      setPreview(undefined);
      setError(copy.changed);
      return;
    }
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/csv')) {
      setError(copy.unavailable);
      return;
    }
    saveReportCSV(await response.blob(), `quickbooks-${invoiceNumber}.csv`);
    setPreview(undefined);
    setGenerated(true);
  }

  return (
    <section className={`${documentPanel} grid gap-3`} aria-label={copy.heading}>
      <h2 className="m-0 text-lg font-semibold">{copy.heading}</h2>
      <SeafoamButton className="justify-self-start" label={copy.export} size={14} disabled={loading} onClick={() => void review()} />
      {!preview && error && <FormFeedback kind="error" message={error} />}
      {generated && <p className="m-0 text-sm text-ink" role="status">{copy.generated}</p>}
      {preview && <ConfirmDialog open title={copy.reviewTitle} description={copy.instructions} confirmLabel={copy.download}
        error={error} onClose={() => { setPreview(undefined); setError(undefined); }} onConfirm={download}>
        {preview.generatedBefore && <p className="m-0 rounded-xl border border-line bg-canvas p-3 text-sm">{copy.repeat}</p>}
      </ConfirmDialog>}
    </section>
  );
}
