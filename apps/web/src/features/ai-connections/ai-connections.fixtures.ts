import type { AIConnections } from '@salesmora/contracts';
export const viewer: AIConnections['members'][number] = {
  userId: 'alex',
  name: 'Alex Rivera',
  role: 'owner',
  enabled: true,
  connections: [],
};
export const team: AIConnections = {
  workspaceId: '40000000-0000-4000-8000-000000000000',
  viewerId: viewer.userId,
  canManage: true,
  plan: 'standard',
  limit: 2,
  remaining: 0,
  used: 2,
  members: [
    { ...viewer, connections: [{ id: '40000000-0000-4000-8000-000000000001', application: 'claude' }] },
    {
      userId: 'jo',
      name: 'Jo Williams',
      role: 'office',
      enabled: true,
      connections: [{ id: '40000000-0000-4000-8000-000000000002', application: 'chatgpt' }],
    },
    { userId: 'sam', name: 'Sam Chen', role: 'field', enabled: false, connections: [] },
  ],
};

export const previewServerUrl = 'https://salesmora.example.test/api/mcp';
export const setupTeam: AIConnections = {
  ...team,
  used: 1,
  remaining: 1,
  members: [viewer, ...team.members.slice(1)],
};
