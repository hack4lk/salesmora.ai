const titleFirst = 'Meet your AI';
const titleSecond = 'office teammate.';

export const homeHeroData = {
  title: `${titleFirst} ${titleSecond}`,
  titleFirst,
  titleSecond,
  description: 'Capture leads, track jobs, and keep your team moving with intelligent workflows.',
  createAccount: 'Create account',
  explore: 'Explore how it works',
  image: '/public-site/home-team-office.png',
  imageAlt: 'Illustrative, AI-generated image of a home-service team reviewing work together',
  previewLabel: 'Illustrative SalesMora workspace',
  previewNavigation: ['Home', 'Leads', 'Jobs', 'Team', 'Settings'],
  leadsTitle: 'New leads',
  leads: ['Kitchen remodel', 'Roof repair', 'HVAC service', 'Bathroom upgrade'],
  leadDescription: 'Customer inquiry',
  jobsTitle: 'Jobs',
  jobs: ['Consultation', 'Estimate', 'Installation', 'Follow up'],
  previewTitle: 'AI workflow',
  previewDescription: 'An approved estimate needs scheduling.',
  previewDetail: 'Schedule the work and remind the team.',
  previewStatus: 'Review before publishing',
  previewStep: 'Workflow step',
  previewStepDescription: 'Approved estimate ready to schedule.',
} as const;
