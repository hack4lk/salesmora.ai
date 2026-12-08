import type { Knex } from 'knex';

const planChecks = [
  { table: 'public.users', name: 'users_registration_plan_check',
    rule: `"registrationPlan" IN ('free', 'starter', 'standard', 'premium')` },
  { table: 'public.workspaceSubscriptions', name: 'workspace_subscriptions_plan_check',
    rule: `plan IN ('free', 'starter', 'standard', 'premium') AND "intendedPlan" IN ('free', 'starter', 'standard', 'premium')` },
  { table: 'public.billingCheckoutAttempts', name: 'billing_checkout_attempts_plan_check',
    rule: `plan IN ('starter', 'standard', 'premium')` },
  { table: 'public.billingPlanChanges', name: 'billing_plan_changes_target_plan_check',
    rule: `"targetPlan" IN ('free', 'starter', 'standard', 'premium')` },
  { table: 'public.captureAccessChecks', name: 'capture_access_checks_target_plan_check',
    rule: `"targetPlan" IN ('free', 'starter', 'standard', 'premium')` },
  { table: 'admin.featureFlagOverrides', name: 'feature_flag_overrides_plan_check',
    rule: `"targetType" <> 'plan' OR "targetId" IN ('free', 'starter', 'standard', 'premium')` },
] as const;

export async function up(db: Knex) {
  for (const { table, name, rule } of planChecks) {
    const { rows } = await db.raw<{ rows: { name: string }[] }>(`
      SELECT conname AS name FROM pg_constraint
      WHERE conrelid = to_regclass(?)
        AND contype = 'c'
        AND strpos(pg_get_constraintdef(oid), '''standard''') > 0
        AND strpos(pg_get_constraintdef(oid), '''premium''') > 0
    `, [table.split('.').map(part => `"${part}"`).join('.')]);
    if (rows.length !== 1) throw new Error(`Expected one existing plan constraint on ${table}.`);
    await db.raw(`ALTER TABLE ?? DROP CONSTRAINT ??, ADD CONSTRAINT ?? CHECK (${rule})`,
      [table, rows[0].name, name]);
  }
}

export async function down() {
  throw new Error('Starter plan data requires a forward migration.');
}
