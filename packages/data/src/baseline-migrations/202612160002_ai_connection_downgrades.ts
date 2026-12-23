import type { Knex } from 'knex';

export async function up(db: Knex) {
  // Billing can reconcile outside the web role. Allow only this trigger to clear
  // the affected workspace, without granting billing roles access to OAuth data.
  await db.raw(`
    SET LOCAL lock_timeout = '5s';
    CREATE FUNCTION public.disconnect_ai_on_downgrade() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      DELETE FROM public."aiConnections" WHERE "workspaceId" = OLD."workspaceId";
      RETURN NULL;
    END;
    $$;
    REVOKE ALL ON FUNCTION public.disconnect_ai_on_downgrade() FROM PUBLIC;
    CREATE TRIGGER disconnect_ai_on_downgrade
      AFTER UPDATE OF plan ON public."workspaceSubscriptions"
      FOR EACH ROW WHEN (
        (OLD.plan = 'premium' AND NEW.plan IN ('standard', 'starter', 'free'))
        OR (OLD.plan = 'standard' AND NEW.plan IN ('starter', 'free'))
      )
      EXECUTE FUNCTION public.disconnect_ai_on_downgrade();
  `);
}

export async function down() {
  throw new Error('AI connection downgrade enforcement is a forward-only migration.');
}
