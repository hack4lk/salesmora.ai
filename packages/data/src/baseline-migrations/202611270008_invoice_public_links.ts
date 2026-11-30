import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('invoicePublicLinks', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('invoiceId').notNullable();
    table.integer('linkVersion').notNullable();
    table.string('tokenHash', 64).notNullable().unique();
    table.text('encryptedToken');
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('revokedAt', { useTz: true });
    table.integer('viewCount').notNullable().defaultTo(0);
    table.timestamp('firstViewedAt', { useTz: true });
    table.timestamp('lastViewedAt', { useTz: true });
    table.unique(['workspaceId', 'invoiceId', 'linkVersion']);
    table.foreign(['workspaceId', 'invoiceId'])
      .references(['workspaceId', 'invoiceId']).inTable('invoiceIssuances').onDelete('CASCADE');
    table.index(['workspaceId', 'invoiceId', 'createdAt']);
    table.check(`"tokenHash" ~ '^[0-9a-f]{64}$' AND "linkVersion" > 0 AND "viewCount" >= 0`);
  });
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['invoicePublicLinks']);

  const roles = await db('pg_roles')
    .whereIn('rolname', [
      'salesmora_runtime',
      'salesmora_web',
      'salesmora_worker',
      'salesmora_admin_app',
    ])
    .pluck<string[]>('rolname');
  for (const role of roles) {
    if (role === 'salesmora_admin_app') {
      await db.raw('REVOKE ALL ON ?? FROM ??', ['invoicePublicLinks', role]);
      continue;
    }
    await db.raw('REVOKE DELETE, TRUNCATE ON ?? FROM ??', ['invoicePublicLinks', role]);
    await db.raw('GRANT SELECT, INSERT, UPDATE ON ?? TO ??', ['invoicePublicLinks', role]);
  }

  const { rows: constraints } = await db.raw<{ rows: { conname: string; definition: string }[] }>(`
    SELECT c.conname, pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint AS c
    JOIN pg_class AS r ON r.oid = c.conrelid
    JOIN pg_namespace AS n ON n.oid = r.relnamespace
    WHERE n.nspname = 'admin' AND r.relname = 'featureFlags'
      AND c.contype = 'c'
  `);
  const idConstraint = constraints.find(row => row.definition.includes('estimate.sharing.enabled'));
  if (!idConstraint) throw new Error('The admin feature flag identifier constraint is unavailable.');
  if (!idConstraint.definition.includes('invoice.sharing.enabled')) {
    await db.raw('ALTER TABLE admin."featureFlags" DROP CONSTRAINT ??', [idConstraint.conname]);
    await db.raw(`ALTER TABLE admin."featureFlags"
      ADD CONSTRAINT featureFlags_id_check
      CHECK ("id" IN ('chat.enabled', 'estimate.sharing.enabled', 'invoice.sharing.enabled'))`);
  }
  await db.withSchema('admin').table('featureFlags').insert({
    id: 'invoice.sharing.enabled',
    defaultEnabled: false,
    enabled: false,
    owner: 'Product',
    description: 'Allows workspaces to share issued invoices with customers.',
  }).onConflict('id').ignore();
}

export async function down() {
  throw new Error('Invoice public-link migrations are forward-only.');
}
