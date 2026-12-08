import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.legal_notice_correction_review(delivery_id uuid)
    RETURNS TABLE ("deliveryId" uuid, "changeId" uuid, "userId" text, issue text,
      "currentEmail" text, "previousEmail" text)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT r."deliveryId", r."changeId", r."userId", r."deliveryIssue", u.email, r."deliveryEmail"
      FROM public."legalChangeRecipients" r
      JOIN public."legalDocumentChanges" c ON c.id = r."changeId"
      JOIN public.users u ON u.id = r."userId"
      WHERE r."deliveryId" = delivery_id AND r."deliveryStatus" = 'needs_attention'
        AND (c.status = 'scheduled' OR (c.status = 'activated' AND c.mode = 'urgent'))
    $$;

    CREATE FUNCTION public.correct_legal_notice(challenge_id text, audit_id text)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      challenge admin."staffActionChallenges"%ROWTYPE;
      recipient public."legalChangeRecipients"%ROWTYPE;
      current_email text;
      delivery_id uuid;
      correction_id uuid;
      new_delivery_id uuid;
      correction_reason text;
    BEGIN
      SELECT * INTO challenge FROM admin."staffActionChallenges" WHERE id = challenge_id FOR UPDATE;
      IF NOT FOUND OR challenge."verifiedAt" IS NULL OR challenge."verifiedAt" < challenge."createdAt"
        OR challenge."verifiedAt" > clock_timestamp() OR challenge."consumedAt" IS NOT NULL
        OR challenge."expiresAt" <= clock_timestamp() OR challenge.attempts < 1 OR challenge.attempts > 5
        OR NOT (challenge.input @> '{"kind":"legal_notice_correction","duplicateRiskAcknowledged":true}'::jsonb)
      THEN RAISE EXCEPTION 'Invalid notice correction challenge'; END IF;
      delivery_id := (challenge.input->>'deliveryId')::uuid;
      correction_id := (challenge.input->>'correctionId')::uuid;
      new_delivery_id := (challenge.input->>'newDeliveryId')::uuid;
      correction_reason := challenge.input->>'reason';
      IF delivery_id IS NULL OR correction_id IS NULL OR new_delivery_id IS NULL OR new_delivery_id = delivery_id
        OR correction_reason IS NULL OR length(trim(correction_reason)) = 0
        OR correction_reason <> trim(correction_reason) OR length(correction_reason) > 2000
      THEN RAISE EXCEPTION 'Incomplete notice correction challenge'; END IF;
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
        AND a.action = 'legal.notice.corrected' AND a."targetType" = 'legal_notice'
        AND a."targetId" = delivery_id::text AND a.reason = correction_reason
        AND a."after" = jsonb_build_object('challengeId', challenge_id,
          'changeId', challenge.input->>'changeId', 'issue', challenge.input->>'issue',
          'newDeliveryId', new_delivery_id::text);
      IF NOT FOUND THEN RAISE EXCEPTION 'Notice correction audit record is missing'; END IF;
      SELECT * INTO recipient FROM public."legalChangeRecipients"
      WHERE "deliveryId" = delivery_id FOR UPDATE;
      IF NOT FOUND OR recipient."deliveryStatus" <> 'needs_attention'
        OR recipient."changeId"::text IS DISTINCT FROM challenge.input->>'changeId'
        OR recipient."userId" IS DISTINCT FROM challenge.input->>'userId'
        OR recipient."deliveryIssue" IS DISTINCT FROM challenge.input->>'issue'
        OR recipient."deliveryEmail" IS DISTINCT FROM challenge.input->>'previousEmail'
      THEN RAISE EXCEPTION 'The notice changed; review it again'; END IF;
      PERFORM 1 FROM public."legalDocumentChanges" c WHERE c.id = recipient."changeId"
        AND (c.status = 'scheduled' OR (c.status = 'activated' AND c.mode = 'urgent'))
      FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'The legal change no longer accepts notice corrections'; END IF;
      SELECT email INTO current_email FROM public.users WHERE id = recipient."userId" FOR SHARE;
      IF NOT FOUND OR current_email IS DISTINCT FROM challenge.input->>'currentEmail'
      THEN RAISE EXCEPTION 'The account email changed; review it again'; END IF;
      INSERT INTO public."legalNoticeCorrections"
        (id, "changeId", "userId", "previousDeliveryId", "previousIssue", "previousEmail",
         "previousMessage", "firstAttemptAt", attempts, "actorId", reason)
      VALUES (correction_id, recipient."changeId", recipient."userId", delivery_id,
        recipient."deliveryIssue", recipient."deliveryEmail", recipient."deliveryMessage",
        recipient."firstDeliveryAttemptAt", recipient."deliveryAttempts", challenge."userId", correction_reason);
      UPDATE public."legalChangeRecipients" SET "deliveryId" = new_delivery_id,
        "deliveryStatus" = 'pending', "deliveryIssue" = NULL, "deliveryAttempts" = 0,
        "firstDeliveryAttemptAt" = NULL, "deliveryEmail" = NULL, "deliveryMessage" = NULL,
        "nextDeliveryAt" = clock_timestamp()
      WHERE "changeId" = recipient."changeId" AND "userId" = recipient."userId";
      UPDATE admin."staffActionChallenges" SET "consumedAt" = clock_timestamp() WHERE id = challenge_id;
    END $$;
    REVOKE ALL ON FUNCTION public.legal_notice_correction_review(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.correct_legal_notice(text, text) FROM PUBLIC;
  `);
  const roles = await db('pg_roles').where({ rolname: 'salesmora_admin_app' }).pluck<string[]>('rolname');
  if (roles.length) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.legal_notice_correction_review(uuid) TO salesmora_admin_app');
    await db.raw('GRANT EXECUTE ON FUNCTION public.correct_legal_notice(text, text) TO salesmora_admin_app');
  }
}

export async function down() {
  throw new Error('Legal staff notice correction migrations are forward-only.');
}
