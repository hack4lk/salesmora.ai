const publicPaths = new Set([
  '/', '/terms', '/privacy', '/login', '/register', '/forgot-password', '/reset-password',
  '/verify-email', '/workspace-suspended', '/change-email/confirm', '/api/health', '/api/stripe/webhook',
  '/api/internal/lead-capture/readiness',
  '/api/auth/sign-in/email', '/api/auth/sign-out', '/api/auth/get-session',
  '/api/auth/request-password-reset', '/api/auth/reset-password', '/api/auth/verify-email',
  '/api/auth/send-verification-email', '/api/auth/admin-email-change',
]);
const unsubscribe = /^\/(?:api\/)?(?:schedule-change-emails|service-reminders|thank-you-emails|visit-reminders)\/unsubscribe$/;

export function legalGateExempt(path: string, method: string) {
  if (publicPaths.has(path) || unsubscribe.test(path)) return true;
  if (path.startsWith('/_next/') || path.startsWith('/branding/') || path.startsWith('/fonts/') || path.startsWith('/public-site/') ||
    path === '/favicon.ico' || path === '/robots.txt' || path === '/sitemap.xml' || path === '/cascade-layers.css') return true;
  if (/^\/(?:e|i|f|embed)\/[^/]+(?:\/.*)?$/.test(path) || path.startsWith('/api/public/')) return true;
  if (method === 'GET' && (/^\/legal-documents\/[^/]+$/.test(path) || /^\/legal-changes\/[^/]+\/documents\/[^/]+$/.test(path) ||
    path === '/legal-acceptance' || path === '/api/legal/status' ||
    path === '/settings/account' || path === '/settings/billing' ||
    /^\/workspace-exports\/[^/]+$/.test(path) || /^\/api\/workspace-exports\/[^/]+\/download$/.test(path) ||
    path === '/api/billing/summary')) return true;
  if (method === 'POST' && (path === '/api/legal/acceptance' || path === '/api/account/delete' ||
    path === '/api/billing/plan' || path === '/settings/account' || path === '/settings/billing')) return true;
  return false;
}
