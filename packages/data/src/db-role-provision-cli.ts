import { provisionDatabaseRoles } from './db-role-provision';

try {
  await provisionDatabaseRoles(process.env);
  console.log('Database roles created.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Database role provisioning failed');
  process.exitCode = 1;
}
