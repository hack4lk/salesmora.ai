import { it, expect } from 'vitest';
import { team } from '../ai-connections.fixtures';
import { applyConnectionChange } from './ai-connections-page.data';
const [viewer, jo] = team.members;
const { workspaceId } = team;
const change = { action: 'disconnect' as const, workspaceId, connectionId: jo.connections[0].id };
it('preserves workspace totals for a member who sees only their own apps', () => {
  const next = applyConnectionChange(
    { ...team, canManage: false, viewerId: jo.userId, members: [jo] },
    change,
  );
  expect(next).toMatchObject({ used: 1, remaining: 1, members: [{ enabled: true, connections: [] }] });
  expect(applyConnectionChange(next, change)).toEqual(next);
});
it('leaves other workspaces and replacement connections untouched', () => {
  expect(applyConnectionChange(team, { ...change, workspaceId: 'other' })).toBe(team);
  expect(applyConnectionChange(team, { ...change, connectionId: 'old' })).toEqual(team);
});
it('removes all apps for one member only and leaves unlimited capacity intact', () => {
  const data = {
    ...team,
    limit: null,
    remaining: null,
    used: 3,
    members: [
      viewer,
      { ...jo, connections: [...jo.connections, { id: 'extra', application: 'codex' as const }] },
    ],
  };
  const remove = { action: 'eligibility' as const, workspaceId, memberId: jo.userId, enabled: false };
  const next = applyConnectionChange(data, remove);
  expect(next).toMatchObject({
    used: 1,
    remaining: null,
    members: [viewer, { enabled: false, connections: [] }],
  });
  expect(applyConnectionChange(next, { ...remove, enabled: true }).members[1].connections).toEqual([]);
});
