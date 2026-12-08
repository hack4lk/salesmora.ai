import type { Knex } from 'knex';

export async function up(db: Knex) {
  // Existing users can replay from the account menu. Only new accounts auto-open.
  await db.schema.alterTable('users', table => {
    table.boolean('featureGuideSeen').notNullable().defaultTo(true);
  });
  await db.raw('ALTER TABLE "users" ALTER COLUMN "featureGuideSeen" SET DEFAULT false');
  if (await db('pg_roles').where({ rolname: 'salesmora_web' }).first('rolname')) {
    await db.raw('GRANT UPDATE ("featureGuideSeen") ON "users" TO salesmora_web');
  }
}

export async function down(db: Knex) {
  await db.schema.alterTable('users', table => table.dropColumn('featureGuideSeen'));
}
