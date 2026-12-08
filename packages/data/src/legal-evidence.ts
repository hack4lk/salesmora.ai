import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { z } from 'zod';

const link = z.string().min(1).refine(value => {
  if (/[\u0000-\u0020\\]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' && !url.username && !url.password) || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}, 'Use a safe HTTPS, mailto, or site-relative link');

const segment = z.strictObject({
  text: z.string().min(1),
  strong: z.boolean().optional(),
  href: link.optional(),
});

export const legalDocumentSnapshotSchema = z.strictObject({
  title: z.string().min(1),
  contentsLabel: z.string().min(1),
  documentLabel: z.string().min(1),
  metadata: z.string().min(1),
  notice: z.strictObject({ title: z.string().min(1), description: z.string().min(1) }).nullable(),
  sections: z.array(z.strictObject({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(1),
    paragraphs: z.array(z.array(segment).min(1)).min(1),
  })).min(1),
}).superRefine((snapshot, context) => {
  if (new Set(snapshot.sections.map(section => section.id)).size !== snapshot.sections.length) {
    context.addIssue({ code: 'custom', message: 'Section IDs must be unique', path: ['sections'] });
  }
});
export type LegalDocumentSnapshot = z.infer<typeof legalDocumentSnapshotSchema>;

const archiveInput = z.strictObject({
  kind: z.enum(['terms', 'privacy']),
  version: z.string().trim().min(1),
  snapshot: legalDocumentSnapshotSchema,
});

/** Archives a document; this does not publish or activate it. Requires the schema-owner role. */
export async function archiveLegalDocumentVersion(db: Knex, input: z.input<typeof archiveInput>) {
  const document = archiveInput.parse(input);
  const id = randomUUID();
  await db('legalDocumentVersions').insert({ id, ...document, snapshot: JSON.stringify(document.snapshot) });
  return id;
}
