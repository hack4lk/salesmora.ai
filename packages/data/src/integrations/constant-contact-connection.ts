import type { CustomerMarketingTrigger } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { ConstantContactProviderError, openConstantContactCredential, refreshConstantContactToken,
  sealConstantContactCredential, type ConstantContactConfig } from './constant-contact';

export const constantContactConnections = 'workspaceConstantContactConnections';

export type ConstantContactConnection = {
  workspaceId: string; revision: string; credential: string; enabled: boolean;
  listId: string | null; listName: string | null; trigger: CustomerMarketingTrigger | null;
};

/** Caller holds the workspace lock and commits any rotation before using the returned token. */
export async function constantContactAccessToken(trx: Knex.Transaction, config: ConstantContactConfig,
  row: ConstantContactConnection) {
  const { workspaceId, revision } = row;
  let credential;
  try { credential = openConstantContactCredential(config, workspaceId, row.credential); }
  catch { throw new ConstantContactProviderError(401); }
  if (credential.expiresAt <= Date.now() + 60_000) {
    credential = await refreshConstantContactToken(config, credential.refreshToken);
    await trx(constantContactConnections).where({ workspaceId, revision }).update({
      credential: sealConstantContactCredential(config, workspaceId, credential),
    });
  }
  return { token: credential.accessToken, revision };
}
