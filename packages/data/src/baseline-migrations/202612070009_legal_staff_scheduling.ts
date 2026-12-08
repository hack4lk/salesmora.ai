import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.schedule_legal_change(challenge_id text, audit_id text)
    RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      challenge admin."staffActionChallenges"%ROWTYPE;
      settings public."legalGateSettings"%ROWTYPE;
      change_id uuid;
      terms_id uuid;
      privacy_id uuid;
      previous_terms uuid;
      previous_privacy uuid;
      effective_at timestamptz;
      change_mode text;
      urgent_basis text;
      change_reason text;
      announced_at timestamptz;
    BEGIN
      SELECT * INTO challenge FROM admin."staffActionChallenges" WHERE id = challenge_id FOR UPDATE;
      IF NOT FOUND OR challenge."verifiedAt" IS NULL OR challenge."verifiedAt" < challenge."createdAt"
        OR challenge."verifiedAt" > clock_timestamp() OR challenge."consumedAt" IS NOT NULL
        OR challenge."expiresAt" <= clock_timestamp() OR challenge.attempts < 1 OR challenge.attempts > 5
        OR challenge.input->>'kind' IS DISTINCT FROM 'legal_change_schedule'
      THEN RAISE EXCEPTION 'Invalid scheduling challenge'; END IF;
      change_id := (challenge.input->>'changeId')::uuid;
      terms_id := (challenge.input->>'termsDocumentId')::uuid;
      privacy_id := (challenge.input->>'privacyDocumentId')::uuid;
      previous_terms := (challenge.input->'expectedCurrent'->>'termsDocumentId')::uuid;
      previous_privacy := (challenge.input->'expectedCurrent'->>'privacyDocumentId')::uuid;
      effective_at := (challenge.input->>'effectiveAt')::timestamptz;
      change_mode := challenge.input->>'mode';
      urgent_basis := challenge.input->>'urgentBasis';
      change_reason := challenge.input->>'reason';
      IF change_id IS NULL OR terms_id IS NULL OR privacy_id IS NULL OR previous_terms IS NULL
        OR previous_privacy IS NULL OR effective_at IS NULL OR change_mode IS NULL OR change_reason IS NULL
        OR length(trim(change_reason)) = 0 OR change_reason <> trim(change_reason) OR length(change_reason) > 2000
        OR NOT ((change_mode = 'normal' AND urgent_basis IS NULL)
          OR (change_mode = 'urgent' AND urgent_basis IS NOT NULL AND urgent_basis IN ('legal', 'security')))
      THEN RAISE EXCEPTION 'Incomplete scheduling challenge'; END IF;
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
      PERFORM 1 FROM admin."auditEvents" a
      WHERE a.id = audit_id AND a."staffUserId" = challenge."userId" AND a."staffRole" = 'super_admin'
        AND a.action = 'legal.change.scheduled' AND a."targetType" = 'legal_change'
        AND a."targetId" = change_id::text AND a.reason = change_reason
        AND a."after" = jsonb_build_object('challengeId', challenge_id,
          'termsDocumentId', terms_id::text, 'privacyDocumentId', privacy_id::text,
          'expectedCurrent', challenge.input->'expectedCurrent', 'effectiveAt', challenge.input->>'effectiveAt',
          'mode', change_mode, 'urgentBasis', urgent_basis);
      IF NOT FOUND THEN RAISE EXCEPTION 'Scheduling audit record is missing'; END IF;
      SELECT * INTO settings FROM public."legalGateSettings" WHERE id = 1 FOR UPDATE;
      IF NOT FOUND OR NOT settings.enabled OR settings."termsDocumentId" IS DISTINCT FROM previous_terms
        OR settings."privacyDocumentId" IS DISTINCT FROM previous_privacy
        OR (terms_id = previous_terms AND privacy_id = previous_privacy)
      THEN RAISE EXCEPTION 'Current documents changed or no new document was selected'; END IF;
      announced_at := clock_timestamp();
      IF effective_at <= announced_at OR (change_mode = 'normal' AND effective_at < announced_at + interval '720 hours')
      THEN RAISE EXCEPTION 'The effective time does not satisfy the legal notice period'; END IF;
      INSERT INTO public."legalDocumentChanges"
        (id, "termsDocumentId", "privacyDocumentId", "previousTermsDocumentId", "previousPrivacyDocumentId",
         "announcedAt", "effectiveAt", mode, "urgentBasis", reason, "approvedBy")
      VALUES (change_id, terms_id, privacy_id, previous_terms, previous_privacy, announced_at,
        effective_at, change_mode, urgent_basis, change_reason, challenge."userId");
      INSERT INTO public."legalChangeRecipients" ("changeId", "userId") SELECT change_id, id FROM public.users;
      INSERT INTO public."legalChangePublications" ("changeId") VALUES (change_id);
      UPDATE admin."staffActionChallenges" SET "consumedAt" = clock_timestamp() WHERE id = challenge_id;
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.schedule_legal_change(text, text) FROM PUBLIC');
  const roles = await db('pg_roles').where({ rolname: 'salesmora_admin_app' }).pluck<string[]>('rolname');
  if (roles.length) await db.raw('GRANT EXECUTE ON FUNCTION public.schedule_legal_change(text, text) TO salesmora_admin_app');
}

export async function down() {
  throw new Error('Legal staff scheduling migrations are forward-only.');
}
