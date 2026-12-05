export const integrationsPageData = {
  title: 'Integrations',
  description: 'Choose an app to see what it does and review its setup.',
  stories: {
    billingHref: '/settings/billing?workspace=harbor',
    mailchimpAccount: 'Harbor Home Services',
    slackAuthorization: {
      title: 'Authorize SalesMora in Slack',
      description: 'Choose where SalesMora can post alerts in this preview.',
      channel: 'Slack channel',
      confirm: 'Authorize Slack',
      channels: [{ id: 'slack-dispatch', label: '#dispatch' }, { id: 'slack-office', label: '#office' }],
    },
    destinations: {
      mailchimp: 'Seasonal maintenance',
      'google-calendar': 'Dispatch calendar',
      square: 'Harbor office',
      'constant-contact': 'Customer newsletter',
    },
  },
} as const;
