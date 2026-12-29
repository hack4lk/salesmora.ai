import { estimateSharingAvailable } from '@salesmora/domain';
import { estimateEmailDeliveryAvailable } from '@salesmora/data/email/transport';

export function configuredEstimateSharingAvailable(origin = process.env.BETTER_AUTH_URL) {
  return estimateSharingAvailable(origin, {
    environment: process.env.RAILWAY_ENVIRONMENT_NAME,
    enabled: process.env.ESTIMATE_EMAIL_ENABLED === 'true',
  });
}

export function configuredEstimateEmailDeliveryAvailable() {
  return estimateEmailDeliveryAvailable(process.env.BETTER_AUTH_URL ?? '');
}
