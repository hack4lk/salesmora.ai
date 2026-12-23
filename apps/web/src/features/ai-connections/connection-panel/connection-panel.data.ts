import { aiConsentData } from '../ai-consent/ai-consent.data';
import type { AIApplication, AIConnections } from '@salesmora/contracts';

export const notices = {
  launch: 'You can manage access now. App setup will be available when the connection service launches.',
  plan: 'AI connections are available on Standard and Premium.',
  disabled: 'Ask a workspace owner or admin to enable AI connections for you.',
  self: 'Enable your own access under Workspace members to get started.',
  full: 'All connections are in use. Disconnect an app to free a spot or upgrade to Premium.',
  saved: 'Changes saved. Allow up to 15 minutes for them to take effect in connected AI assistants.',
  revoke:
    'Existing AI connections may still use SalesMora tools for up to 15 minutes. They cannot renew access after removal.',
  failed: 'Couldn’t save this change. Try again.',
};

export function connectionOptions(data: AIConnections) {
  const viewer = data.members.find((member) => member.userId === data.viewerId);
  const blocked =
    data.limit === 0
      ? notices.plan
      : !viewer?.enabled
        ? data.canManage
          ? notices.self
          : notices.disabled
        : data.remaining === 0
          ? notices.full
          : undefined;
  return {
    blocked,
    cards: (Object.keys(aiConsentData.apps) as AIApplication[]).map((application) => {
      const connection = viewer?.connections.find((item) => item.application === application);
      const available = !!viewer?.enabled && data.limit !== 0 && (!!connection || data.remaining !== 0);
      return { application, connection, available };
    }),
  };
}
