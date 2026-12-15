import { provisionBackupRole } from './backup-role-provision';

try {
  await provisionBackupRole(process.env);
  console.log('Backup role created.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Backup role provisioning failed');
  process.exitCode = 1;
}
