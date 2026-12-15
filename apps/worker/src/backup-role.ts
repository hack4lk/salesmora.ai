import type { Knex } from '@salesmora/data';

export async function assertReadOnlyBackupRole(db: Knex): Promise<void> {
  const result = await db.raw<{ rows: { unsafe: boolean }[] }>(`
    SELECT (
      r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
      OR pg_has_role(current_user, d.datdba, 'MEMBER')
      OR EXISTS (
        SELECT 1 FROM pg_roles member
        WHERE member.oid <> r.oid AND member.rolname <> 'pg_read_all_data'
          AND pg_has_role(current_user, member.oid, 'MEMBER')
      )
      OR has_database_privilege(current_user, d.oid, 'CREATE')
      OR EXISTS (
        SELECT 1 FROM pg_namespace n
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND has_schema_privilege(current_user, n.oid, 'CREATE')
      )
      OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND (
            (c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND (
                has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
                OR has_any_column_privilege(current_user, c.oid, 'INSERT,UPDATE,REFERENCES')
              ))
            OR (c.relkind = 'S' AND has_sequence_privilege(current_user, c.oid, 'USAGE,UPDATE'))
          )
      )
      OR EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND p.prosecdef AND has_function_privilege(current_user, p.oid, 'EXECUTE')
      )
    ) AS unsafe
    FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
    WHERE r.rolname = current_user
  `);
  if (result.rows.length !== 1 || result.rows[0].unsafe !== false) {
    throw new Error('Production backup database role is not read-only');
  }
}
