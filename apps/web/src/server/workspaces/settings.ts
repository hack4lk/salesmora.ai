import 'server-only';
import { authorize } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceMutation } from '@salesmora/data';
import { businessProfileSchema, type BusinessProfileDetails } from '@salesmora/contracts';
import { authorizedWorkspace, enabledPermissions } from '../authorization/permissions';
import { database } from './store';

export async function workspaceSettings(userId: string, workspaceId: string) {
  return authorizedWorkspace(userId, workspaceId, false, async (trx, context) => {
    const readBusiness = authorize(context, { permission: 'settings.business.read' }).allowed;
    if (!readBusiness && !authorize(context, { permission: 'permissions.read' }).allowed && !authorize(context,{permission:'billing.read'}).allowed && !authorize(context,{permission:'billing.manage'}).allowed) throw new AuthorizationAccessError();
    if (!readBusiness) return { context, profile: null };
    const profile = await trx<BusinessProfileDetails>('workspaces').where('id', workspaceId).first('businessName', 'businessType', 'postalCode', 'serviceRange');
    if (!profile) throw new AuthorizationAccessError();
    const services = await trx('workspaceServices').where({ workspaceId }).whereNull('archivedAt').select<{ name: string }[]>('name').orderBy('name');
    return { context, profile: { ...profile, services: services.map(row => row.name) } };
  });
}

export async function updateBusinessProfile(userId: string, workspaceId: string, expected: BusinessProfileDetails, input: unknown) {
  return withCurrentWorkspaceMutation(database(), { userId, workspaceId }, enabledPermissions, async (trx, context) => {
    if (!authorize(context, { permission: 'settings.business.update' }).allowed) throw new AuthorizationAccessError();
    const parsed = businessProfileSchema.safeParse(input);
    if (!parsed.success) return 'invalid' as const;
    const updated = await trx('workspaces').where('id', workspaceId).andWhere(expected).update(parsed.data);
    return updated === 1 ? 'saved' as const : 'conflict' as const;
  });
}
