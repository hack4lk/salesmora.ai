'use client';

import Image from 'next/image';
import { useState } from 'react';
import type { AIApplication, AIConnectionChange, AIConnections } from '@salesmora/contracts';
import { ConfirmDialog, HelpTooltip, SideDrawer, StatusBadge } from '@salesmora/ui';
import { aiConsentData as copy } from '../ai-consent/ai-consent.data';
import { notices, connectionOptions } from './connection-panel.data';

type Member = AIConnections['members'][number];
type Connection = Member['connections'][number];
type Removal = { member: Member; connection?: Connection };
export type ConnectionPanelProps = {
  data: AIConnections;
  serverUrl?: string;
  onChange: (change: AIConnectionChange) => Promise<void>;
};

export function ConnectionPanel(props: ConnectionPanelProps) {
  return <Panel key={JSON.stringify([props.data.workspaceId, props.data.viewerId])} {...props} />;
}

const action =
  'min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold text-primary hover:underline focus-visible:focus-ring disabled:opacity-50';

function SetupInstructions({ app, serverUrl }: { app: AIApplication; serverUrl: string }) {
  const [feedback, setFeedback] = useState('');
  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(serverUrl);
      setFeedback('URL copied.');
    } catch {
      setFeedback('Select the server URL and copy it manually.');
    }
  }

  return (
    <div className="grid min-w-0 gap-4 text-sm leading-6">
      <div className="grid min-w-0 gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">Server URL</span>
          <button type="button" className={action} onClick={copyUrl}>
            Copy URL
          </button>
        </div>
        <input
          aria-label="Server URL"
          className="min-w-0 w-full rounded-lg border border-line p-3 font-mono text-sm focus-visible:focus-ring"
          readOnly
          value={serverUrl}
          onFocus={(e) => e.currentTarget.select()}
        />
        <div role="status" className="empty:hidden text-muted">
          {feedback}
        </div>
      </div>
      <ol aria-label="Connection setup" className="m-0 grid list-decimal gap-3 pl-5 marker:font-semibold">
        {app === 'claude' && (
          <>
            <li>
              In Claude Desktop, open <strong>Plugins → Add → Add custom connector</strong>.
            </li>
            <li>
              Copy the URL above, paste it into Claude and select <strong>Continue</strong>.
            </li>
            <li>
              Name it <strong>SalesMora</strong>. Choose <strong>OAuth</strong>, then{' '}
              <strong>Automatic registration (DCR)</strong>.
            </li>
            <li>
              Select <strong>Add</strong>, then <strong>Connect</strong> next to SalesMora if prompted.
            </li>
          </>
        )}
        {app === 'chatgpt' && (
          <>
            <li>
              In ChatGPT on the web, open <strong>Plugins</strong>. Select <strong>+</strong>, then{' '}
              <strong>Add custom MCP server</strong>.
            </li>
            <li>
              Enter <strong>SalesMora</strong> as the name and “Manage SalesMora leads” as the description.
            </li>
            <li>
              Copy the URL above and paste it under <strong>Connection</strong>. Choose <strong>OAuth</strong>
              .
            </li>
            <li>
              Read the warning. If you agree, check <strong>I understand and want to continue</strong> and
              select <strong>Create as a plugin</strong>.
            </li>
            <li>
              Open the SalesMora plugin and select <strong>Connect</strong> if prompted.
            </li>
          </>
        )}
        {app === 'codex' && (
          <>
            <li>
              In the ChatGPT desktop app, open <strong>Settings → MCP servers → Add server</strong>.
            </li>
            <li>
              Name it <strong>SalesMora</strong> and select <strong>Streamable HTTP</strong>.
            </li>
            <li>
              Copy the URL above, paste it into the URL field, save and select <strong>Restart</strong>.
            </li>
            <li>
              Return to <strong>Settings → MCP servers</strong>. Select <strong>Authenticate</strong> next to
              SalesMora.
            </li>
          </>
        )}
        <li>
          Sign in to SalesMora if asked. Review what the assistant can access.
          {app !== 'codex' && (
            <>
              {' '}
              Select <strong>Connect</strong>.
            </>
          )}
        </li>
        {app === 'codex' && (
          <li>
            If you started this in Codex on this computer, check the confirmation box and select{' '}
            <strong>Connect</strong>.
          </li>
        )}
      </ol>
      {app === 'codex' && <p className="m-0 rounded-xl bg-amber-50 p-4 text-amber-950">{copy.warning}</p>}
      <p className="m-0 text-muted">{copy.notice}</p>
      <section aria-labelledby="ai-connection-usage" className="grid gap-2 border-t border-line pt-4">
        <h3 id="ai-connection-usage" className="m-0 text-base font-semibold">Once connected</h3>
        <ol className="m-0 grid list-decimal gap-3 pl-5 marker:font-semibold">
          {app === 'claude' && (
            <li>
              In a Claude conversation, open <strong>+ → Connectors</strong> and enable SalesMora.
            </li>
          )}
          {app === 'chatgpt' && (
            <>
              <li>
                Install the SalesMora plugin if needed. In a new ChatGPT conversation, type <strong>@</strong>{' '}
                and select <strong>SalesMora</strong>.
              </li>
              <li>
                Select SalesMora again when a follow-up needs new data or another action.
              </li>
            </>
          )}
          {app === 'codex' && (
            <li>
              In the Codex composer, type <strong>/mcp</strong> to check that SalesMora is connected.
            </li>
          )}
          <li>Ask a question, such as “Use SalesMora to show my new leads.”</li>
        </ol>
        <p className="m-0 text-muted">Available actions depend on your SalesMora permissions.</p>
      </section>
    </div>
  );
}

