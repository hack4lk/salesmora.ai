import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('legalDocumentChanges', table => {
    table.uuid('id').primary();
    table.uuid('termsDocumentId').notNullable();
    table.text('termsKind').notNullable().defaultTo('terms');
    table.uuid('privacyDocumentId').notNullable();
    table.text('privacyKind').notNullable().defaultTo('privacy');
    table.uuid('previousTermsDocumentId').notNullable();
    table.uuid('previousPrivacyDocumentId').notNullable();
    table.timestamp('announcedAt', { useTz: true }).notNullable();
    table.timestamp('effectiveAt', { useTz: true }).notNullable();
    table.text('mode').notNullable();
    table.text('urgentBasis');
    table.text('reason').notNullable();
    table.text('approvedBy').notNullable();
    table.text('status').notNullable().defaultTo('scheduled');
    table.check(`"termsKind" = 'terms' AND "privacyKind" = 'privacy'`);
    table.check(`mode IN ('normal', 'urgent') AND length(trim(reason)) > 0 AND length(trim("approvedBy")) > 0`);
    table.check(`(mode = 'normal' AND "urgentBasis" IS NULL) OR
      (mode = 'urgent' AND "urgentBasis" IS NOT NULL AND "urgentBasis" IN ('legal', 'security'))`);
    table.check(`status IN ('scheduled', 'cancelled', 'activated')`);
    table.check(`"effectiveAt" > "announcedAt" AND (mode = 'urgent' OR "effectiveAt" >= "announcedAt" + interval '720 hours')`);
    table.foreign(['termsDocumentId', 'termsKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
    table.foreign(['privacyDocumentId', 'privacyKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
    table.foreign(['previousTermsDocumentId', 'termsKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
    table.foreign(['previousPrivacyDocumentId', 'privacyKind']).references(['id', 'kind']).inTable('legalDocumentVersions');
  });
  await db.raw(`CREATE UNIQUE INDEX legal_one_scheduled_change ON "legalDocumentChanges" ((true)) WHERE status = 'scheduled'`);
  await db.schema.createTable('legalChangeRecipients', table => {
    table.uuid('changeId').notNullable().references('id').inTable('legalDocumentChanges');
    table.text('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.primary(['changeId', 'userId']);
  });
  await db.raw(`
    CREATE FUNCTION legal_change_immutable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.status = 'scheduled' AND NEW.status IN ('cancelled', 'activated')
        AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'Legal change details are immutable';
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.legal_change_immutable() FROM PUBLIC');
  await db.raw('CREATE TRIGGER legal_change_immutable BEFORE UPDATE OR DELETE ON "legalDocumentChanges" FOR EACH ROW EXECUTE FUNCTION legal_change_immutable()');
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'])
    .pluck<string[]>('rolname');
  for (const table of ['legalDocumentChanges', 'legalChangeRecipients']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
  }
}

export async function down() {
  throw new Error('Legal change scheduling migrations are forward-only.');
}
