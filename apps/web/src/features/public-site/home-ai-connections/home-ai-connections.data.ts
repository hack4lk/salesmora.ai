const titleFirst = 'Your favorite AI.';
const titleSecond = 'Now connected to SalesMora.';

export const homeAiConnectionsData = {
  eyebrow: 'Introducing AI connections',
  title: `${titleFirst} ${titleSecond}`,
  titleFirst,
  titleSecond,
  description: 'Bring your business into the conversation. Find answers and get work done in SalesMora, right from the AI you already use.',
  reassurance: 'Your workspace. Your permissions. You stay in control.',
  createAccount: 'Sign up and start using',
  appsLabel: 'Works with',
  apps: [
    { name: 'ChatGPT', image: '/branding/ai-connections/chatgpt.svg' },
    { name: 'Claude', image: '/branding/ai-connections/claude.svg' },
    { name: 'Codex', image: '/branding/ai-connections/codex.svg' },
  ],
  previewLabel: 'Claude + SalesMora',
  recording: '/public-site/ai-connection-claude.gif',
  poster: '/public-site/ai-connection-claude-poster.webp',
  recordingAlt: 'Claude searches SalesMora and shows five fictional new leads with their requested services and assignees.',
  playAnimation: 'Play Claude demo',
  stopAnimation: 'Stop Claude demo',
} as const;
