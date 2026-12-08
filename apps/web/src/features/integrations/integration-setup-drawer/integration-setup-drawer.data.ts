import type { IntegrationId } from '../integration-catalog/integration-catalog.data';

type SetupCopy = {
  account?: string;
  destination?: string;
  marketing?: true;
  steps: readonly string[];
  disableImpact: string;
};

export const integrationSetupGuides: Record<IntegrationId, SetupCopy> = {
  mailchimp: {
    account: 'Mailchimp',
    destination: 'Mailchimp audience',
    marketing: true,
    steps: [
      'Connect a Mailchimp account or use a Mailchimp API key.',
      'Choose an audience and when SalesMora should add customers. SalesMora shares the email address and approved contact fields for customers with valid marketing consent.',
      'Record email marketing consent on the customer’s profile or when you add the customer.',
      'Mailchimp opt-outs remain in effect.',
    ],
    disableImpact: 'SalesMora stops adding new customers to the audience. Your audience and trigger settings are saved.',
  },
  quickbooks: {
    steps: [
      'Confirm your U.S. QuickBooks Online company supports the invoice CSV importer and has no sales tax configured.',
      'On an eligible issued invoice, choose Export to QuickBooks.',
      'In QuickBooks Online, open Settings → Import data → Invoices. Upload the CSV, review the required column mappings, choose M/D/YYYY, and check the total before importing.',
      'To keep SalesMora invoice numbers, turn on Custom transaction numbers in your QuickBooks sales settings before importing.',
    ],
    disableImpact: 'Staff lose access to new QuickBooks CSV downloads. Files previously downloaded are still available wherever staff saved them.',
  },
  'google-calendar': {
    account: 'Google',
    destination: 'Destination calendar',
    steps: [
      'Connect Google and choose a writable team calendar.',
      'On a scheduled SalesMora visit, choose Add to Google Calendar. The event includes the visit title, schedule, reference, and a SalesMora link.',
      'Each addition is a one-time copy. Make later changes to that copy in Google Calendar.',
    ],
    disableImpact: 'Staff lose the option to add visits from SalesMora. Existing events stay in Google Calendar.',
  },
  slack: {
    account: 'Slack',
    destination: 'Slack channel',
    steps: [
      'Choose the channel that should receive alerts when you authorize SalesMora in Slack.',
      'Choose which events post to the channel. Alerts include a link back to SalesMora.',
    ],
    disableImpact: 'SalesMora stops sending alerts to the selected Slack channel.',
  },
  square: {
    account: 'Square',
    destination: 'Square location',
    steps: [
      'Connect Square and choose a business location.',
      'Customers can pay invoices and estimate deposits through Square. Check payment status in the Square dashboard.',
      'Review outstanding Square payment links before removing the connection.',
    ],
    disableImpact: 'SalesMora stops creating new Square checkout links. Review existing links in Square.',
  },
  'constant-contact': {
    account: 'Constant Contact',
    destination: 'Constant Contact list',
    marketing: true,
    steps: [
      'Connect Constant Contact and choose a list and trigger.',
      'Use Test connection to check access to the selected list.',
    ],
    disableImpact: 'SalesMora stops adding new customers to the list. Your list and trigger settings are saved.',
  },
};

export const integrationMarketingTriggers = [
  { id: 'first-job-created', label: 'When their first job is created' },
  { id: 'customer-created', label: 'When the customer record is created' },
] as const;

