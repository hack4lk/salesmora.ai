import { z } from 'zod';
import { adminPlatformSettingsOperationSchema } from './platform-settings';

export const adminLegalPublicationConfirmationSchema = z.strictObject({
  changeId: z.uuid(),
  termsDocumentId: z.uuid(),
  privacyDocumentId: z.uuid(),
  publicOrigin: z.string().min(1),
  attested: z.literal(true),
});

export const adminLegalPublicationChallengeSchema = adminLegalPublicationConfirmationSchema.extend({
  kind: z.literal('legal_publication_confirmation'),
});

export const adminLegalChangeCancellationSchema = z.strictObject({
  changeId: z.uuid(),
  reason: z.string().trim().min(1).max(2000),
});

export const adminLegalChangeCancellationChallengeSchema = adminLegalChangeCancellationSchema.extend({
  kind: z.literal('legal_change_cancellation'),
});

const legalScheduleFields = {
  termsDocumentId: z.uuid(),
  privacyDocumentId: z.uuid(),
  expectedCurrent: z.strictObject({ termsDocumentId: z.uuid(), privacyDocumentId: z.uuid() }),
  effectiveAt: z.iso.datetime(),
  mode: z.enum(['normal', 'urgent']),
  urgentBasis: z.enum(['legal', 'security']).optional(),
  reason: z.string().trim().min(1).max(2000),
};
const validUrgency = (input: { mode: 'normal' | 'urgent'; urgentBasis?: 'legal' | 'security' }) =>
  (input.mode === 'urgent') === !!input.urgentBasis;

export const adminLegalChangeScheduleSchema = z.strictObject(legalScheduleFields).refine(validUrgency);
export const adminLegalChangeScheduleChallengeSchema = z.strictObject({
  ...legalScheduleFields,
  kind: z.literal('legal_change_schedule'),
  changeId: z.uuid(),
}).refine(validUrgency);

export const adminLegalNoticeCorrectionReviewSchema = z.strictObject({
  deliveryId: z.uuid(),
  changeId: z.uuid(),
  userId: z.string().min(1),
  issue: z.enum(['invalid_email', 'email_changed', 'retry_window_expired']),
  currentEmail: z.string(),
  previousEmail: z.string().nullable(),
});

export const adminLegalNoticeCorrectionSchema = adminLegalNoticeCorrectionReviewSchema.extend({
  currentEmail: z.email(),
  reason: z.string().trim().min(1).max(2000),
  duplicateRiskAcknowledged: z.literal(true),
});

export const adminLegalNoticeCorrectionChallengeSchema = adminLegalNoticeCorrectionSchema.extend({
  kind: z.literal('legal_notice_correction'),
  correctionId: z.uuid(),
  newDeliveryId: z.uuid(),
});

export const adminLegalActionChallengeSchema = z.discriminatedUnion('kind', [
  adminLegalPublicationChallengeSchema,
  adminLegalChangeCancellationChallengeSchema,
  adminLegalChangeScheduleChallengeSchema,
  adminLegalNoticeCorrectionChallengeSchema,
]);

const legalReadDocumentSchema = z.strictObject({
  id: z.uuid(), kind: z.enum(['terms', 'privacy']), version: z.string().min(1),
});
const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)));
export const adminLegalReadModelSchema = z.strictObject({
  enabled: z.boolean(),
  termsDocumentId: z.uuid().nullable(),
  privacyDocumentId: z.uuid().nullable(),
  documents: z.array(legalReadDocumentSchema),
  upcoming: z.strictObject({
    id: z.uuid(), termsDocumentId: z.uuid(), privacyDocumentId: z.uuid(),
    announcedAt: timestamp, effectiveAt: timestamp, mode: z.enum(['normal', 'urgent']),
    publicationConfirmedAt: timestamp.nullable(),
    accepted: z.number().int().nonnegative(), retryPending: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(), held: z.boolean(),
  }).nullable(),
});

export const adminLegalOperationSchema = z.union([
  z.strictObject({ operation: z.literal('start-confirmation'), input: adminLegalPublicationConfirmationSchema }),
  z.strictObject({ operation: z.literal('start-cancellation'), input: adminLegalChangeCancellationSchema }),
  z.strictObject({ operation: z.literal('start-schedule'), input: adminLegalChangeScheduleSchema }),
  z.strictObject({ operation: z.literal('review-correction'), deliveryId: z.uuid() }),
  z.strictObject({ operation: z.literal('start-correction'), input: adminLegalNoticeCorrectionSchema }),
  z.strictObject({ operation: z.enum(['commit-confirmation', 'commit-cancellation', 'commit-schedule', 'commit-correction']),
    token: z.string().regex(/^[\w-]{43}$/) }),
  adminPlatformSettingsOperationSchema.refine(input => input.operation === 'factor'),
]);

export const adminLegalConfirmationResultSchema = z.strictObject({ confirmedAt: timestamp });
export const adminLegalCancellationResultSchema = z.strictObject({ cancelled: z.literal(true) });
export const adminLegalScheduleResultSchema = z.strictObject({ changeId: z.uuid() });
export const adminLegalCorrectionResultSchema = z.strictObject({ newDeliveryId: z.uuid() });

export type AdminLegalPublicationConfirmation = z.infer<typeof adminLegalPublicationConfirmationSchema>;
export type AdminLegalPublicationChallenge = z.infer<typeof adminLegalPublicationChallengeSchema>;
export type AdminLegalActionChallenge = z.infer<typeof adminLegalActionChallengeSchema>;
export type AdminLegalNoticeCorrectionReview = z.infer<typeof adminLegalNoticeCorrectionReviewSchema>;
