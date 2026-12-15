import { describe, expect, it } from 'vitest';
import { oneShotMigrationConnection } from './migrate-one-shot';

const local = {
  MIGRATION_TARGET: 'local-test',
  MIGRATION_DATABASE_URL: 'postgres://fixture:fixture-secret@host.docker.internal:55432/migration_test',
};
const production = {
  MIGRATION_TARGET: 'production',
  MIGRATION_DATABASE_URL: 'postgres://fixture:fixture-secret@postgres.railway.internal/salesmora_production',
  MIGRATION_CONFIRM: 'salesmora_production',
};

describe('one-shot migration target', () => {
  it('accepts explicit local and production targets', () => {
    expect(oneShotMigrationConnection(local)).toBe(local.MIGRATION_DATABASE_URL);
    expect(oneShotMigrationConnection(production)).toBe(production.MIGRATION_DATABASE_URL);
  });

  it.each([
    { ...local, MIGRATION_TARGET: '' },
    { ...local, MIGRATION_DATABASE_URL: production.MIGRATION_DATABASE_URL },
    { ...local, MIGRATION_DATABASE_URL: 'postgres://fixture:secret@localhost/production' },
    { ...production, MIGRATION_CONFIRM: '' },
    { ...production, MIGRATION_DATABASE_URL: 'postgres://fixture:secret@other.railway.internal/salesmora_production' },
    { ...production, MIGRATION_DATABASE_URL: `${production.MIGRATION_DATABASE_URL}?host=other` },
    { ...production, MIGRATION_DATABASE_URL: 'invalid-secret' },
  ])('rejects invalid targets without exposing credentials', env => {
    try {
      oneShotMigrationConnection(env);
      throw new Error('unsafe target accepted');
    } catch (error) {
      expect(String(error)).not.toContain('fixture-secret');
      expect(String(error)).not.toContain('invalid-secret');
      expect(String(error)).not.toContain('unsafe target accepted');
    }
  });
});
