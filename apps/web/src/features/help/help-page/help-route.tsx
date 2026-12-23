'use client';

import { HelpPage } from './help-page';
import { ConnectedAssistant } from '../../assistant/connected-assistant/connected-assistant';
import { helpPageData as copy, helpVideos } from './help-page.data';

export function HelpRoute({ workspaceId, chatEnabled = false }: { workspaceId: string; chatEnabled?: boolean }) {
  if (chatEnabled) return <ConnectedAssistant workspaceId={workspaceId} surfaceKey="help"
    renderPanel={assistant => <HelpPage videos={helpVideos} assistant={assistant} />} />;
  return <HelpPage videos={helpVideos} assistant={{
    sendDisabled: true,
    messages: [{ id: 'help-unavailable', role: 'assistant', text: copy.unavailable }],
    onSend: async () => ({ ok: false, message: copy.unavailable }),
  }} />;
}
