import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import {
  adminLegalActionChallengeSchema, adminLegalChangeCancellationSchema, adminLegalChangeScheduleSchema, adminLegalPublicationConfirmationSchema,
  adminLegalNoticeCorrectionSchema, adminLegalNoticeCorrectionReviewSchema,
  adminLegalReadModelSchema,
  adminPlatformSettingsStartSchema, staffRoleIdSchema, staffRolePermissions,
  type AdminLegalActionChallenge, type AdminLegalPublicationConfirmation, type StaffRoleId,
} from '@salesmora/contracts';
import { appendAdminAuditEvent } from '@salesmora/data/admin-audit';
import { invitationTokenHash } from '@salesmora/data/invitation-tokens';
import { readPublicLegalChange } from '@salesmora/data/legal-publication';
import { legalDocumentSnapshotSchema } from '@salesmora/data/legal-evidence';
import type { Knex } from '@salesmora/data/database';
import { verifyAdminActionFactor, type AdminActionFactor } from './admin-action-factor';
import { getAdminAuthConfiguration, getAdminLegalPublicOrigin } from './auth-config';
import { isAdminSessionWithinLimits } from './session-policy';

export class AdminLegalPublicationError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface AdminLegalPublicationIdentity { userId: string; sessionId: string; accessEmail: string }
type Context = { userAgent?: string | null };
interface Challenge {
  id: string;
  input: unknown;
  challenge: string;
  verifiedAt: Date | null;
  consumedAt: Date | null;
  expiresAt: Date;
  attempts: number;
}

