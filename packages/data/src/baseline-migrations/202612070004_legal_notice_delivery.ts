import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('legalChangeRecipients', table => {
    table.uuid('deliveryId').notNullable().defaultTo(db.raw('gen_random_uuid()')).unique();
    table.text('deliveryStatus').notNullable().defaultTo('pending');
    table.integer('deliveryAttempts').notNullable().defaultTo(0);
    table.timestamp('nextDeliveryAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('firstDeliveryAttemptAt', { useTz: true });
    table.text('deliveryEmail');
    table.jsonb('deliveryMessage');
    table.timestamp('providerAcceptedAt', { useTz: true });
    table.text('providerMessageId');
    table.text('deliveryIssue');
  });
  await db.raw(`ALTER TABLE public."legalChangeRecipients" ADD CONSTRAINT legal_notice_delivery_state CHECK (
    "deliveryStatus" IN ('pending', 'accepted', 'needs_attention') AND "deliveryAttempts" >= 0
    AND (("deliveryAttempts" = 0 AND "firstDeliveryAttemptAt" IS NULL AND "deliveryEmail" IS NULL AND "deliveryMessage" IS NULL)
      OR ("deliveryAttempts" > 0 AND "firstDeliveryAttemptAt" IS NOT NULL AND "deliveryEmail" IS NOT NULL AND "deliveryMessage" IS NOT NULL))
    AND (("deliveryStatus" = 'accepted' AND "deliveryAttempts" > 0 AND "providerAcceptedAt" IS NOT NULL
      AND "providerAcceptedAt" >= "firstDeliveryAttemptAt" AND "providerMessageId" IS NOT NULL
      AND length("providerMessageId") BETWEEN 1 AND 500 AND "deliveryIssue" IS NULL)
      OR ("deliveryStatus" <> 'accepted' AND "providerAcceptedAt" IS NULL AND "providerMessageId" IS NULL))
    AND (("deliveryStatus" = 'needs_attention' AND "deliveryIssue" IS NOT NULL
      AND "deliveryIssue" IN ('invalid_email', 'email_changed', 'retry_window_expired'))
      OR ("deliveryStatus" <> 'needs_attention' AND "deliveryIssue" IS NULL))
  )`);
  await db.raw(`CREATE INDEX legal_notice_delivery_pending ON public."legalChangeRecipients"
    ("nextDeliveryAt", "deliveryId") WHERE "deliveryStatus" = 'pending'`);
}

export async function down() {
  throw new Error('Legal notice delivery migrations are forward-only.');
}
