const staticPaths = new Set([
  '/', '/terms', '/privacy', '/login', '/register', '/forgot-password',
  '/home', '/setup', '/setup/payment', '/calendar', '/calendar/gantt',
  '/campaigns', '/customers', '/estimates', '/estimates/new', '/intake',
  '/integrations', '/invoices', '/invoices/new', '/jobs', '/lead-capture',
  '/lead-capture/new', '/leads', '/leads/new', '/materials', '/reports',
  '/reports/activity', '/reports/calendar', '/reports/estimates',
  '/reports/financial', '/reports/invoices', '/reports/jobs', '/reports/leads',
  '/reports/overview', '/reports/sources', '/reports/team', '/settings',
  '/settings/account', '/settings/ai-usage', '/settings/billing',
  '/settings/estimates', '/settings/job-notifications', '/settings/leads',
  '/settings/notifications', '/settings/permissions', '/settings/services',
  '/settings/team', '/settings/work-orders', '/work-orders', '/workflows',
]);

const dynamicPaths: [RegExp, string][] = [
  [/^\/customers\/[^/]+$/, '/customers/[customerId]'],
  [/^\/estimates\/[^/]+\/preview$/, '/estimates/[estimateId]/preview'],
  [/^\/estimates\/[^/]+$/, '/estimates/[estimateId]'],
  [/^\/help\/[^/]+$/, '/help/[slug]'],
  [/^\/intake\/[^/]+$/, '/intake/[intakeId]'],
  [/^\/invoices\/[^/]+\/payment$/, '/invoices/[invoiceId]/payment'],
  [/^\/invoices\/[^/]+\/preview$/, '/invoices/[invoiceId]/preview'],
  [/^\/invoices\/[^/]+\/review$/, '/invoices/[invoiceId]/review'],
  [/^\/invoices\/[^/]+\/void$/, '/invoices/[invoiceId]/void'],
  [/^\/invoices\/[^/]+$/, '/invoices/[invoiceId]'],
  [/^\/jobs\/[^/]+$/, '/jobs/[jobId]'],
  [/^\/lead-capture\/[^/]+\/setup$/, '/lead-capture/[sourceId]/setup'],
  [/^\/lead-capture\/[^/]+$/, '/lead-capture/[sourceId]'],
  [/^\/leads\/[^/]+$/, '/leads/[leadId]'],
  [/^\/work-orders\/[^/]+\/print$/, '/work-orders/[workOrderId]/print'],
  [/^\/work-orders\/[^/]+$/, '/work-orders/[workOrderId]'],
  [/^\/workflows\/briefings\/[^/]+$/, '/workflows/briefings/[briefingId]'],
  [/^\/workflows\/openings\/[^/]+$/, '/workflows/openings/[openingId]'],
  [/^\/workflows\/services\/[^/]+$/, '/workflows/services/[workflowId]'],
];

export const analyticsTemplates = [...staticPaths, ...dynamicPaths.map(([, template]) => template)];

export function analyticsPath(pathname: string): string | null {
  if (!pathname.startsWith('/') || /[?#\\%]/.test(pathname)) return null;
  if (staticPaths.has(pathname)) return pathname;
  return dynamicPaths.find(([pattern]) => pattern.test(pathname))?.[1] ?? null;
}