export const integrationSetupDrawerData = {
  setupOnly: 'Automatic contact enrollment is coming later.',
  squareCheckoutPilot: 'After saving the location, choose Pay with Square on an eligible invoice or estimate with a deposit.',
  squareSetupOnly: 'This setup uses Square Sandbox. Invoice payments are coming later.',
  squareUnavailable: 'Square Sandbox is not configured in this environment.',
  squareSetupSteps: [
    'Connect a Square Sandbox seller account and choose an active location that accepts card payments in U.S. dollars.',
    'Use Test connection to check access to the selected location, then save your settings.',
  ],
  squareNoLocations: 'No active Square locations accept card payments in U.S. dollars.',
  squareLocationLoadFailed: 'We couldn’t load your Square locations. Refresh and try again.',
  constantContactEnrollment: [
    'Enable the integration and record email marketing consent when adding customers.',
    'SalesMora adds new email addresses. Existing contacts and opt-outs stay as they are.',
  ],
  howItWorks: 'How it works',
  setup: 'Setup',
  savedSettings: 'Saved settings',
  confirmed: 'Confirmed',
  connection: 'Connected account',
  upgrade: 'Upgrade to enable integrations',
  readOnly: 'You can view this integration. A workspace member with integration management access can change its setup.',
  connect: (account: string) => `Connect ${account}`,
  reconnect: (account: string) => `Reconnect ${account}`,
  choose: 'Choose an option',
  noDestinations: 'No eligible destinations are available in this account.',
  destinationLoadFailed: 'We couldn’t load calendars from Google. Refresh and try again.',
  trigger: 'Add customers when',
  quickbooksEligibility: 'My U.S. QuickBooks Online company supports invoice CSV imports and has no sales tax configured.',
  useApiKey: 'Use an API key',
  apiKey: 'Mailchimp API key',
  apiKeyHelp: 'Find or create a key in your Mailchimp account under Profile → Extras → API keys.',
  saveApiKey: 'Connect with API key',
  test: 'Test connection',
  tested: 'Connection test passed.',
  slackTest: 'Send test message',
  slackNotConfigured: 'Slack is unavailable in this environment. These are the default alert settings.',
  slackConnectForAlerts: 'Connect a Slack channel to edit alerts.',
  slackTested: 'Test message sent to Slack.',
  slackTestFailed: 'SalesMora couldn’t confirm the test message. Check the Slack channel before trying again.',
  slackTestHelp: 'Send a sample alert to this channel without sharing a lead record.',
  slackChangeChannel: 'Change channel in Slack',
  enable: 'Enable integration',
  save: 'Save settings',
  saved: 'Settings saved.',
  enabled: 'Integration enabled.',
  disable: 'Disable integration',
  disableTitle: 'Disable this integration?',
  disabled: 'Integration disabled.',
  disconnect: 'Disconnect account',
  disconnectTitle: 'Disconnect this account?',
  disconnectDescription: 'SalesMora removes the credentials it holds and stops this integration. Existing records at the provider stay there. Review the provider’s account settings if you also need to revoke access there.',
  disconnected: 'Account disconnected.',
  cancel: 'Cancel',
  oauthCancelled: 'Authorization was canceled. Your saved settings are still available.',
  failed: 'The request could not be completed. Review the setup and try again.',
  discardTitle: 'Discard unsaved changes?',
  discardDescription: 'Closing this drawer will discard the changes you made here.',
  discard: 'Discard changes',
  keepEditing: 'Keep editing',
  history: 'Delivery history',
  lastSuccess: 'Last successful delivery',
  retry: 'Retry delivery',
  retryLabel: (label: string) => `Retry delivery for ${label}`,
  retried: 'Retry requested.',
  stories: {
    open: 'Open integration setup',
    notice: 'This story uses sample accounts. Use a fictional key to try the API key form.',
    billingHref: '/settings/billing',
    account: 'Harbor Home Services',
    primaryDestination: 'Harbor team',
    secondaryDestination: 'Seasonal services',
    lastDelivery: 'November 30, 2026 at 9:41 AM',
    issueLabel: 'Visit 1042',
    issueMessage: 'Google Calendar was temporarily unavailable. Try sending this visit again.',
    sampleApiKey: 'sample-mailchimp-key',
  },
} as const;
export const slackAlertOptions = {
  'captured-lead': { label: 'New captured lead', detail: 'Lead Capture or Intake Review creates a lead.' },
  'google-calendar-failed': { label: 'Google Calendar delivery issue', detail: 'SalesMora cannot add a visit to Google Calendar.' },
  'visit-changed': { label: 'Last-minute visit change', detail: 'A visit in the next 24 hours is canceled or rescheduled.' },
  'lead-unassigned': { label: 'Captured lead still unassigned', detail: 'A new captured lead is still unassigned after 30 minutes.' },
  'intake-waiting': { label: 'Intake item needs review', detail: 'Items waiting at least an hour are grouped into one alert.' },
  'invoice-email-failed': { label: 'Invoice email delivery failed', detail: 'An invoice email is still undelivered after the final send attempt.' },
} as const;
