import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { capturePublicConfig } from './src/server/lead-capture/public-config';

const envFile = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const publicCapture = capturePublicConfig();

const config: NextConfig = {
  allowedDevOrigins: publicCapture ? [publicCapture.hostname] : [],
  distDir: process.env.SALESMORA_TEST_SERVER === '1' ? (process.env.SALESMORA_E2E_DIST_DIR?.match(/^\.next-e2e(?:-[a-z0-9-]+)?$/)?.[0] ?? '.next-e2e') : '.next',
  experimental: { turbopackFileSystemCacheForDev: false },
  serverExternalPackages: ['knex', 'pg'],
  transpilePackages: ['@salesmora/ui', '@salesmora/contracts', '@salesmora/domain', '@salesmora/data', '@salesmora/agent'],
  logging: { incomingRequests: { ignore: [
    /\/(?:api\/)?ai-connections(?:\/|\?|$)/,
    /\/api\/auth\/(?:oauth2|jwks)(?:\/|\?|$)/,
    /\/api\/mcp(?:\/|\?|$)/,
    /\/\.well-known\/oauth-(?:authorization-server|protected-resource)(?:\/|\?|$)/,
    /\/schedule-change-emails\/unsubscribe/, /\/api\/schedule-change-emails\/unsubscribe/, /\/thank-you-emails\/unsubscribe/, /\/api\/thank-you-emails\/unsubscribe/, /\/visit-reminders\/unsubscribe/, /\/api\/visit-reminders\/unsubscribe/, /\/service-reminders\/unsubscribe/, /\/api\/service-reminders\/unsubscribe/, /\/api\/lead-capture\/gmail\/oauth\/callback(?:\/|\?|$)/, /\/api\/integrations\/google-calendar\/oauth\/callback(?:\/|\?|$)/, /\/api\/integrations\/slack\/oauth\/callback(?:\/|\?|$)/, /\/api\/integrations\/mailchimp\/oauth\/callback(?:\/|\?|$)/, /\/api\/integrations\/constant-contact\/oauth\/callback(?:\/|\?|$)/, /\/customers(?:\/|\?|$)/, /\/reset-password/, /\/verify-email/, /\/accept-invitation/, /\/e(?:\/|\?|$)/, /\/api\/public\/estimates(?:\/|\?|$)/, /\/i(?:\/|\?|$)/, /\/api\/public\/invoices(?:\/|\?|$)/, /\/f(?:\/|\?|$)/, /\/embed(?:\/|\?|$)/] } },
  async headers() {
    const privateRoutes = ['/api/mcp', '/api/auth/oauth2/:path*', '/api/auth/jwks', '/api/ai-connections', '/api/lead-capture/gmail/:path*', '/api/integrations/google-calendar/oauth/:path*', '/api/integrations/slack/oauth/:path*', '/api/integrations/mailchimp/:path*', '/api/integrations/constant-contact/:path*', '/jobs', '/jobs/:path*', '/api/jobs/:path*', '/customers', '/customers/:path*', '/api/customers/:path*', '/reset-password', '/api/auth/reset-password/:path*', '/verify-email', '/api/auth/verify-email', '/accept-invitation', '/api/invitations/:path*', '/login', '/register', '/setup', '/setup/:path*'].map((source) => ({
      source,
      headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Cache-Control', value: 'no-store' }],
    }));
    const publicLinks = ['/visit-reminders/unsubscribe', '/thank-you-emails/unsubscribe', '/schedule-change-emails/unsubscribe', '/api/visit-reminders/unsubscribe', '/api/thank-you-emails/unsubscribe', '/api/schedule-change-emails/unsubscribe', '/service-reminders/unsubscribe', '/api/service-reminders/unsubscribe', '/e/:path*', '/api/public/estimates/:path*', '/i/:path*', '/api/public/invoices/:path*'].map(source => ({
      source,
      headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    }));
    return [...privateRoutes, ...publicLinks, {
      source: '/ai-connections/:path*',
      headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    }];
  },
};
export default config;
