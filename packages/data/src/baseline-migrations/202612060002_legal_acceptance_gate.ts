import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('legalGateSettings', table => {
    table.integer('id').primary();
    table.boolean('enabled').notNullable().defaultTo(false);
    table.uuid('termsDocumentId');
    table.text('termsKind').notNullable().defaultTo('terms');
    table.uuid('privacyDocumentId');
    table.text('privacyKind').notNullable().defaultTo('privacy');
    table.check('id = 1');
    table.check(`"termsKind" = 'terms' AND "privacyKind" = 'privacy'`);
    table.check(`NOT enabled OR ("termsDocumentId" IS NOT NULL AND "privacyDocumentId" IS NOT NULL)`);
    table.foreign(['termsDocumentId', 'termsKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
    table.foreign(['privacyDocumentId', 'privacyKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
  });
  await db('legalGateSettings').insert({ id: 1 });
  await db.raw(`CREATE UNIQUE INDEX legal_acceptance_explicit_once
    ON "legalAcceptanceEvents" ("userId", "termsDocumentId", "privacyDocumentId") WHERE source = 'explicit'`);
  await db.raw(`
    CREATE FUNCTION legal_gate_status(p_user_id text)
    RETURNS TABLE (enabled boolean, "termsDocumentId" uuid, "privacyDocumentId" uuid, accepted boolean)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT s.enabled, s."termsDocumentId", s."privacyDocumentId",
        EXISTS (SELECT 1 FROM public."legalAcceptanceEvents" e
          WHERE e."userId" = p_user_id AND e.source = 'explicit'
            AND e."termsDocumentId" = s."termsDocumentId" AND e."privacyDocumentId" = s."privacyDocumentId")
      FROM public."legalGateSettings" s WHERE s.id = 1
    $$
  `);
  await db.raw(`
    CREATE FUNCTION record_legal_acceptance(p_user_id text, p_terms uuid, p_privacy uuid)
    RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE settings public."legalGateSettings"%ROWTYPE; account public.users%ROWTYPE;
    BEGIN
      SELECT * INTO settings FROM public."legalGateSettings" WHERE id = 1 FOR SHARE;
      IF NOT FOUND OR NOT settings.enabled OR settings."termsDocumentId" IS DISTINCT FROM p_terms
        OR settings."privacyDocumentId" IS DISTINCT FROM p_privacy THEN RETURN false; END IF;
      SELECT * INTO account FROM public.users WHERE id = p_user_id FOR UPDATE;
      IF NOT FOUND OR account."deletionRequestedAt" IS NOT NULL OR account."suspendedAt" IS NOT NULL
      THEN RETURN false; END IF;
      INSERT INTO public."legalAcceptanceEvents"
        ("userId", email, source, "acceptedAt", "termsDocumentId", "privacyDocumentId")
      VALUES (account.id, account.email, 'explicit', clock_timestamp(), p_terms, p_privacy)
      ON CONFLICT ("userId", "termsDocumentId", "privacyDocumentId") WHERE source = 'explicit' DO NOTHING;
      RETURN true;
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.legal_gate_status(text) FROM PUBLIC');
  await db.raw('REVOKE ALL ON FUNCTION public.record_legal_acceptance(text, uuid, uuid) FROM PUBLIC');
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['legalGateSettings']);
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'])
    .pluck<string[]>('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', ['legalGateSettings', role]);
  if (roles.includes('salesmora_web')) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.legal_gate_status(text) TO salesmora_web');
    await db.raw('GRANT EXECUTE ON FUNCTION public.record_legal_acceptance(text, uuid, uuid) TO salesmora_web');
  }
}

export async function down() {
  throw new Error('Legal acceptance gate migrations are forward-only.');
}
