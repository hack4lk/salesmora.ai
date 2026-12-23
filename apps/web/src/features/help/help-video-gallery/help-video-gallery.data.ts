export const helpVideoGalleryData = {
  title: 'Video how-tos',
  description: 'Quick, simple guides to help you get up and running.',
  empty: 'No how-to videos are available yet.',
  watch: (title: string) => `Watch ${title}`,
  stories: [
    { id: 'getting-started', title: 'Getting started', description: 'Learn the basics of your workspace.' },
    { id: 'estimates', title: 'Estimates and invoices', description: 'Learn about estimates and invoices.' },
    { id: 'workflows', title: 'Workflows', description: 'Learn about workflows.' },
    { id: 'calendar', title: 'Calendar', description: 'Learn about scheduling.' },
    { id: 'customers', title: 'Customers', description: 'Learn about customer records.' },
    { id: 'reports', title: 'Reports', description: 'Learn about your reports.' },
  ],
} as const;
