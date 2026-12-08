'use client';

import { AccountLayout } from '@salesmora/ui';
import type { RegistrationDocuments } from '@salesmora/contracts';
import { RegistrationForm, type RegistrationFormProps } from '../registration-form/registration-form';
import { registrationDocumentLinks } from '../registration-form/registration-documents';
import { registrationScreenData as copy } from './registration-screen.data';

export interface RegistrationScreenProps {
  onSubmit: RegistrationFormProps['onSubmit'];
  notice?: string;
  layoutVariant?: 'standalone' | 'public';
  documents?: RegistrationDocuments | null;
  upcomingDocuments?: RegistrationFormProps['upcomingDocuments'];
}

export function RegistrationScreen({ onSubmit, notice = copy.previewNotice, layoutVariant = 'standalone', documents, upcomingDocuments }: RegistrationScreenProps) {
  return (
    <AccountLayout title={copy.title} description={copy.description} footer={copy.footer} variant={layoutVariant}>
      <p className="mb-6 rounded-xl border border-line bg-canvas p-4 text-sm leading-6 text-muted">{notice}</p>
      <p className="mb-6 text-sm leading-6 text-muted">{documents ? copy.legal.currentNotice : copy.legal.notice}</p>
      <RegistrationForm
        onSubmit={onSubmit}
        upcomingDocuments={upcomingDocuments}
        {...registrationDocumentLinks(documents)}
        openDocumentsInNewTab
        successTitle={copy.successTitle}
        successMessage={copy.successMessage}
      />
      <p className="mt-6 text-center text-sm leading-6 text-muted">
        {copy.accountPrompt}{' '}
        <a href={copy.loginHref} className="font-semibold text-primary underline underline-offset-2 hover:text-primary-dark focus-visible:focus-ring">{copy.signIn}</a>
      </p>
    </AccountLayout>
  );
}
