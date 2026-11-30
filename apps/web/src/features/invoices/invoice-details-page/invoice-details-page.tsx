"use client";

import type { EstimateTotalsValues } from "@salesmora/domain";
import type { DocumentDetailsErrors, DocumentDetailsMember, DocumentDetailsValues } from "../../documents/document-details-card/document-details-card";
import type { EstimateEditorItem, EstimateItemsCatalog } from "../../estimates/estimate-items-editor/estimate-items-editor";
import { InvoiceCreationFlow, type InvoiceCreationFlowProps } from "../invoice-creation-flow/invoice-creation-flow";
import { InvoiceDetailsCard } from "../invoice-details-card/invoice-details-card";
import { InvoiceInternalNotesCard } from "../invoice-internal-notes-card/invoice-internal-notes-card";
import { InvoiceItemsEditor } from "../invoice-items-editor/invoice-items-editor";
import { InvoiceLinkedRecord, type InvoiceLinkedRecordProps } from "../invoice-linked-record/invoice-linked-record";
import { InvoicePaymentOption } from "../invoice-payment-option/invoice-payment-option";
import { InvoiceScopeCard } from "../invoice-scope-card/invoice-scope-card";
import { InvoiceTermsCard, type InvoiceTermsErrors, type InvoiceTermsValues } from "../invoice-terms-card/invoice-terms-card";
import { InvoiceTotals } from "../invoice-totals/invoice-totals";
import { invoiceDetailsPageData as c } from "./invoice-details-page.data";
import { EstimateActionsMenu } from "../../estimates/estimate-row-menu/estimate-row-menu";
import { invoicePreviewPageData as previewCopy } from "../invoice-preview-page/invoice-preview-page.data";

export type InvoiceDetailsPageValues = {
  details: DocumentDetailsValues;
  items: EstimateEditorItem[];
  totals: EstimateTotalsValues;
  terms: InvoiceTermsValues;
  scope: string;
  internalNotes: string;
  paymentLink: string;
};

export type InvoiceDetailsPageProps = Omit<InvoiceCreationFlowProps, "children"> & {
  values: InvoiceDetailsPageValues;
  onChange: (values: InvoiceDetailsPageValues) => void;
  linkedRecord: Omit<InvoiceLinkedRecordProps, "disabled">;
  members: readonly DocumentDetailsMember[];
  canEdit?: boolean;
  canAssignOwner?: boolean;
  canViewInternalNotes?: boolean;
  catalog?: EstimateItemsCatalog;
  showErrors?: boolean;
  reviewOnly?: boolean;
  errors?: { details?: DocumentDetailsErrors; terms?: InvoiceTermsErrors; scope?: string; internalNotes?: string };
  onPreview?: () => void;
  previewDisabled?: boolean;
};

/** The host supplies authorized data and handles validation, navigation and persistence. */
export function InvoiceDetailsPage({
  values, onChange, linkedRecord, members, canEdit = false, canAssignOwner = false,
  canViewInternalNotes = false, catalog, showErrors = false, errors, pending = false, reviewOnly = false,
  onPreview, previewDisabled = false, ...flow
}: InvoiceDetailsPageProps) {
  const fields = <div className="grid min-w-0 gap-6">
    <InvoiceLinkedRecord {...linkedRecord} disabled={pending} />
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
      <InvoiceDetailsCard value={values.details} number={null} members={members}
        canEdit={canEdit} canAssignOwner={canAssignOwner} pending={pending}
        errors={showErrors ? errors?.details : undefined}
        onChange={details => onChange({ ...values, details })} />
      <div className="grid min-w-0 gap-6">
        <InvoicePaymentOption value={values.paymentLink} canEdit={canEdit} pending={pending} showErrors={showErrors} showReadOnlyLink={reviewOnly}
          onChange={paymentLink => onChange({ ...values, paymentLink })} />
        <InvoiceScopeCard value={values.scope} canEdit={canEdit} pending={pending}
          error={showErrors ? errors?.scope : undefined} onChange={scope => onChange({ ...values, scope })} />
      </div>
    </div>
    <InvoiceItemsEditor items={values.items} canEdit={canEdit} pending={pending} showErrors={showErrors}
      catalog={catalog} onChange={items => onChange({ ...values, items })} />
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
      <InvoiceTotals items={values.items} value={values.totals} canEdit={canEdit} pending={pending}
        onChange={totals => onChange({ ...values, totals })} />
      <InvoiceTermsCard value={values.terms} canEdit={canEdit} pending={pending}
        errors={showErrors ? errors?.terms : undefined} onChange={terms => onChange({ ...values, terms })} />
    </div>
    {canViewInternalNotes && <InvoiceInternalNotesCard value={values.internalNotes} canEdit={canEdit} pending={pending}
      error={showErrors ? errors?.internalNotes : undefined}
      onChange={internalNotes => onChange({ ...values, internalNotes })} />}
  </div>;
  if (reviewOnly) return fields;
  return <div className="grid min-w-0 gap-6">
    <header className="flex min-w-0 items-start justify-between gap-4">
      <div className="grid min-w-0 gap-3">
        <h1 className="m-0 text-heading font-semibold text-ink sm:text-heading-lg">{c.title}</h1>
        <p className="m-0 text-base leading-6 text-muted">{c.description}</p>
      </div>
      {onPreview && <EstimateActionsMenu name={values.details.name || c.title} disabled={pending} items={[{
        id: "preview", label: previewCopy.preview, disabled: previewDisabled,
        title: previewDisabled ? previewCopy.saveBeforePreview : undefined, onSelect: onPreview,
      }]} />}
    </header>
    <InvoiceCreationFlow {...flow} pending={pending}>
      {fields}
    </InvoiceCreationFlow>
  </div>;
}
