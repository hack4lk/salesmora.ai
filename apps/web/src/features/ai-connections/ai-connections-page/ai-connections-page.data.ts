import type { AIConnectionChange, AIConnections } from '@salesmora/contracts';

export const pageTitle = 'AI Connections';

// Apply only a confirmed change. Non-managers cannot see the other members
// contributing to the workspace total, so subtract only the grants removed.
export function applyConnectionChange(data: AIConnections, change: AIConnectionChange): AIConnections {
  if (change.workspaceId !== data.workspaceId) return data;
  let removed = 0;
  const members = data.members.map((member) => {
    if (change.action === 'eligibility' && change.memberId !== member.userId) return member;
    const enabled = change.action === 'eligibility' ? change.enabled : member.enabled;
    const connections =
      change.action === 'disconnect'
        ? member.connections.filter((c) => c.id !== change.connectionId)
        : enabled
          ? member.connections
          : [];
    removed += member.connections.length - connections.length;
    return { ...member, enabled, connections };
  });
  const used = Math.max(0, data.used - removed);
  return { ...data, members, used, remaining: data.limit === null ? null : Math.max(0, data.limit - used) };
}
