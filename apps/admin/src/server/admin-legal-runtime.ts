import 'server-only';
import { createDatabase } from '@salesmora/data/database';
import { getAdminAuthConfiguration } from './auth-config';
import { createAdminLegalPublicationService } from './admin-legal-publication';

export function legalChangesEnabled() {
  const enabled = process.env.ADMIN_LEGAL_CHANGES_ENABLED;
  if (enabled === undefined || enabled === 'false') return false;
  if (enabled !== 'true') throw Error('Invalid admin legal changes configuration.');
  return true;
}

export const adminLegalDatabase = createDatabase(getAdminAuthConfiguration().databaseUrl);
export const adminLegal = createAdminLegalPublicationService(adminLegalDatabase);