/** Not exposed by a route until the other legal-change safeguards are operational. */
export function createAdminLegalPublicationService(db: Knex) {
  async function authorized<T>(identity: AdminLegalPublicationIdentity, context: Context,
    callback: (trx: Knex.Transaction, role: StaffRoleId) => Promise<T>,
    action: 'confirm' | 'cancel' | 'schedule' | 'verify' | 'correct' | 'read' = 'confirm') {
    const result = await db.transaction(async trx => {
      await trx.raw("SET LOCAL lock_timeout = '5s'");
      await trx.raw("SET LOCAL statement_timeout = '15s'");
      await trx.raw("SELECT pg_advisory_xact_lock_shared(hashtextextended('admin:staff-access', 0))");
      const staff = await trx.withSchema('admin').table('staffUsers').where({ id: identity.userId }).forShare()
        .first<{ email: string; disabledAt: Date | null }>('email', 'disabledAt');
      const session = await trx.withSchema('admin').table('staffSessions').where({ id: identity.sessionId, userId: identity.userId })
        .forShare().first<{ createdAt: Date; updatedAt: Date; expiresAt: Date }>('createdAt', 'updatedAt', 'expiresAt');
      if (!staff || staff.disabledAt || staff.email.toLowerCase() !== identity.accessEmail.toLowerCase() || !session ||
        session.expiresAt.getTime() <= Date.now() || !isAdminSessionWithinLimits(session.createdAt, session.updatedAt)) {
        return { denied: 401 as const };
      }
      const assigned = await trx.withSchema('admin').table('staffRoleAssignments').where({ userId: identity.userId })
        .whereNull('revokedAt').forShare().first<{ role: string }>('role');
      const parsedRole = staffRoleIdSchema.safeParse(assigned?.role);
      const role = parsedRole.success ? parsedRole.data : null;
      if (!role || !staffRolePermissions[role].includes('admin.settings.read') ||
        (action !== 'read' && !staffRolePermissions[role].includes('admin.settings.write'))) {
        await appendAdminAuditEvent(trx, {
          staffUserId: identity.userId, staffRole: role ?? 'bootstrap', action: 'legal.change.access_denied',
          targetType: 'legal_change', targetId: action, after: { requestedAction: action, assignedRole: role },
          userAgent: context.userAgent,
        });
        return { denied: 403 as const };
      }
      const value = await callback(trx, role);
      if (session.expiresAt.getTime() <= Date.now() || !isAdminSessionWithinLimits(session.createdAt, session.updatedAt)) {
        throw new AdminLegalPublicationError('Your admin session expired during the request. Sign in again.', 401);
      }
      return { value };
    });
    if ('denied' in result) throw new AdminLegalPublicationError(
      result.denied === 401 ? 'Sign in with your verified staff identity.' : 'Your current role cannot manage legal changes.',
      result.denied,
    );
    return result.value;
  }

  async function rateLimit(trx: Knex.Transaction, identity: AdminLegalPublicationIdentity) {
    const key = `staff-actions:${identity.userId}`;
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [key]);
    const row = await trx.withSchema('admin').table('staffRateLimits').where({ key })
      .first<{ count: number; lastRequest: string }>('count', 'lastRequest');
    const now = Date.now();
    if (row && now - Number(row.lastRequest) < 15 * 60_000 && row.count >= 30) {
      throw new AdminLegalPublicationError('Too many admin verification attempts. Try again in 15 minutes.', 429);
    }
    const count = row && now - Number(row.lastRequest) < 15 * 60_000 ? row.count + 1 : 1;
    await trx.withSchema('admin').table('staffRateLimits').insert({
      id: key, key, count, lastRequest: count === 1 ? now : row!.lastRequest,
    }).onConflict('key').merge(['count', 'lastRequest']);
  }

  async function read(identity: AdminLegalPublicationIdentity, context: Context = {}) {
    return authorized(identity, context, async (trx, role) => {
      const publicOrigin = getAdminLegalPublicOrigin();
      const { rows } = await trx.raw<{ rows: { result: unknown }[] }>(
        'SELECT public.admin_legal_changes(?) AS result', [publicOrigin],
      );
      const model = adminLegalReadModelSchema.parse(rows[0]?.result);
      const canManage = staffRolePermissions[role].includes('admin.settings.write');
      const methods: ('passkey' | 'totp')[] = [];
      if (canManage) {
        if (await trx.withSchema('admin').table('staffPasskeys').where({ userId: identity.userId }).first('id')) methods.push('passkey');
        if (await trx.withSchema('admin').table('staffTwoFactors').where({ userId: identity.userId, verified: true }).first('id')) methods.push('totp');
      }
      const options = model.documents.map(({ id, kind, version }) => ({
        id, kind, version, href: `/legal-changes/documents/${id}`,
      }));
      const document = (id: string | null, kind: 'terms' | 'privacy') => {
        const found = options.find(item => item.id === id && item.kind === kind);
        if (!found) throw Error('Configured legal document is unavailable.');
        return { id: found.id, version: found.version, href: found.href };
      };
      if (!model.enabled) return { enabled: false as const };
      const current = { terms: document(model.termsDocumentId, 'terms'), privacy: document(model.privacyDocumentId, 'privacy') };
      const upcoming = model.upcoming ? {
        ...model.upcoming,
        terms: document(model.upcoming.termsDocumentId, 'terms'),
        privacy: document(model.upcoming.privacyDocumentId, 'privacy'),
        publicOrigin,
      } : null;
      return {
        enabled: true as const, current, upcoming, canManage, methods,
        available: {
          terms: options.filter(item => item.kind === 'terms'),
          privacy: options.filter(item => item.kind === 'privacy'),
        },
      };
    }, 'read');
  }

  async function readDocument(identity: AdminLegalPublicationIdentity, documentId: unknown, context: Context = {}) {
    const id = adminLegalNoticeCorrectionReviewSchema.shape.deliveryId.safeParse(documentId);
    if (!id.success) throw new AdminLegalPublicationError('Invalid document ID.');
    return authorized(identity, context, async trx => {
      const { rows } = await trx.raw<{ rows: { snapshot: unknown; version: string; kind: string }[] }>(
        'SELECT * FROM public.admin_legal_document(?::uuid)', [id.data],
      );
      const row = rows[0];
      if (!row) throw new AdminLegalPublicationError('Document unavailable.', 404);
      return { snapshot: legalDocumentSnapshotSchema.parse(row.snapshot), version: row.version, kind: row.kind };
    }, 'read');
  }

  async function challenge(trx: Knex.Transaction, identity: AdminLegalPublicationIdentity, token: string) {
    if (!/^[\w-]{43}$/.test(token)) throw new AdminLegalPublicationError('Invalid legal change verification.', 401);
    const row = await trx.withSchema('admin').table('staffActionChallenges').where({
      id: invitationTokenHash(token), userId: identity.userId, sessionId: identity.sessionId,
    }).forUpdate().first<Challenge>();
    const input = adminLegalActionChallengeSchema.safeParse(row?.input);
    if (!row || !input.success || row.consumedAt || row.expiresAt.getTime() <= Date.now() ||
      (row.attempts >= 5 && !row.verifiedAt)) {
      throw new AdminLegalPublicationError('Legal change verification expired or was already used. Start again.', 409);
    }
    return { ...row, input: input.data };
  }

  async function assertChange(trx: Knex.Transaction, input: AdminLegalPublicationConfirmation) {
    if (input.publicOrigin !== getAdminLegalPublicOrigin()) throw new AdminLegalPublicationError('The public origin changed. Refresh and review again.', 409);
    const change = await readPublicLegalChange(trx, input.changeId);
    if (!change || change.status !== 'scheduled' || change.termsDocumentId !== input.termsDocumentId ||
      change.privacyDocumentId !== input.privacyDocumentId) {
      throw new AdminLegalPublicationError('The published change is no longer available. Refresh and review again.', 409);
    }
  }

  async function issueChallenge(trx: Knex.Transaction, identity: AdminLegalPublicationIdentity, input: AdminLegalActionChallenge) {
    const passkeys = await trx.withSchema('admin').table('staffPasskeys').where({ userId: identity.userId })
      .select<{ credentialID: string }[]>('credentialID');
    const totp = await trx.withSchema('admin').table('staffTwoFactors').where({ userId: identity.userId, verified: true }).first('id');
    if (!passkeys.length && !totp) throw new AdminLegalPublicationError('Enroll a passkey or authenticator app before changing legal documents.', 409);
    const options = await generateAuthenticationOptions({
      rpID: getAdminAuthConfiguration().rpID, userVerification: 'required',
      allowCredentials: passkeys.map(key => ({ id: key.credentialID })),
    });
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    await trx.withSchema('admin').table('staffActionChallenges').where({ sessionId: identity.sessionId })
      .whereNull('consumedAt').update({ consumedAt: now });
    await trx.withSchema('admin').table('staffActionChallenges').insert({
      id: invitationTokenHash(token), userId: identity.userId, sessionId: identity.sessionId,
      input, challenge: options.challenge, createdAt: now, expiresAt: new Date(now.getTime() + 5 * 60_000),
    });
    return adminPlatformSettingsStartSchema.parse({ token, options });
  }

  async function start(identity: AdminLegalPublicationIdentity, input: unknown, context: Context = {}) {
    const parsed = adminLegalPublicationConfirmationSchema.safeParse(input);
    if (!parsed.success) throw new AdminLegalPublicationError('Confirm that you reviewed the public notice and changed documents.');
    return authorized(identity, context, async trx => {
      await rateLimit(trx, identity);
      await assertChange(trx, parsed.data);
      return issueChallenge(trx, identity, { ...parsed.data, kind: 'legal_publication_confirmation' });
    });
  }

  async function startCancellation(identity: AdminLegalPublicationIdentity, input: unknown, context: Context = {}) {
    const parsed = adminLegalChangeCancellationSchema.safeParse(input);
    if (!parsed.success) throw new AdminLegalPublicationError('Provide a scheduled change and reason for cancellation.');
    return authorized(identity, context, async trx => {
      await rateLimit(trx, identity);
      const change = await readPublicLegalChange(trx, parsed.data.changeId);
      if (!change || change.status !== 'scheduled') {
        throw new AdminLegalPublicationError('The published change is no longer scheduled. Refresh and review again.', 409);
      }
      return issueChallenge(trx, identity, { ...parsed.data, kind: 'legal_change_cancellation' });
    }, 'cancel');
  }

  async function startSchedule(identity: AdminLegalPublicationIdentity, input: unknown, context: Context = {}) {
    const parsed = adminLegalChangeScheduleSchema.safeParse(input);
    if (!parsed.success) throw new AdminLegalPublicationError('Provide valid document versions, timing and a reason for the change.');
    return authorized(identity, context, async trx => {
      await rateLimit(trx, identity);
      return issueChallenge(trx, identity, { ...parsed.data, kind: 'legal_change_schedule', changeId: randomUUID() });
    }, 'schedule');
  }

  async function correctionReview(trx: Knex.Transaction, deliveryId: string) {
    const { rows } = await trx.raw<{ rows: unknown[] }>(
      'SELECT * FROM public.legal_notice_correction_review(?::uuid)', [deliveryId],
    );
    const review = adminLegalNoticeCorrectionReviewSchema.safeParse(rows[0]);
    if (!review.success) throw new AdminLegalPublicationError('The notice is unavailable for correction.', 409);
    return review.data;
  }

  async function reviewCorrection(identity: AdminLegalPublicationIdentity, deliveryId: unknown, context: Context = {}) {
    const parsed = adminLegalNoticeCorrectionReviewSchema.shape.deliveryId.safeParse(deliveryId);
    if (!parsed.success) throw new AdminLegalPublicationError('Provide a valid notice delivery ID.');
    return authorized(identity, context, async (trx, role) => {
      await rateLimit(trx, identity);
      const review = await correctionReview(trx, parsed.data);
      await appendAdminAuditEvent(trx, {
        staffUserId: identity.userId, staffRole: role, action: 'legal.notice.reviewed',
        targetType: 'legal_notice', targetId: parsed.data, after: { changeId: review.changeId, issue: review.issue },
        userAgent: context.userAgent,
      });
      return review;
    }, 'correct');
  }

  async function startCorrection(identity: AdminLegalPublicationIdentity, input: unknown, context: Context = {}) {
    const parsed = adminLegalNoticeCorrectionSchema.safeParse(input);
    if (!parsed.success) throw new AdminLegalPublicationError('Review the notice, a valid account email, and duplicate-delivery risk.');
    return authorized(identity, context, async trx => {
      await rateLimit(trx, identity);
      const current = await correctionReview(trx, parsed.data.deliveryId);
      if (current.changeId !== parsed.data.changeId || current.userId !== parsed.data.userId ||
        current.issue !== parsed.data.issue || current.currentEmail !== parsed.data.currentEmail ||
        current.previousEmail !== parsed.data.previousEmail) {
        throw new AdminLegalPublicationError('The notice changed. Review it again.', 409);
      }
      return issueChallenge(trx, identity, {
        ...parsed.data, kind: 'legal_notice_correction', correctionId: randomUUID(), newDeliveryId: randomUUID(),
      });
    }, 'correct');
  }

  async function verifyFactor(identity: AdminLegalPublicationIdentity, token: string, factor: AdminActionFactor, context: Context = {}) {
    const result = await authorized(identity, context, async trx => {
      await rateLimit(trx, identity);
      const row = await challenge(trx, identity, token);
      if (row.verifiedAt) throw new AdminLegalPublicationError('This verification is already complete.', 409);
      await trx.withSchema('admin').table('staffActionChallenges').where({ id: row.id }).increment('attempts', 1);
      if (!await verifyAdminActionFactor(trx, identity.userId, row.challenge, factor)) {
        return { error: 'Second-factor verification failed or the code was already used.' };
      }
      if (row.expiresAt.getTime() <= Date.now()) return { error: 'Legal change verification expired. Start a new review.' };
      await trx.withSchema('admin').table('staffActionChallenges').where({ id: row.id }).update({ verifiedAt: new Date() });
      return { verified: true as const };
    }, 'verify');
    if ('error' in result && typeof result.error === 'string') throw new AdminLegalPublicationError(result.error, 422);
    return result;
  }

  async function commit(identity: AdminLegalPublicationIdentity, token: string, context: Context = {}) {
    return authorized(identity, context, async (trx, role) => {
      const row = await challenge(trx, identity, token);
      if (!row.verifiedAt) throw new AdminLegalPublicationError('Verify your second factor before confirming.', 409);
      if (row.input.kind !== 'legal_publication_confirmation') throw new AdminLegalPublicationError('This verification is for a different action.', 409);
      await assertChange(trx, row.input);
      const event = await appendAdminAuditEvent(trx, {
        staffUserId: identity.userId, staffRole: role, action: 'legal.publication.confirmed',
        targetType: 'legal_change', targetId: row.input.changeId,
        after: { challengeId: row.id, publicOrigin: row.input.publicOrigin,
          termsDocumentId: row.input.termsDocumentId, privacyDocumentId: row.input.privacyDocumentId },
        userAgent: context.userAgent,
      });
      const { rows: [{ confirmedAt }] } = await trx.raw<{ rows: { confirmedAt: Date }[] }>(
        'SELECT public.confirm_legal_publication(?, ?) AS "confirmedAt"', [row.id, event.id],
      );
      return { confirmedAt: confirmedAt.toISOString() };
    });
  }

  async function commitCancellation(identity: AdminLegalPublicationIdentity, token: string, context: Context = {}) {
    return authorized(identity, context, async (trx, role) => {
      const row = await challenge(trx, identity, token);
      if (!row.verifiedAt) throw new AdminLegalPublicationError('Verify your second factor before cancelling.', 409);
      if (row.input.kind !== 'legal_change_cancellation') throw new AdminLegalPublicationError('This verification is for a different action.', 409);
      const change = await readPublicLegalChange(trx, row.input.changeId);
      if (!change || change.status !== 'scheduled') {
        throw new AdminLegalPublicationError('The published change is no longer scheduled. Refresh and review again.', 409);
      }
      const event = await appendAdminAuditEvent(trx, {
        staffUserId: identity.userId, staffRole: role, action: 'legal.change.cancelled',
        targetType: 'legal_change', targetId: row.input.changeId, reason: row.input.reason,
        after: { challengeId: row.id }, userAgent: context.userAgent,
      });
      await trx.raw('SELECT public.cancel_legal_change(?, ?)', [row.id, event.id]);
      return { cancelled: true as const };
    }, 'cancel');
  }

  async function commitSchedule(identity: AdminLegalPublicationIdentity, token: string, context: Context = {}) {
    return authorized(identity, context, async (trx, role) => {
      const row = await challenge(trx, identity, token);
      if (!row.verifiedAt) throw new AdminLegalPublicationError('Verify your second factor before scheduling.', 409);
      if (row.input.kind !== 'legal_change_schedule') throw new AdminLegalPublicationError('This verification is for a different action.', 409);
      const { changeId, termsDocumentId, privacyDocumentId, expectedCurrent, effectiveAt, mode, urgentBasis, reason } = row.input;
      const event = await appendAdminAuditEvent(trx, {
        staffUserId: identity.userId, staffRole: role, action: 'legal.change.scheduled',
        targetType: 'legal_change', targetId: changeId, reason,
        after: { challengeId: row.id, termsDocumentId, privacyDocumentId, expectedCurrent,
          effectiveAt, mode, urgentBasis: urgentBasis ?? null }, userAgent: context.userAgent,
      });
      await trx.raw('SELECT public.schedule_legal_change(?, ?)', [row.id, event.id]);
      return { changeId };
    }, 'schedule');
  }

  async function commitCorrection(identity: AdminLegalPublicationIdentity, token: string, context: Context = {}) {
    return authorized(identity, context, async (trx, role) => {
      const row = await challenge(trx, identity, token);
      if (!row.verifiedAt) throw new AdminLegalPublicationError('Verify your second factor before retrying.', 409);
      if (row.input.kind !== 'legal_notice_correction') throw new AdminLegalPublicationError('This verification is for a different action.', 409);
      const { deliveryId, changeId, issue, reason, newDeliveryId } = row.input;
      const event = await appendAdminAuditEvent(trx, {
        staffUserId: identity.userId, staffRole: role, action: 'legal.notice.corrected',
        targetType: 'legal_notice', targetId: deliveryId, reason,
        after: { challengeId: row.id, changeId, issue, newDeliveryId }, userAgent: context.userAgent,
      });
      await trx.raw('SELECT public.correct_legal_notice(?, ?)', [row.id, event.id]);
      return { newDeliveryId };
    }, 'correct');
  }

  return { read, readDocument, start, startCancellation, startSchedule, reviewCorrection, startCorrection,
    verifyFactor, commit, commitCancellation, commitSchedule, commitCorrection };
}
