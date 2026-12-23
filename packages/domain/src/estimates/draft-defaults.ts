import type { EstimateDraftValues } from '@salesmora/contracts';

export function initialEstimateDraftValues(
  parent: { contactName: string; recipientEmail: string; serviceAddress: string; customer?: { name: string } | null } | null,
  defaults: Pick<EstimateDraftValues['terms'], 'message' | 'validUntil' | 'termsNote' | 'deposit'> & { taxRate: string },
  ownerId: string,
): EstimateDraftValues {
  return {
    details: {
      name: '',
      recipientName: parent?.contactName || parent?.customer?.name || '',
      recipientEmail: parent?.recipientEmail ?? '',
      serviceAddress: parent?.serviceAddress ?? '',
      ownerId,
    },
    items: [],
    totals: { discount: { type: 'none' }, taxRate: defaults.taxRate },
    terms: {
      message: defaults.message,
      validUntil: defaults.validUntil,
      paymentTerms: '',
      termsNote: defaults.termsNote,
      deposit: defaults.deposit,
    },
    scope: '',
    internalNotes: '',
    paymentLink: '',
  };
}
