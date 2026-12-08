import type { Knex } from 'knex';
import { registrationDocumentsSchema, type RegistrationDocuments } from '@salesmora/contracts';
import { legalDocumentSnapshotSchema } from './legal-evidence';

export type LegalGateStatus =
  | { enabled: false }
  | { enabled: true; termsDocumentId: string; privacyDocumentId: string; accepted: boolean };

export async function readLegalGateStatus(db: Knex, userId: string): Promise<LegalGateStatus> {
  const { rows } = await db.raw<{ rows: {
    enabled: boolean; termsDocumentId: string | null; privacyDocumentId: string | null; accepted: boolean;
  }[] }>('SELECT * FROM public.legal_gate_status(?)', [userId]);
  const state = rows[0];
  if (!state) throw Error('Legal gate configuration is missing');
  if (!state.enabled) return { enabled: false };
  if (!state.termsDocumentId || !state.privacyDocumentId) throw Error('Legal gate documents are missing');
  return { enabled: true, termsDocumentId: state.termsDocumentId, privacyDocumentId: state.privacyDocumentId, accepted: state.accepted };
}

export async function readCurrentLegalDocuments(db: Knex) {
  const { rows } = await db.raw<{ rows: {
    enabled: boolean; termsDocumentId: string | null; privacyDocumentId: string | null;
    termsSnapshot: unknown; privacySnapshot: unknown;
  }[] }>(`
    SELECT s.enabled, s."termsDocumentId", s."privacyDocumentId",
      t.snapshot AS "termsSnapshot", p.snapshot AS "privacySnapshot"
    FROM public.legal_gate_status(?) s
    LEFT JOIN public."legalDocumentVersions" t ON t.id = s."termsDocumentId" AND t.kind = 'terms'
    LEFT JOIN public."legalDocumentVersions" p ON p.id = s."privacyDocumentId" AND p.kind = 'privacy'
  `, ['']);
  const state = rows[0];
  if (!state) throw Error('Legal gate configuration is missing');
  if (!state.enabled && !state.termsDocumentId && !state.privacyDocumentId) return null;
  const documents = registrationDocumentsSchema.parse({
    termsDocumentId: state.termsDocumentId, privacyDocumentId: state.privacyDocumentId,
  });
  if (!state.termsSnapshot || !state.privacySnapshot) throw Error('Registration legal document is missing');
  return {
    documents,
    snapshots: {
      terms: legalDocumentSnapshotSchema.parse(state.termsSnapshot),
      privacy: legalDocumentSnapshotSchema.parse(state.privacySnapshot),
    },
  };
}

export async function readRegistrationDocuments(db: Knex): Promise<RegistrationDocuments | null> {
  const current = await readCurrentLegalDocuments(db);
  return current?.documents ?? null;
}

/** Call only after authenticating the individual and validating their explicit agreement. */
export async function recordLegalAcceptance(db: Knex, userId: string, termsDocumentId: string, privacyDocumentId: string) {
  const { rows: [{ recorded }] } = await db.raw<{ rows: { recorded: boolean }[] }>(
    'SELECT public.record_legal_acceptance(?, ?::uuid, ?::uuid) AS recorded', [userId, termsDocumentId, privacyDocumentId],
  );
  return recorded;
}
