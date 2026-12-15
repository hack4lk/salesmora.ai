import { OneShotMigrationError, runOneShotMigration } from './migrate-one-shot';

try {
  await runOneShotMigration(process.env);
  console.log('One-shot database migration completed.');
} catch (error) {
  console.error(error instanceof OneShotMigrationError ? error.message : 'One-shot database migration failed');
  process.exitCode = 1;
}
