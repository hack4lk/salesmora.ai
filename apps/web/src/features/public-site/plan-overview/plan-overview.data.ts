export const planOverviewData = {
  eyebrow: 'Plans',
  title: 'A workspace that can grow with you.',
  description: 'Explore the plan options for your business when you create an account.',
  names: { starter: 'Starter', standard: 'Standard', premium: 'Premium' },
  audiences: { starter: 'For getting started.', standard: 'For a small team.', premium: 'For a growing business.' },
  users: (count: number) => `${count} ${count === 1 ? 'user' : 'users'}, including owner`,
  leads: (count: number) => `${new Intl.NumberFormat('en-US').format(count)} new leads per month`,
  tokens: (count: number) => `${count / 1_000_000} million AI tokens per month`,
  capture: (count: number | null) => count === null ? 'Unlimited published capture sources' : `${count} published capture ${count === 1 ? 'source' : 'sources'}`,
  storage: (bytes: number) => `${bytes / 1_000_000_000} GB storage`,
  price: (cents: number) => new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100),
  monthly: '/ month',
  workflows: (count: number) => `${count} AI-assisted workflows`,
  planned: '(planned)',
  action: 'Create an account',
} as const;
