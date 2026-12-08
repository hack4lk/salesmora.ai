import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('legalPublicationConfirmations', table => {
    table.text('auditEventId').unique();
  });
  await db.raw(`
    CREATE FUNCTION public.confirm_legal_publication(challenge_id text, audit_id text)
    RETURNS timestamptz
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      challenge admin."staffActionChallenges"%ROWTYPE;
      confirmed timestamptz;
      change_id uuid;
      terms_id uuid;
      privacy_id uuid;
      site text;
    BEGIN
      SELECT * INTO challenge FROM admin."staffActionChallenges"
      WHERE id = challenge_id FOR UPDATE;
      IF NOT FOUND OR challenge."verifiedAt" IS NULL OR challenge."verifiedAt" < challenge."createdAt"
        OR challenge."verifiedAt" > clock_timestamp() OR challenge."consumedAt" IS NOT NULL
        OR challenge."expiresAt" <= clock_timestamp() OR challenge.attempts < 1 OR challenge.attempts > 5
        OR NOT (challenge.input @> '{"kind":"legal_publication_confirmation","attested":true}'::jsonb)
      THEN RAISE EXCEPTION 'Invalid publication confirmation challenge'; END IF;
      change_id := (challenge.input->>'changeId')::uuid;
      terms_id := (challenge.input->>'termsDocumentId')::uuid;
      privacy_id := (challenge.input->>'privacyDocumentId')::uuid;
      site := challenge.input->>'publicOrigin';
      IF change_id IS NULL OR terms_id IS NULL OR privacy_id IS NULL OR site IS NULL OR length(site) = 0
      THEN RAISE EXCEPTION 'Incomplete publication confirmation challenge'; END IF;
      PERFORM 1 FROM admin."staffUsers" u
        JOIN admin."staffSessions" s ON s.id = challenge."sessionId" AND s."userId" = u.id
        JOIN admin."staffRoleAssignments" r ON r."userId" = u.id AND r."revokedAt" IS NULL
      WHERE u.id = challenge."userId" AND u."disabledAt" IS NULL AND r.role = 'super_admin'
        AND (u."accessChangedAt" IS NULL OR s."createdAt" >= u."accessChangedAt")
        AND s."expiresAt" > clock_timestamp()
        AND s."createdAt" <= clock_timestamp() AND s."createdAt" >= clock_timestamp() - interval '8 hours'
        AND s."updatedAt" <= clock_timestamp() AND s."updatedAt" >= clock_timestamp() - interval '30 minutes'
      FOR SHARE OF u, s, r;
      IF NOT FOUND THEN RAISE EXCEPTION 'Staff access is no longer authorized'; END IF;
      PERFORM 1 FROM public."legalDocumentChanges" c
        JOIN public."legalChangePublications" p ON p."changeId" = c.id
      WHERE c.id = change_id AND c.status = 'scheduled'
        AND c."termsDocumentId" = terms_id AND c."privacyDocumentId" = privacy_id
      FOR SHARE OF c;
      IF NOT FOUND THEN RAISE EXCEPTION 'Published legal change is no longer eligible'; END IF;
      PERFORM 1 FROM admin."auditEvents" a
      WHERE a.id = audit_id AND a."staffUserId" = challenge."userId" AND a."staffRole" = 'super_admin'
        AND a.action = 'legal.publication.confirmed' AND a."targetType" = 'legal_change'
        AND a."targetId" = change_id::text
        AND a."after" = jsonb_build_object('challengeId', challenge_id, 'publicOrigin', site,
          'termsDocumentId', terms_id::text, 'privacyDocumentId', privacy_id::text);
      IF NOT FOUND THEN RAISE EXCEPTION 'Publication confirmation audit record is missing'; END IF;
      INSERT INTO public."legalPublicationConfirmations" ("changeId", origin, "confirmedAt", "auditEventId")
      VALUES (change_id, site, clock_timestamp(), audit_id)
      RETURNING "confirmedAt" INTO confirmed;
      UPDATE admin."staffActionChallenges" SET "consumedAt" = clock_timestamp() WHERE id = challenge_id;
      RETURN confirmed;
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.confirm_legal_publication(text, text) FROM PUBLIC');
  const roles = await db('pg_roles').where({ rolname: 'salesmora_admin_app' }).pluck<string[]>('rolname');
  if (roles.length) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.confirm_legal_publication(text, text) TO salesmora_admin_app');
    await db.raw('GRANT EXECUTE ON FUNCTION public.legal_public_change(uuid) TO salesmora_admin_app');
  }
}

export async function down() {
  throw new Error('Legal staff publication migrations are forward-only.');
}
