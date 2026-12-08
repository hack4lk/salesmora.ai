import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
  await db.schema.createTable('legalDocumentVersions', table => {
    table.uuid('id').primary();
    table.text('kind').notNullable();
    table.text('version').notNullable();
    table.jsonb('snapshot').notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("kind IN ('terms', 'privacy')");
    table.unique(['kind', 'version']);
    table.unique(['id', 'kind']);
  });
  await db.schema.createTable('legalAcceptanceEvents', table => {
    table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
    table.text('userId').notNullable().index();
    table.text('email').notNullable();
    table.text('source').notNullable();
    table.timestamp('acceptedAt', { useTz: true }).notNullable();
    table.timestamp('recordedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.text('legacyTermsVersion');
    table.uuid('termsDocumentId');
    table.text('termsKind').notNullable().defaultTo('terms');
    table.uuid('privacyDocumentId');
    table.text('privacyKind').notNullable().defaultTo('privacy');
    table.check(`"termsKind" = 'terms' AND "privacyKind" = 'privacy'`);
    table.check(`(source IN ('legacy_backfill', 'legacy_registration') AND "legacyTermsVersion" IS NOT NULL
      AND "termsDocumentId" IS NULL AND "privacyDocumentId" IS NULL)
      OR (source = 'explicit' AND "legacyTermsVersion" IS NULL
      AND "termsDocumentId" IS NOT NULL AND "privacyDocumentId" IS NOT NULL)`);
    table.foreign(['termsDocumentId', 'termsKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
    table.foreign(['privacyDocumentId', 'privacyKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
  });
  await db.schema.createTable('legalAccountDeletions', table => {
    table.text('userId').primary();
    table.timestamp('deletedAt', { useTz: true }).notNullable();
    table.index(['deletedAt', 'userId']);
  });
  await db.raw(`
    INSERT INTO "legalAcceptanceEvents" ("userId", email, source, "acceptedAt", "legacyTermsVersion")
    SELECT id, email, 'legacy_backfill', "termsAcceptedAt", "termsVersion" FROM users
  `);
  await db.raw(`
    CREATE FUNCTION legal_capture_legacy_registration() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      INSERT INTO public."legalAcceptanceEvents" ("userId", email, source, "acceptedAt", "legacyTermsVersion")
      VALUES (NEW.id, NEW.email, 'legacy_registration', NEW."termsAcceptedAt", NEW."termsVersion");
      RETURN NEW;
    END $$
  `);
  await db.raw(`
    CREATE FUNCTION legal_capture_account_deletion() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      INSERT INTO public."legalAccountDeletions" ("userId", "deletedAt")
      VALUES (OLD.id, clock_timestamp());
      RETURN OLD;
    END $$
  `);
  await db.raw(`
    CREATE FUNCTION legal_evidence_immutable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'legalAcceptanceEvents' AND EXISTS (
        SELECT 1 FROM public."legalAccountDeletions" d
        WHERE d."userId" = OLD."userId"
          AND ((d."deletedAt" AT TIME ZONE 'UTC') + interval '2 years') AT TIME ZONE 'UTC' <= clock_timestamp()
      ) THEN RETURN OLD; END IF;
      IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'legalAccountDeletions'
        AND ((OLD."deletedAt" AT TIME ZONE 'UTC') + interval '2 years') AT TIME ZONE 'UTC' <= clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM public."legalAcceptanceEvents" e WHERE e."userId" = OLD."userId")
      THEN RETURN OLD; END IF;
      RAISE EXCEPTION 'Legal evidence is immutable until its retention period expires';
    END $$
  `);
  await db.raw(`
    CREATE FUNCTION purge_expired_legal_evidence() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE account record; removed integer := 0;
    BEGIN
      FOR account IN
        SELECT "userId" FROM public."legalAccountDeletions"
        WHERE (("deletedAt" AT TIME ZONE 'UTC') + interval '2 years') AT TIME ZONE 'UTC' <= clock_timestamp()
        ORDER BY "deletedAt", "userId" LIMIT 100 FOR UPDATE SKIP LOCKED
      LOOP
        DELETE FROM public."legalAcceptanceEvents" WHERE "userId" = account."userId";
        DELETE FROM public."legalAccountDeletions" WHERE "userId" = account."userId";
        removed := removed + 1;
      END LOOP;
      RETURN removed;
    END $$
  `);
  for (const name of ['legal_capture_legacy_registration', 'legal_capture_account_deletion',
    'legal_evidence_immutable', 'purge_expired_legal_evidence']) {
    await db.raw('REVOKE ALL ON FUNCTION ??() FROM PUBLIC', [`public.${name}`]);
  }
  await db.raw('CREATE TRIGGER legal_capture_registration AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION legal_capture_legacy_registration()');
  await db.raw('CREATE TRIGGER legal_capture_deletion AFTER DELETE ON users FOR EACH ROW EXECUTE FUNCTION legal_capture_account_deletion()');
  for (const table of ['legalDocumentVersions', 'legalAcceptanceEvents', 'legalAccountDeletions']) {
    await db.raw('CREATE TRIGGER legal_immutable BEFORE UPDATE OR DELETE ON ?? FOR EACH ROW EXECUTE FUNCTION legal_evidence_immutable()', [table]);
  }
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'])
    .pluck<string[]>('rolname');
  for (const table of ['legalDocumentVersions', 'legalAcceptanceEvents', 'legalAccountDeletions']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
  }
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT ON ?? TO ??', ['legalDocumentVersions', 'salesmora_web']);
  if (roles.includes('salesmora_worker')) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.purge_expired_legal_evidence() TO salesmora_worker');
  }
}

export async function down() {
  throw new Error('Legal evidence migrations are forward-only.');
}
