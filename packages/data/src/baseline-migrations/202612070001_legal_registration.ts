import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('users', table => {
    table.uuid('signupTermsDocumentId');
    table.uuid('signupPrivacyDocumentId');
    table.foreign('signupTermsDocumentId').references('id').inTable('legalDocumentVersions');
    table.foreign('signupPrivacyDocumentId').references('id').inTable('legalDocumentVersions');
  });
  await db.raw(`
    CREATE OR REPLACE FUNCTION legal_capture_legacy_registration() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DECLARE
      settings public."legalGateSettings"%ROWTYPE;
      terms_version text;
    BEGIN
      SELECT * INTO settings FROM public."legalGateSettings" WHERE id = 1 FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Legal gate configuration is missing'; END IF;
      IF settings."termsDocumentId" IS NULL AND settings."privacyDocumentId" IS NULL
        AND NOT settings.enabled THEN
        IF NEW."signupTermsDocumentId" IS NOT NULL OR NEW."signupPrivacyDocumentId" IS NOT NULL THEN
          RAISE EXCEPTION 'Registration documents are unavailable';
        END IF;
        INSERT INTO public."legalAcceptanceEvents" ("userId", email, source, "acceptedAt", "legacyTermsVersion")
        VALUES (NEW.id, NEW.email, 'legacy_registration', NEW."termsAcceptedAt", NEW."termsVersion");
        RETURN NEW;
      END IF;
      IF settings."termsDocumentId" IS NULL OR settings."privacyDocumentId" IS NULL
        OR NEW."signupTermsDocumentId" IS DISTINCT FROM settings."termsDocumentId"
        OR NEW."signupPrivacyDocumentId" IS DISTINCT FROM settings."privacyDocumentId" THEN
        RAISE EXCEPTION 'Registration documents have changed or are unavailable';
      END IF;
      SELECT version INTO terms_version FROM public."legalDocumentVersions"
        WHERE id = settings."termsDocumentId" AND kind = 'terms';
      IF NOT FOUND THEN RAISE EXCEPTION 'Registration terms are unavailable'; END IF;
      NEW."termsVersion" := terms_version;
      NEW."termsAcceptedAt" := clock_timestamp();
      INSERT INTO public."legalAcceptanceEvents"
        ("userId", email, source, "acceptedAt", "termsDocumentId", "privacyDocumentId")
      VALUES (NEW.id, NEW.email, 'explicit', NEW."termsAcceptedAt",
        NEW."signupTermsDocumentId", NEW."signupPrivacyDocumentId");
      RETURN NEW;
    END $$
  `);
  await db.raw('DROP TRIGGER legal_capture_registration ON users');
  await db.raw('CREATE TRIGGER legal_capture_registration BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION legal_capture_legacy_registration()');
}

export async function down() {
  throw new Error('Legal registration migrations are forward-only.');
}
