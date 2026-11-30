import type { Knex } from 'knex';

export async function up(db: Knex) {
  const { rows: [{ schema }] } = await db.raw<{ rows: { schema: string }[] }>('SELECT current_schema() AS schema');
  await db.raw('LOCK TABLE ??, ?? IN SHARE ROW EXCLUSIVE MODE', [`${schema}.users`, `${schema}.accountDeletionRequests`]);
  await db.schema.createTable('userIdentityFingerprints', table => {
    table.string('fingerprint', 64).primary();
    table.check("fingerprint ~ '^[0-9a-f]{64}$'");
  });
  await db.raw(`
    INSERT INTO ?? (fingerprint)
    SELECT DISTINCT encode(sha256(convert_to(id, 'UTF8')), 'hex')
    FROM (SELECT id FROM ?? UNION SELECT "userId" AS id FROM ??) AS identities
  `, [`${schema}.userIdentityFingerprints`, `${schema}.users`, `${schema}.accountDeletionRequests`]);
  await db.raw(`
    CREATE FUNCTION ??() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND NEW.id = OLD.id THEN RETURN NEW; END IF;
      INSERT INTO ?? (fingerprint) VALUES (encode(sha256(convert_to(NEW.id, 'UTF8')), 'hex'));
      RETURN NEW;
    END $$
  `, [`${schema}.reserve_user_identity`, `${schema}.userIdentityFingerprints`]);
  await db.raw('REVOKE ALL ON FUNCTION ??() FROM PUBLIC', [`${schema}.reserve_user_identity`]);
  await db.raw('CREATE TRIGGER reserve_user_identity BEFORE INSERT OR UPDATE OF id ON ?? FOR EACH ROW EXECUTE FUNCTION ??()',
    [`${schema}.users`, `${schema}.reserve_user_identity`]);
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [`${schema}.userIdentityFingerprints`]);
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [`${schema}.userIdentityFingerprints`, role]);

  await db.raw('LOCK TABLE ?? IN ACCESS EXCLUSIVE MODE', [`${schema}.workspaceAITokenBudgets`]);
  await db('workspaceAITokenBudgets').whereNotExists(
    db('workspaces').select(db.raw('1')).whereRaw('?? = ??', ['workspaces.id', 'workspaceAITokenBudgets.workspaceId']),
  ).delete();
  await db.schema.alterTable('workspaceAITokenBudgets', table => {
    table.foreign('workspaceId', 'workspace_ai_budget_workspace_fk').references('id').inTable('workspaces').onDelete('CASCADE');
  });
}

export async function down() {
  throw new Error('Identity and budget cleanup migrations are forward-only.');
}