function Panel({ data, serverUrl, onChange }: ConnectionPanelProps) {
  const [app, setApp] = useState<AIApplication>();
  const [removal, setRemoval] = useState<Removal>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { cards, blocked } = connectionOptions(data);
  const help: string[] = [];
  if (!serverUrl && data.limit !== 0) help.push(notices.launch);
  if (blocked === notices.full) help.push(notices.full);
  const selected = cards.find((card) => card.application === app && card.available);
  const viewer = data.members.find((member) => member.userId === data.viewerId);
  const { workspaceId } = data;

  async function save(member: Member, connection?: Connection) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await onChange(
        connection
          ? { action: 'disconnect', workspaceId, connectionId: connection.id }
          : { action: 'eligibility', workspaceId, memberId: member.userId, enabled: !member.enabled },
      );
      setRemoval(undefined);
      setMessage(notices.saved);
    } catch {
      setError(notices.failed);
    } finally {
      setBusy(false);
    }
  }

  function confirmDisconnect(member: Member, connection: Connection) {
    setError('');
    setRemoval({ member, connection });
  }

  return (
    <section aria-label="AI connections" className="grid min-w-0 gap-5 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center">
            <h2 className="m-0 text-xl font-semibold">Your apps</h2>
            {help.length > 0 && <HelpTooltip label="About app connections" paragraphs={help} />}
          </div>
          <p className="mb-0 mt-1 text-sm text-muted">
            Each member uses one connection per app, across all devices.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold capitalize">
            {data.plan === 'free' ? 'No subscription' : data.plan}
          </span>
          {data.limit !== 0 && (
            <StatusBadge
              tone="info"
              label={
                data.limit === null ? `${data.used} used · Unlimited` : `${data.used} of ${data.limit} used`
              }
            />
          )}
        </div>
      </div>
      {blocked && !help.includes(blocked) && (
        <p className="m-0 rounded-xl border border-line bg-paper p-4 text-sm">{blocked}</p>
      )}
      <div
        className="grid min-w-0 gap-4"
        style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,19rem),1fr))' }}
      >
        {cards.map(({ application, available, connection }) => (
          <article
            key={application}
            className="flex min-w-0 flex-col items-start gap-4 rounded-2xl border border-line bg-paper p-4"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <h3 className="m-0 flex shrink-0 items-center gap-2 text-base font-semibold">
                <Image
                  src={`/branding/ai-connections/${application}.svg`}
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                />
                {copy.apps[application]}
              </h3>
              <StatusBadge
                dot
                tone={connection ? 'success' : 'neutral'}
                label={connection ? 'Connected' : available && serverUrl ? 'Ready to connect' : 'Unavailable'}
              />
            </div>
            {((available && serverUrl) || connection) && (
              <div className="mt-auto flex w-full items-center justify-between gap-2">
                {available && serverUrl && (
                  <button
                    type="button"
                    className="seafoam-action min-h-11 cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold focus-visible:focus-ring"
                    aria-label={`${connection ? 'Add device for' : 'Set up'} ${copy.apps[application]}`}
                    onClick={() => setApp(application)}
                  >
                    {connection ? 'Add device' : 'Set up'}
                  </button>
                )}
                {viewer && connection && (
                  <button
                    type="button"
                    className={action}
                    disabled={busy}
                    aria-label={`Disconnect ${copy.apps[application]} for ${viewer.name}`}
                    onClick={() => confirmDisconnect(viewer, connection)}
                  >
                    Disconnect
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      <div role="status" className="empty:hidden text-sm font-semibold text-success">
        {message}
      </div>
      {error && !removal && (
        <p className="m-0 text-sm text-error" role="alert">
          {error}
        </p>
      )}
      {data.canManage && data.limit !== 0 && (
        <div className="rounded-2xl border border-line bg-paper p-5">
          <h2 className="m-0 text-lg font-semibold">Workspace members</h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Allow members to connect using their current role. Turning access off disconnects every app.
            Changes may take up to 15 minutes.
          </p>
          {data.members.map((member) => (
            <div
              key={member.userId}
              className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-line py-3"
            >
              <div className="min-w-0 wrap-anywhere text-sm">
                <strong>
                  {member.name}
                  {member.userId === data.viewerId ? ' (you)' : ''}
                </strong>
                <div className="capitalize text-muted">{member.role}</div>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                {member.connections.length > 0 && (
                  <select
                    aria-label={`Connections for ${member.name}`}
                    className="min-h-11 w-48 max-w-full cursor-pointer rounded-lg border border-line bg-paper px-3 text-sm text-ink focus-visible:focus-ring"
                    value=""
                    disabled={busy}
                    onChange={(event) => {
                      const connection = member.connections.find(
                        (item) => item.id === event.currentTarget.value,
                      );
                      if (connection) confirmDisconnect(member, connection);
                    }}
                  >
                    <option value="" disabled hidden>
                      {member.connections.length === 1
                        ? '1 connection'
                        : `${member.connections.length} connections`}
                    </option>
                    {member.connections.map((connection) => (
                      <option key={connection.id} value={connection.id}>
                        Disconnect {copy.apps[connection.application]}
                      </option>
                    ))}
                  </select>
                )}
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary focus-visible:focus-ring"
                    aria-label={`Allow AI connections for ${member.name}`}
                    checked={member.enabled}
                    disabled={busy}
                    onChange={() => {
                      if (member.enabled) {
                        setError('');
                        setRemoval({ member });
                      } else void save(member);
                    }}
                  />
                  Allow AI connections
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
      {app && selected && serverUrl && (
        <SideDrawer
          open
          title={`Set up ${copy.apps[app]}`}
          description={
            selected.connection
              ? 'Use the same SalesMora account to add another device without using another connection.'
              : app === 'codex'
                ? 'Codex shares its server settings with the ChatGPT desktop app.'
                : undefined
          }
          onClose={() => setApp(undefined)}
        >
          <SetupInstructions app={app} serverUrl={serverUrl} />
        </SideDrawer>
      )}
      {removal && (
        <ConfirmDialog
          open
          destructive
          pending={busy}
          error={error}
          title={
            removal.connection
              ? `Disconnect ${copy.apps[removal.connection.application]} for ${removal.member.name}?`
              : `Turn off AI access for ${removal.member.name}?`
          }
          description={`${removal.connection ? 'This disconnects this app' : 'This disconnects all apps'} on every device. ${notices.revoke}`}
          confirmLabel={removal.connection ? 'Disconnect' : 'Turn off access'}
          onClose={() => {
            setRemoval(undefined);
            setError('');
          }}
          onConfirm={() => save(removal.member, removal.connection)}
        />
      )}
    </section>
  );
}
