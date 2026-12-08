import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('legalPublicationConfirmations', table => {
    table.uuid('changeId').notNullable().references('changeId').inTable('legalChangePublications');
    table.timestamp('confirmedAt', { useTz: true }).notNullable();
    table.text('origin').notNullable();
    table.primary(['changeId', 'origin']);
  });
  await db.schema.createTable('legalNoticeCorrections', table => {
    table.uuid('id').primary();
    table.uuid('changeId').notNullable();
    table.text('userId').notNullable();
    table.uuid('previousDeliveryId').notNullable().unique();
    table.text('previousIssue').notNullable();
    table.text('previousEmail');
    table.jsonb('previousMessage');
    table.timestamp('firstAttemptAt', { useTz: true });
    table.integer('attempts').notNullable();
    table.text('actorId').notNullable();
    table.text('reason').notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(['changeId', 'userId']).references(['changeId', 'userId'])
      .inTable('legalChangeRecipients').onDelete('CASCADE');
    table.check(`length(trim("actorId")) > 0 AND length(trim(reason)) > 0`);
  });
  await db.raw(`
    CREATE FUNCTION public.legal_safeguard_immutable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'legalNoticeCorrections'
        AND NOT EXISTS (SELECT 1 FROM public."legalChangeRecipients" r WHERE r."changeId" = OLD."changeId" AND r."userId" = OLD."userId")
      THEN RETURN OLD; END IF;
      RAISE EXCEPTION 'Legal safeguard records are immutable';
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.legal_safeguard_immutable() FROM PUBLIC');
  for (const table of ['legalPublicationConfirmations', 'legalNoticeCorrections']) {
    await db.raw('CREATE TRIGGER legal_safeguard_immutable BEFORE UPDATE OR DELETE ON ?? FOR EACH ROW EXECUTE FUNCTION public.legal_safeguard_immutable()', [table]);
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
  }
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'])
    .pluck<string[]>('rolname');
  for (const role of roles) {
    for (const table of ['legalPublicationConfirmations', 'legalNoticeCorrections']) {
      await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
    }
  }
}

export async function down() {
  throw new Error('Legal activation safeguard migrations are forward-only.');
}
