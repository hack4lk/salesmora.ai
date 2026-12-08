import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('legalChangePublications', table => {
    table.uuid('changeId').primary().references('id').inTable('legalDocumentChanges');
  });
  await db.raw(`
    CREATE FUNCTION public.legal_publication_immutable() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      RAISE EXCEPTION 'Published legal changes are immutable';
    END $$
  `);
  await db.raw('REVOKE ALL ON FUNCTION public.legal_publication_immutable() FROM PUBLIC');
  await db.raw(`CREATE TRIGGER legal_publication_immutable BEFORE UPDATE OR DELETE
    ON public."legalChangePublications" FOR EACH ROW EXECUTE FUNCTION public.legal_publication_immutable()`);
  await db.raw(`
    CREATE FUNCTION public.legal_public_change(requested_id uuid DEFAULT NULL)
    RETURNS TABLE (
      id uuid, "termsDocumentId" uuid, "privacyDocumentId" uuid,
      "termsChanged" boolean, "privacyChanged" boolean,
      "announcedAt" timestamptz, "effectiveAt" timestamptz, mode text, status text
    )
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
      SELECT c.id, c."termsDocumentId", c."privacyDocumentId",
        c."termsDocumentId" <> c."previousTermsDocumentId",
        c."privacyDocumentId" <> c."previousPrivacyDocumentId",
        c."announcedAt", c."effectiveAt", c.mode, c.status
      FROM public."legalDocumentChanges" c
      JOIN public."legalChangePublications" p ON p."changeId" = c.id
      WHERE (requested_id IS NULL AND c.status = 'scheduled')
         OR (requested_id IS NOT NULL AND c.id = requested_id)
    $$
  `);
  await db.raw('REVOKE ALL ON public."legalChangePublications" FROM PUBLIC');
  await db.raw('REVOKE ALL ON FUNCTION public.legal_public_change(uuid) FROM PUBLIC');
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'])
    .pluck<string[]>('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON public."legalChangePublications" FROM ??', [role]);
  if (roles.includes('salesmora_web')) {
    await db.raw('GRANT EXECUTE ON FUNCTION public.legal_public_change(uuid) TO salesmora_web');
  }
}

export async function down() {
  throw new Error('Legal change publication migrations are forward-only.');
}
