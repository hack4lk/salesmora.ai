import type { Knex } from 'knex';
import { grantLegalNoticeWorker } from '../runtime-roles';

export async function up(db: Knex) {
  await db.raw(`
    CREATE FUNCTION public.legal_notice_lock_change(delivery_id uuid)
    RETURNS TABLE(status text, mode text)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT c.status, c.mode FROM public."legalChangeRecipients" r
      JOIN public."legalDocumentChanges" c ON c.id = r."changeId"
      WHERE r."deliveryId" = delivery_id AND r."deliveryStatus" = 'pending'
      FOR SHARE OF c
    $$;
    CREATE FUNCTION public.legal_notice_lock_user(delivery_id uuid)
    RETURNS TABLE(email text)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT u.email FROM public."legalChangeRecipients" r
      JOIN public.users u ON u.id = r."userId"
      WHERE r."deliveryId" = delivery_id AND r."deliveryStatus" = 'pending'
      FOR SHARE OF u
    $$;
    CREATE FUNCTION public.legal_notice_worker_guard() RETURNS trigger
    LANGUAGE plpgsql SET search_path = pg_catalog AS $$
    BEGIN
      IF current_user = 'salesmora_worker' THEN
        IF OLD."deliveryStatus" <> 'pending'
          OR NEW."deliveryAttempts" < OLD."deliveryAttempts"
          OR NEW."deliveryAttempts" > OLD."deliveryAttempts" + 1
        THEN RAISE EXCEPTION 'Invalid worker notice transition'; END IF;
        IF OLD."firstDeliveryAttemptAt" IS NOT NULL AND (
          NEW."firstDeliveryAttemptAt" IS DISTINCT FROM OLD."firstDeliveryAttemptAt"
          OR NEW."deliveryEmail" IS DISTINCT FROM OLD."deliveryEmail"
          OR NEW."deliveryMessage" IS DISTINCT FROM OLD."deliveryMessage"
        ) THEN RAISE EXCEPTION 'Notice request is frozen'; END IF;
        IF OLD."firstDeliveryAttemptAt" IS NULL AND NEW."deliveryAttempts" > 0 THEN
          NEW."firstDeliveryAttemptAt" := clock_timestamp();
        END IF;
        IF NEW."deliveryStatus" = 'accepted' THEN
          NEW."providerAcceptedAt" := clock_timestamp();
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER legal_notice_worker_guard BEFORE UPDATE ON public."legalChangeRecipients"
      FOR EACH ROW EXECUTE FUNCTION public.legal_notice_worker_guard();
    REVOKE ALL ON FUNCTION public.legal_notice_lock_change(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.legal_notice_lock_user(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.legal_notice_worker_guard() FROM PUBLIC;
  `);
  await grantLegalNoticeWorker(db);
}

export async function down() {
  throw new Error('Legal notice worker migrations are forward-only.');
}
