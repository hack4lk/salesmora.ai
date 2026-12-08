export interface LegalChangeNoticeProps {
  status: 'scheduled' | 'cancelled' | 'activated';
  effectiveDate: string;
  termsHref?: string;
  privacyHref?: string;
}

export function LegalChangeNotice({ status, effectiveDate, termsHref, privacyHref }: LegalChangeNoticeProps) {
  const title = status === 'scheduled' ? 'Upcoming document changes'
    : status === 'cancelled' ? 'Cancelled document change' : 'Previously published document change';
  return <section aria-label={title} className="mb-9 rounded-xl border border-line bg-canvas p-5 text-sm leading-6 text-muted">
    <strong className="text-ink">{title}</strong>
    <p className="mt-2">{status === 'scheduled'
      ? `These updates are not yet in effect. They are scheduled for no earlier than ${effectiveDate}; the date may be delayed.`
      : status === 'cancelled'
        ? 'This change was cancelled and did not take effect as scheduled.'
        : 'This change has taken effect. Refer to the current documents for the versions in effect now.'}</p>
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
      {termsHref && <a className="font-semibold text-primary underline" href={termsHref}>View the published Terms</a>}
      {privacyHref && <a className="font-semibold text-primary underline" href={privacyHref}>View the published Privacy Policy</a>}
    </div>
  </section>;
}
