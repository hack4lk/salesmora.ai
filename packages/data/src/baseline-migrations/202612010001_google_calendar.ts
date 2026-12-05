import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('workspaceGoogleCalendars', table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('revision').notNullable();
    table.text('credential').notNullable();
    table.boolean('enabled').notNullable().defaultTo(false);
    table.text('calendarId');
    table.text('calendarName');
  });
  const table = 'workspaceGoogleCalendars';
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON ?? TO salesmora_web', [table]);
}

export async function down() {
  throw new Error('Google Calendar connection migrations are forward-only.');
}
