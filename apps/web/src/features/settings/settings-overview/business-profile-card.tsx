'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { FormFeedback, SubmitButton } from '@salesmora/ui';
import type { BusinessProfileDetails } from '@salesmora/contracts';
import { settingsOverviewData as copy } from './settings-overview.data';

export type BusinessProfile = BusinessProfileDetails & { services: readonly string[] };
export type SaveBusinessProfile = (values: BusinessProfileDetails) => Promise<'saved' | 'invalid' | 'denied' | 'conflict'>;

const inputClass = 'min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base font-normal text-ink focus-visible:focus-ring';
const labelClass = 'grid min-w-0 gap-2 text-sm font-semibold text-ink';

export function BusinessProfileCard({ profile, saveAction }: { profile: BusinessProfile; saveAction?: SaveBusinessProfile }) {
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'invalid' | 'denied' | 'conflict' | 'failed'>();
  const [pending, startTransition] = useTransition();
  const nameInput = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const recoverFocus = useRef(false);
  const canEdit = !!saveAction && feedback !== 'denied';

  useEffect(() => {
    if (editing) nameInput.current?.focus();
    else if (recoverFocus.current) {
      editButton.current?.focus();
      recoverFocus.current = false;
    }
  }, [editing]);

  function closeEditor() {
    recoverFocus.current = true;
    setEditing(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saveAction || pending || !canEdit) return;
    const form = new FormData(event.currentTarget);
    const values = {
      businessName: String(form.get('businessName') ?? ''),
      businessType: String(form.get('businessType') ?? ''),
      postalCode: String(form.get('postalCode') ?? ''),
      serviceRange: String(form.get('serviceRange') ?? ''),
    };
    setFeedback(undefined);
    startTransition(async () => {
      try {
        const result = await saveAction(values);
        setFeedback(result);
        if (result === 'saved' || result === 'denied') closeEditor();
      } catch {
        setFeedback('failed');
      }
    });
  }

  const detailRows = [
    [
      [copy.fields.businessName, profile.businessName],
      [copy.fields.businessType, copy.businessTypes.find(type => type.value === profile.businessType)?.label ?? profile.businessType],
    ],
    [
      [copy.fields.postalCode, profile.postalCode || copy.notSet],
      [copy.fields.serviceRange, copy.ranges[profile.serviceRange] ?? (profile.serviceRange || copy.notSet)],
    ],
  ] as const;

  return <section aria-labelledby="business-profile-title" className="min-w-0 rounded-2xl border border-line bg-paper p-6 sm:p-8">
    <div className="mb-6 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="business-profile-title" className="m-0 text-xl font-semibold text-ink">{copy.businessTitle}</h2>
        <p className="mb-0 mt-2 text-sm leading-6 text-muted">{copy.businessDescription}</p>
      </div>
      {canEdit && !editing && <button ref={editButton} type="button" aria-label={copy.editBusinessProfile} onClick={() => { setFeedback(undefined); setEditing(true); }}
        className="seafoam-action inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold hover:bg-none hover:bg-seafoam-dark focus-visible:focus-ring">{copy.edit}</button>}
    </div>
    {canEdit && editing ? <form aria-label={copy.editBusinessProfile} aria-busy={pending} onSubmit={submit}>
      <fieldset disabled={pending} className="m-0 grid min-w-0 gap-5 border-0 p-0 sm:grid-cols-2">
        <label className={labelClass}>{copy.fields.businessName}
          <input ref={nameInput} name="businessName" autoComplete="organization" defaultValue={profile.businessName} required maxLength={100} className={inputClass} />
        </label>
        <label className={labelClass}>{copy.fields.businessType}
          <select name="businessType" defaultValue={copy.businessTypes.some(type => type.value === profile.businessType) ? profile.businessType : ''} required className={inputClass}>
            <option value="" disabled>{copy.chooseBusinessType}</option>
            {copy.businessTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>{copy.fields.postalCode}
          <input name="postalCode" autoComplete="postal-code" defaultValue={profile.postalCode} maxLength={100} className={inputClass} />
        </label>
        <label className={labelClass}>{copy.fields.serviceRange}
          <select name="serviceRange" defaultValue={Object.hasOwn(copy.ranges, profile.serviceRange) ? profile.serviceRange : ''} className={inputClass}>
            <option value="">{copy.notSet}</option>
            {Object.entries(copy.ranges).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </fieldset>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" disabled={pending} onClick={() => { setFeedback(undefined); closeEditor(); }} className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-line bg-paper px-4 text-sm font-semibold text-primary hover:bg-canvas focus-visible:focus-ring disabled:cursor-not-allowed">{copy.cancel}</button>
        <SubmitButton label={copy.saveBusinessProfile} pendingLabel={copy.savingBusinessProfile} pending={pending} fullWidth={false} />
      </div>
    </form> : <div className="min-w-0 divide-y divide-line">
      {detailRows.map(row => <dl key={row[0][0]} className="m-0 flex min-w-0 flex-col gap-3 py-3 first:pt-0 md:flex-row md:flex-wrap md:items-baseline md:gap-x-6">
        {row.map(([label, value]) => <div key={label} className="min-w-0 max-w-full md:flex md:items-baseline md:gap-2">
          <dt className="shrink-0 text-sm text-muted">{label}</dt>
          <dd className="mb-0 ml-0 mt-1 min-w-0 font-semibold text-ink wrap-anywhere md:mt-0">{value}</dd>
        </div>)}
      </dl>)}
      <dl className="m-0 min-w-0 pt-3 md:flex md:items-start md:gap-3">
        <dt className="shrink-0 text-sm text-muted md:py-1">{copy.fields.services}</dt>
        <dd className="mb-0 ml-0 mt-1 min-w-0 font-semibold text-ink md:mt-0">
          {profile.services.length ? <ul role="list" className="m-0 flex list-none flex-wrap gap-2 p-0">
            {profile.services.map(service => <li key={service} className="max-w-full rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink wrap-anywhere">
              {copy.serviceCatalog.find(option => option.value === service)?.label ?? service}
            </li>)}
          </ul> : copy.notSet}
        </dd>
      </dl>
    </div>}
    {feedback && <div className="mt-6"><FormFeedback kind={feedback === 'saved' ? 'success' : 'error'} message={copy.profileFeedback[feedback]} /></div>}
  </section>;
}
