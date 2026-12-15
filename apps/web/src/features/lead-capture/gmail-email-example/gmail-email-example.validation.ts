import { gmailEmailExampleData as copy } from './gmail-email-example.data';
export type GmailEmailExampleValue = { subject: string; body: string };
export class GmailExtractionError extends Error {}
export function validateGmailEmailExample(value: GmailEmailExampleValue, { requireSubject = true }: { requireSubject?: boolean } = {}): Partial<Record<keyof GmailEmailExampleValue, string>> {
  return {
    ...(requireSubject && !value.subject.trim() ? { subject: copy.errors.subjectRequired } : value.subject.length > 500 ? { subject: copy.errors.subject } : {}),
    ...(!value.body.trim() ? { body: copy.errors.body } : value.body.length > 6000 ? { body: copy.errors.length } : {}),
  };
}
