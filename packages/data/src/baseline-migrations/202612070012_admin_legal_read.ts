import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.admin_legal_changes(site text) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT jsonb_build_object(
        'enabled', s.enabled, 'termsDocumentId', s."termsDocumentId", 'privacyDocumentId', s."privacyDocumentId",
        'documents', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'version', d.version)
          ORDER BY d."createdAt", d.id) FROM public."legalDocumentVersions" d), '[]'::jsonb),
        'upcoming', (SELECT jsonb_build_object(
          'id', c.id, 'termsDocumentId', c."termsDocumentId", 'privacyDocumentId', c."privacyDocumentId",
          'announcedAt', c."announcedAt", 'effectiveAt', c."effectiveAt", 'mode', c.mode,
          'publicationConfirmedAt', (SELECT v."confirmedAt" FROM public."legalPublicationConfirmations" v
            WHERE v."changeId" = c.id AND v.origin = site),
          'accepted', (SELECT count(*) FROM public."legalChangeRecipients" r WHERE r."changeId" = c.id AND r."deliveryStatus" = 'accepted'),
          'retryPending', (SELECT count(*) FROM public."legalChangeRecipients" r WHERE r."changeId" = c.id AND r."deliveryStatus" = 'pending'),
          'failed', (SELECT count(*) FROM public."legalChangeRecipients" r WHERE r."changeId" = c.id AND r."deliveryStatus" = 'needs_attention'),
          'held', NOT (s.enabled AND s."termsDocumentId" = c."previousTermsDocumentId"
            AND s."privacyDocumentId" = c."previousPrivacyDocumentId" AND c."effectiveAt" <= clock_timestamp()
            AND EXISTS (SELECT 1 FROM public."legalChangePublications" p WHERE p."changeId" = c.id)
            AND (c.mode = 'urgent' OR (
              EXISTS (SELECT 1 FROM public."legalPublicationConfirmations" v
                WHERE v."changeId" = c.id AND v.origin = site
                  AND v."confirmedAt" <= clock_timestamp() - interval '720 hours')
              AND NOT EXISTS (SELECT 1 FROM public."legalChangeRecipients" r
                WHERE r."changeId" = c.id AND (r."deliveryStatus" <> 'accepted'
                  OR r."providerAcceptedAt" IS NULL
                  OR r."providerAcceptedAt" > clock_timestamp() - interval '720 hours'))
            )))
        ) FROM public."legalDocumentChanges" c WHERE c.status = 'scheduled')
      ) FROM public."legalGateSettings" s WHERE s.id = 1
    $$;
    CREATE FUNCTION public.admin_legal_document(document_id uuid)
    RETURNS TABLE (id uuid, kind text, version text, snapshot jsonb)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT d.id, d.kind, d.version, d.snapshot FROM public."legalDocumentVersions" d WHERE d.id = document_id
    $$;
    REVOKE ALL ON FUNCTION public.admin_legal_changes(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.admin_legal_document(uuid) FROM PUBLIC;
  `);
  const roles = await db('pg_roles').where({ rolname: 'salesmora_admin_app' }).pluck<string[]>('rolname');
  if (roles.length) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.admin_legal_changes(text) TO salesmora_admin_app');
    await db.raw('GRANT EXECUTE ON FUNCTION public.admin_legal_document(uuid) TO salesmora_admin_app');
  }
}

export async function down() {
  throw new Error('Admin legal read migrations are forward-only.');
}
