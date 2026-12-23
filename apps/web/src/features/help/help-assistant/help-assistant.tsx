import { AssistantPanel, type AssistantPanelProps } from '@salesmora/ui';
import Markdown from 'react-markdown';
import { helpAssistantData as copy } from './help-assistant.data';

export type HelpAssistantProps = Pick<AssistantPanelProps,
  'messages' | 'disabled' | 'sendDisabled' | 'runStatus' | 'onSend' | 'onStop' | 'onRetry' | 'onNewConversation'>;

export function HelpAssistant({ messages, ...props }: HelpAssistantProps) {
  const helpMessages = messages?.map(({ id, role, text, interrupted }) => ({ id, role, text, interrupted }));
  return <AssistantPanel {...props} variant="embedded" messages={helpMessages}
    renderAssistantText={text => <div className="mt-1 min-w-0 text-sm leading-6 text-assistant-foreground wrap-anywhere [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-semibold [&_h3:first-child]:mt-0 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-assistant-user [&_pre]:p-3 [&_code]:whitespace-pre-wrap [&_code]:font-mono [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-assistant-border [&_blockquote]:pl-3 [&_hr]:my-3 [&_hr]:border-assistant-border">
      <Markdown skipHtml unwrapDisallowed
        allowedElements={['p', 'strong', 'em', 'ul', 'ol', 'li', 'code', 'pre', 'blockquote', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br']}
        components={{ h1: 'h3', h2: 'h3', h4: 'h3', h5: 'h3', h6: 'h3' }}>{text}</Markdown>
    </div>}
    title={copy.title} description={copy.description} composerPlaceholder={copy.placeholder}
    emptyConversation={copy.emptyConversation} hint={copy.hint} />;
}
