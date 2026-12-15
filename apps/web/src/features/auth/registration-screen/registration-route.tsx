'use client';

import { paidWorkspacePlanIdSchema, type PaidWorkspacePlanId, type RegistrationDocuments } from '@salesmora/contracts';
import { RegistrationPlanScreen } from '../registration-plan-screen/registration-plan-screen';
import { RegistrationScreen } from './registration-screen';
import { registrationScreenData as copy } from './registration-screen.data';
import type { RegistrationSubmission } from '../registration-form/registration-form.validation';
import type { RegistrationResult, UpcomingRegistrationDocuments } from '../registration-form/registration-form';
import { queueAnalyticsEvent } from '../../analytics/analytics-events';

async function register(values: RegistrationSubmission, plan?: PaidWorkspacePlanId, documents?: RegistrationDocuments | null): Promise<RegistrationResult> {
  const response = await fetch('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ ...values, ...(plan ? { plan } : {}), ...(documents ? { documents } : {}) }),
  });
  if (!response.ok) return { ok: false, message: response.status === 429 ? copy.errors.rateLimited : documents ? copy.errors.unavailableCurrentDocuments : copy.errors.unavailable };
  queueAnalyticsEvent('sign_up');
  window.location.assign('/setup');
  return { ok: true };
}

export function RegistrationRoute({ billingEnabled = false, liveBilling = false, initialPlanQuery, documents, upcomingDocuments }: { billingEnabled?: boolean; liveBilling?: boolean; initialPlanQuery?: string | string[]; documents?: RegistrationDocuments | null; upcomingDocuments?: UpcomingRegistrationDocuments }) {
  if (billingEnabled) {
    const parsed = paidWorkspacePlanIdSchema.safeParse(initialPlanQuery === 'free' ? 'starter' : initialPlanQuery);
    return <RegistrationPlanScreen layoutVariant="public" documents={documents} upcomingDocuments={upcomingDocuments} onSubmit={(values, plan) => register(values, plan, documents)} notice={liveBilling ? copy.liveNotice : copy.sandboxNotice} initialPlan={parsed.success ? parsed.data : undefined} initialStage={parsed.success ? 'account' : 'plan'} invalidInitialPlan={initialPlanQuery !== undefined && !parsed.success} />;
  }
  return <RegistrationScreen layoutVariant="public" documents={documents} upcomingDocuments={upcomingDocuments} onSubmit={values => register(values, undefined, documents)} notice={copy.accountNotice} />;
}
