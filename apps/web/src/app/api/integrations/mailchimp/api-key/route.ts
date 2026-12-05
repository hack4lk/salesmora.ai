import { mailchimpApiKeyCommand } from '@salesmora/contracts';
import { AuthorizationAccessError } from '@salesmora/data';
import { mailchimpConfig } from '@salesmora/data/integrations/mailchimp';
import { getSession } from '../../../../../server/auth/session';
import { connectMailchimpApiKey } from '../../../../../server/integrations/mailchimp';

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

async function readCommand(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) return undefined;
      text += decoder.decode(value, { stream: true });
    }
    return mailchimpApiKeyCommand.parse(JSON.parse(text + decoder.decode()));
  } catch {
    return undefined;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function POST(request: Request) {
  const config = mailchimpConfig(process.env);
  if (!config) return new Response(null, { status: 404, headers });
  if (request.headers.get('origin') !== config.origin) return new Response(null, { status: 403, headers });
  const session = await getSession();
  if (!session) return new Response(null, { status: 401, headers });
  const command = await readCommand(request);
  if (!command) return new Response(null, { status: 400, headers });
  try {
    await connectMailchimpApiKey({ userId: session.user.id, workspaceId: command.workspaceId }, command.apiKey);
    return new Response(null, { status: 204, headers });
  } catch (error) {
    return new Response(null, { status: error instanceof AuthorizationAccessError ? 404 : 422, headers });
  }
}
