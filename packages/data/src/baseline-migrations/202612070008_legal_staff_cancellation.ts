import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.cancel_legal_change(challenge_id text, audit_id text)
    RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      challenge admin."staffActionChallenges"%ROWTYPE;
      change_id uuid;
      cancellation_reason text;
    BEGIN
      SELECT * INTO challenge FROM admin."staffActionChallenges"
      WHERE id = challenge_id FOR UPDATE;
      IF NOT FOUND OR challenge."verifiedAt" IS NULL OR challenge."verifiedAt" < challenge."createdAt"
        OR challenge."verifiedAt" > clock_timestamp() OR challenge."consumedAt" IS NOT NULL
        OR challenge."expiresAt" <= clock_timestamp() OR challenge.attempts < 1 OR challenge.attempts > 5
        OR challenge.input->>'kind' IS DISTINCT FROM 'legal_change_cancellation'
      THEN RAISE EXCEPTION 'Invalid cancellation challenge'; END IF;
      change_id := (challenge.input->>'changeId')::uuid;
      cancellation_reason := challenge.input->>'reason';
      IF change_id IS NULL OR cancellation_reason IS NULL OR length(trim(cancellation_reason)) = 0
        OR cancellation_reason <> trim(cancellation_reason) OR length(cancellation_reason) > 2000
      THEN RAISE EXCEPTION 'Incomplete cancellation challenge'; END IF;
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
        AND a.action = 'legal.change.cancelled' AND a."targetType" = 'legal_change'
        AND a."targetId" = change_id::text AND a.reason = cancellation_reason
        AND a."after" = jsonb_build_object('challengeId', challenge_id);
      IF NOT FOUND THEN RAISE EXCEPTION 'Cancellation audit record is missing'; END IF;
      UPDATE public."legalDocumentChanges" c SET status = 'cancelled'
      WHERE c.id = change_id AND c.status = 'scheduled'
        AND EXISTS (SELECT 1 FROM public."legalChangePublications" p WHERE p."changeId" = c.id);
      IF NOT FOUND THEN RAISE EXCEPTION 'Published legal change is no longer scheduled'; END IF;
      UPDATE admin."staffActionChallenges" SET "consumedAt" = clock_timestamp() WHERE id = challenge_id;
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.cancel_legal_change(text, text) FROM PUBLIC');
  const roles = await db('pg_roles').where({ rolname: 'salesmora_admin_app' }).pluck<string[]>('rolname');
  if (roles.length) await db.raw('GRANT EXECUTE ON FUNCTION public.cancel_legal_change(text, text) TO salesmora_admin_app');
}

export async function down() {
  throw new Error('Legal staff cancellation migrations are forward-only.');
}
