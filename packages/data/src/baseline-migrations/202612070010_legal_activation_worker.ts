import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.activate_due_legal_change(site text)
    RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      settings public."legalGateSettings"%ROWTYPE;
      change public."legalDocumentChanges"%ROWTYPE;
      eligible boolean;
    BEGIN
      IF site IS NULL OR length(site) = 0 THEN RAISE EXCEPTION 'Public legal origin is required'; END IF;
      SELECT * INTO settings FROM public."legalGateSettings" WHERE id = 1 FOR UPDATE;
      IF NOT FOUND OR NOT settings.enabled THEN RETURN NULL; END IF;
      SELECT * INTO change FROM public."legalDocumentChanges" WHERE status = 'scheduled' FOR UPDATE;
      IF NOT FOUND THEN RETURN NULL; END IF;
      IF settings."termsDocumentId" IS DISTINCT FROM change."previousTermsDocumentId"
        OR settings."privacyDocumentId" IS DISTINCT FROM change."previousPrivacyDocumentId"
      THEN RAISE EXCEPTION 'Current documents no longer match the scheduled change'; END IF;
      SELECT change."effectiveAt" <= clock_timestamp()
        AND EXISTS (SELECT 1 FROM public."legalChangePublications" p WHERE p."changeId" = change.id)
        AND (change.mode = 'urgent' OR (
          EXISTS (SELECT 1 FROM public."legalPublicationConfirmations" v
            WHERE v."changeId" = change.id AND v.origin = site
              AND v."confirmedAt" <= clock_timestamp() - interval '720 hours')
          AND NOT EXISTS (SELECT 1 FROM public."legalChangeRecipients" r WHERE r."changeId" = change.id
            AND (r."deliveryStatus" <> 'accepted'
              OR r."providerAcceptedAt" IS NULL
              OR r."providerAcceptedAt" > clock_timestamp() - interval '720 hours'))
        )) INTO eligible;
      IF NOT eligible THEN RETURN NULL; END IF;
      UPDATE public."legalGateSettings" SET "termsDocumentId" = change."termsDocumentId",
        "privacyDocumentId" = change."privacyDocumentId" WHERE id = 1;
      UPDATE public."legalDocumentChanges" SET status = 'activated' WHERE id = change.id;
      RETURN change.id;
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.activate_due_legal_change(text) FROM PUBLIC');
  const roles = await db('pg_roles').where({ rolname: 'salesmora_worker' }).pluck<string[]>('rolname');
  if (roles.length) await db.raw('GRANT EXECUTE ON FUNCTION public.activate_due_legal_change(text) TO salesmora_worker');
}

export async function down() {
  throw new Error('Legal activation worker migrations are forward-only.');
}
