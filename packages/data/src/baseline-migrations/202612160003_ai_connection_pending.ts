import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  // Better Auth writes consent before exchanging the code. Pending references
  // are unique per member/app and never count against the subscription.
  await db.schema.alterTable('aiConnections', (table) => {
    table.boolean('pending').notNullable().defaultTo(false);
  });
}

export async function down() {
  throw new Error('AI connection consent storage is a forward-only migration.');
}
