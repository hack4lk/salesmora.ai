const titleFirst = 'Your business, with';
const titleSecond = 'an extra set of hands.';

export const howItWorksData = {
  title: `${titleFirst} ${titleSecond}`,
  titleFirst,
  titleSecond,
  description: 'Get organized work, connected teams, and intelligent workflows — all in one place.',
  steps: [
    { icon: 'describe', title: 'Describe', description: 'Tell us what you need in plain language.' },
    { icon: 'review', title: 'Review', description: 'Your AI teammate creates a plan. You review and adjust.' },
    { icon: 'run', title: 'Run', description: 'Publish the workflow and keep your team moving.' },
  ],
} as const;
