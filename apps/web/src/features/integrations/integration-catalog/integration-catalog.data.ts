export const integrationDefinitions = {
  mailchimp: { name: 'Mailchimp', logo: { src: '/branding/integrations/mailchimp.png', width: 180, height: 180 }, description: 'Add customers who opt in to a Mailchimp audience.' },
  quickbooks: { name: 'QuickBooks Online', logo: { src: '/branding/integrations/quickbooks.svg', width: 661, height: 106 }, description: 'Download an invoice CSV for manual import.' },
  'google-calendar': { name: 'Google Calendar', logo: { src: '/branding/integrations/google-calendar.svg', width: 192, height: 192 }, description: 'Add individual scheduled visits to Google Calendar.' },
  slack: { name: 'Slack', logo: { src: '/branding/integrations/slack.png', width: 35, height: 34 }, description: 'Send new captured lead and integration delivery alerts to Slack.' },
  square: { name: 'Square', logo: { src: '/branding/integrations/square.svg', width: 2000, height: 501 }, description: 'Offer Square checkout on issued invoices.' },
  'constant-contact': { name: 'Constant Contact', logo: { src: '/branding/integrations/constant-contact.svg', width: 332, height: 57 }, description: 'Add customers who opt in to a Constant Contact list.' },
} as const;

export type IntegrationId = keyof typeof integrationDefinitions;

export const integrationCatalogData = {
  label: 'Available integrations',
  billingContact: 'Contact a workspace billing administrator to upgrade.',
  viewPlans: 'View plans',
  paidAvailability: 'Available on paid plans',
  empty: 'There are no integrations available for this workspace yet.',
  statuses: {
    'coming-soon': 'Coming soon',
    unavailable: 'Not configured',
    disconnected: 'Not connected',
    incomplete: 'Setup incomplete',
    'setup-saved': 'Setup saved',
    enabled: 'Enabled',
    disabled: 'Disabled',
    reconnect: 'Needs reconnect',
    'paused-by-plan': 'Paused by plan',
  },
  actions: {
    enable: 'Enable',
    setup: 'Set up',
    manageSetup: 'Manage',
    manage: 'Manage / Disable',
    reconnect: 'Reconnect',
    details: 'View details',
  },
  actionLabel: (action: string, name: string) => `${action} ${name}`,
  deliveryIssues: (count: number) => count === 1 ? '1 delivery issue needs attention' : `${count} delivery issues need attention`,
  stories: { billingHref: '/settings/billing' },
} as const;

export function isIntegrationAvailable(status: keyof typeof integrationCatalogData.statuses) {
  return status !== 'coming-soon' && status !== 'unavailable';
}
