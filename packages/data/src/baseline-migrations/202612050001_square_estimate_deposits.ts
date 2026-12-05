import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('estimates', table => {
    table.uuid('squareDepositRevision');
  });
  const name = 'squareEstimateCheckouts';
  await db.schema.createTable(name, table => {
    table.uuid('workspaceId').notNullable();
    table.uuid('estimateId').notNullable();
    table.primary(['workspaceId', 'estimateId']);
    table.foreign('estimateId').references('id').inTable('estimates').onDelete('CASCADE');
    table.text('snapshotHash').notNullable();
    table.uuid('connectionRevision').notNullable();
    table.text('merchantId').notNullable();
    table.text('locationId').notNullable();
    table.text('customerId');
    table.text('orderId');
    table.text('squareInvoiceId');
    table.integer('squareVersion');
    table.boolean('publishStarted').notNullable().defaultTo(false);
    table.text('paymentUrl');
    table.text('status').notNullable().defaultTo('queued');
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('availableAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("status IN ('queued', 'ready', 'failed', 'cancelled')");
    table.check('("squareInvoiceId" IS NULL) = ("squareVersion" IS NULL)');
    table.check("status <> 'ready' OR \"paymentUrl\" IS NOT NULL");
  });
  await db.raw(`CREATE INDEX square_estimate_checkouts_ready ON "squareEstimateCheckouts" ("availableAt") WHERE status = 'queued'`);
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [name]);
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [name, role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT ON ?? TO salesmora_web', [name]);
  if (roles.includes('salesmora_worker')) {
    await db.raw('GRANT SELECT, UPDATE ON ?? TO salesmora_worker', [name]);
  }
}

export async function down() {
  throw new Error('Square estimate checkout migrations are forward-only.');
}
