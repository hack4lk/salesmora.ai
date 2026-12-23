import type { Knex } from 'knex';
import { aiOperationalDefaultsInput, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { readEstimateBusinessProfile } from '../estimates/business-profile';
import { readLeadAssignmentSettings } from '../lead-assignment-settings/store';
import { readWorkOrderSettings } from '../work-orders/settings';

export async function readAIOperationalDefaults(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  if (authority.grants['settings.business.read'] !== 'enabled' || authority.grants['settings.defaults.detail'] !== 'enabled')
    throw new AuthorizationAccessError();
  const { area } = aiOperationalDefaultsInput.parse(raw);
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async trx => {
    if (area === 'estimates') {
      const { record } = await readEstimateBusinessProfile(trx, identity, enabled);
      const { validForDays, requireServiceAddress } = record.profile;
      return { area, validForDays: Number(validForDays), requireServiceAddress };
    }
    if (area === 'leads') {
      const result = await readLeadAssignmentSettings(trx, identity, enabled);
      return { area, assignment: result.value.kind };
    }
    const { settings } = await readWorkOrderSettings(trx, identity, enabled);
    return { area, signoffRequired: settings.signoffRequired };
  });
}
