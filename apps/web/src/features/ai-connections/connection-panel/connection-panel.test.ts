import { describe, expect, it } from 'vitest';
import type { AIConnections } from '@salesmora/contracts';
import { connectionOptions, notices } from './connection-panel.data';

const member: AIConnections['members'][number] = {
  userId: 'me',
  name: 'A',
  enabled: true,
  role: 'field',
  connections: [{ application: 'codex', id: 'one' }],
};
const full: AIConnections = {
  workspaceId: 'workspace',
  viewerId: 'me',
  canManage: false,
  plan: 'standard',
  used: 2,
  remaining: 0,
  limit: 2,
  members: [member],
};
describe('AI connection availability', () => {
  it('permits another device for the same member and app at capacity', () => {
    const { cards, blocked } = connectionOptions({
      ...full,
      members: [{ ...member, userId: 'other', connections: [{ application: 'claude', id: 'two' }] }, member],
    });
    expect(blocked).toBe(notices.full);
    expect(cards.filter((c) => c.available).map((c) => c.application)).toEqual(['codex']);
  });
  it('keeps all apps available with unlimited capacity', () => {
    expect(
      connectionOptions({ ...full, plan: 'premium', remaining: null, limit: null }).cards.every(
        (c) => c.available,
      ),
    ).toBe(true);
  });
  it('blocks a missing viewer and disabled members even with free slots', () => {
    for (const members of [[], [{ ...member, enabled: false }]]) {
      const result = connectionOptions({ ...full, remaining: 1, members });
      expect(result.blocked).toBe(notices.disabled);
      expect(result.cards.every((c) => !c.available)).toBe(true);
    }
  });
  it('does not suggest self-enabling access on Starter', () => {
    const result = connectionOptions({ ...full, canManage: true, plan: 'starter', limit: 0 });
    expect(result.blocked).toBe(notices.plan);
    expect(result.cards.every((c) => !c.available)).toBe(true);
  });
});
