import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createDatabase, initializeWorkspacePolicy } from '@salesmora/data';
import { archiveLegalDocumentVersion } from '@salesmora/data/legal-evidence';
import { scheduleLegalChange } from '../../../packages/data/src/legal-change-scheduling';

const connection = process.env.TEST_DATABASE_URL;
if (!connection || !/^\/legal_registration_e2e_[a-f0-9]+_test$/.test(new URL(connection).pathname) ||
    !['localhost', '127.0.0.1'].includes(new URL(connection).hostname) || connection === process.env.DATABASE_URL) {
  throw Error('This test requires its own local legal registration rehearsal database.');
}
const db = createDatabase(connection);
test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);
const password = 'fictional-test-password-123';
const invitedEmail = 'invited-legal@example.test';
const token = randomBytes(32).toString('hex');
let terms: string;
let privacy: string;
let nextPrivacy: string;
let unpublished: string;

const snapshot = (title: string) => ({
  title, contentsLabel: 'Contents', documentLabel: title, metadata: 'Version 1', notice: null,
  sections: [{ id: 'one', title: 'Example', paragraphs: [[{ text: `Archived ${title}` }]] }],
});

test.beforeAll(async () => {
  const ownerId = 'legal-rehearsal-owner';
  const workspaceId = randomUUID();
  await db('users').insert({ id: ownerId, name: 'Owner', email: 'legal-owner@example.test',
    emailVerified: true, createdAt: new Date(), updatedAt: new Date(), termsVersion: 'legacy', termsAcceptedAt: new Date() });
  await db.transaction(async trx => {
    await trx('workspaces').insert({ id: workspaceId, ownerId, businessName: 'Example Plumbing',
      businessType: 'plumbing', postalCode: '', serviceRange: '' });
    await trx('workspaceMemberships').insert({ workspaceId, userId: ownerId, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId: ownerId });
    await trx('workspaceInvitations').insert({ id: randomUUID(), workspaceId, email: invitedEmail,
      role: 'office', status: 'sent', inviterId: ownerId, tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 86_400_000), sentAt: new Date() });
  });
  terms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot: snapshot('Example Terms') });
  privacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '1', snapshot: snapshot('Example Privacy') });
  nextPrivacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '2', snapshot: snapshot('New Privacy') });
  unpublished = await archiveLegalDocumentVersion(db, { kind: 'terms', version: 'unpublished', snapshot: snapshot('Unpublished Terms') });
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
});
test.afterAll(async () => { await db.destroy(); });

async function fillSignup(page: Page, email?: string) {
  await page.locator('input[name=name]').fill('Legal Example');
  if (email) await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('input[name=confirmPassword]').fill(password);
  await page.getByRole('checkbox').check();
}

async function expectCurrentLinks(page: Page, privacyId: string) {
  const form = page.getByRole('form');
  await expect(form.getByRole('checkbox')).toHaveAccessibleName(/I agree to the Terms of Service.*and acknowledge the Privacy Policy/);
  await expect(form.getByRole('link', { name: /Terms of Service/ })).toHaveAttribute('href', `/legal-documents/${terms}`);
  await expect(form.getByRole('link', { name: /Privacy Policy/ })).toHaveAttribute('href', `/legal-documents/${privacyId}`);
}

async function expectEvidence(email: string, privacyId: string) {
  const user = await db('users').where({ email }).first();
  expect(user).toBeTruthy();
  expect(await db('legalAcceptanceEvents').where({ userId: user.id, source: 'explicit', privacyDocumentId: privacyId }).first())
    .toMatchObject({ termsDocumentId: terms, privacyDocumentId: privacyId });
}

test('standard signup displays and records exact publicly readable current snapshots', async ({ page }) => {
  await page.goto('/register');
  await expectCurrentLinks(page, privacy);
  const termsResponse = await page.request.get(`/legal-documents/${terms}`);
  expect(termsResponse.status()).toBe(200);
  expect(await termsResponse.text()).toContain('Archived Example Terms');
  await page.goto('/terms');
  await expect(page.getByText('Archived Example Terms')).toBeVisible();
  await page.goto('/register');
  expect((await page.request.get(`/legal-documents/${unpublished}`)).status()).toBe(404);
  expect((await page.request.get('/legal-documents/not-a-uuid')).status()).toBe(404);
  await fillSignup(page, 'standard-legal@example.test');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/setup/, { timeout: 30_000 });
  await expectEvidence('standard-legal@example.test', privacy);
});

test('a document change rejects stale signup and a reload displays the new snapshot', async ({ page }) => {
  await page.goto('/register');
  await expectCurrentLinks(page, privacy);
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: nextPrivacy });
  await fillSignup(page, 'stale-legal@example.test');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('form').getByRole('alert')).toContainText('refresh this page');
  expect(await db('users').where({ email: 'stale-legal@example.test' }).first()).toBeUndefined();
  expect(await db('legalAcceptanceEvents').where({ email: 'stale-legal@example.test' }).first()).toBeUndefined();
  await page.reload();
  await expectCurrentLinks(page, nextPrivacy);
  expect((await page.request.get(`/legal-documents/${privacy}`)).status()).toBe(404);
  await page.goto('/privacy');
  await expect(page.getByText('Archived New Privacy')).toBeVisible();
});

test('invited signup displays and records the same current snapshots', async ({ page }) => {
  await page.goto(`/accept-invitation?token=${token}`);
  await expectCurrentLinks(page, nextPrivacy);
  await fillSignup(page);
  await page.getByRole('button', { name: 'Set password and continue' }).click();
  await expect(page.getByRole('button', { name: 'Accept invitation', exact: true })).toBeVisible({ timeout: 30_000 });
  await expectEvidence(invitedEmail, nextPrivacy);
});

test('configured documents are still required when the gate is disabled', async ({ page }) => {
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: false });
  await page.goto('/register');
  await expectCurrentLinks(page, nextPrivacy);
  await fillSignup(page, 'disabled-gate@example.test');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/setup/, { timeout: 30_000 });
  await expectEvidence('disabled-gate@example.test', nextPrivacy);
});

test('published upcoming documents appear in both signup paths and remain labelled after cancellation', async ({ page }) => {
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true });
  const proposal = await scheduleLegalChange(db, {
    termsDocumentId: unpublished, privacyDocumentId: nextPrivacy,
    expectedCurrent: { termsDocumentId: terms, privacyDocumentId: nextPrivacy },
    effectiveAt: new Date(Date.now() + 31 * 86400_000), mode: 'normal',
    reason: 'Fictional policy update', approvedBy: 'fictional-staff-id',
  });
  const documentPath = `/legal-changes/${proposal.id}/documents/${unpublished}`;
  await page.goto('/terms');
  await expect(page.getByRole('region', { name: 'Upcoming document changes' }).getByRole('link', { name: 'View the published Terms' }))
    .toHaveAttribute('href', documentPath);
  await page.goto('/privacy');
  await expect(page.getByRole('region', { name: 'Upcoming document changes' })).toHaveCount(0);
  await page.goto('/register');
  await expectCurrentLinks(page, nextPrivacy);
  await expect(page.getByRole('link', { name: /Preview upcoming Terms/ })).toHaveAttribute('href', documentPath);
  expect((await page.request.get(documentPath)).status()).toBe(200);
  expect((await page.request.get(`/legal-changes/${proposal.id}/documents/${nextPrivacy}`)).status()).toBe(404);
  expect((await page.request.get(`/legal-changes/${randomUUID()}/documents/${unpublished}`)).status()).toBe(404);
  const inviteToken = randomBytes(32).toString('hex');
  const priorInvite = await db('workspaceInvitations').where({ tokenHash: createHash('sha256').update(token).digest('hex') }).first();
  await db('workspaceInvitations').insert({
    id: randomUUID(), workspaceId: priorInvite.workspaceId, email: 'upcoming-invite@example.test',
    role: 'office', status: 'sent', inviterId: priorInvite.inviterId,
    tokenHash: createHash('sha256').update(inviteToken).digest('hex'),
    expiresAt: new Date(Date.now() + 86_400_000), sentAt: new Date(),
  });
  await page.goto(`/accept-invitation?token=${inviteToken}`);
  await expectCurrentLinks(page, nextPrivacy);
  await expect(page.getByRole('link', { name: /Preview upcoming Terms/ })).toHaveAttribute('href', documentPath);
  await page.goto('/register');
  await fillSignup(page, 'late-legal@example.test');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/setup/, { timeout: 30_000 });
  await expectEvidence('late-legal@example.test', nextPrivacy);
  const lateUser = await db('users').where({ email: 'late-legal@example.test' }).first();
  expect(await db('legalChangeRecipients').where({ changeId: proposal.id, userId: lateUser.id }).first()).toBeUndefined();
  await db('legalDocumentChanges').where({ id: proposal.id }).update({ status: 'cancelled' });
  await page.goto(documentPath);
  await expect(page.getByRole('region', { name: 'Cancelled document change' })).toContainText('was cancelled');
  await expect(page.getByText('Archived Unpublished Terms')).toBeVisible();
  await page.goto('/terms');
  await expect(page.getByRole('region', { name: 'Upcoming document changes' })).toHaveCount(0);
  const privacyChange = await scheduleLegalChange(db, {
    termsDocumentId: terms, privacyDocumentId: privacy,
    expectedCurrent: { termsDocumentId: terms, privacyDocumentId: nextPrivacy },
    effectiveAt: new Date(Date.now() + 31 * 86400_000), mode: 'normal',
    reason: 'Fictional privacy update', approvedBy: 'fictional-staff-id',
  });
  const privacyPath = `/legal-changes/${privacyChange.id}/documents/${privacy}`;
  await page.goto('/privacy');
  await expect(page.getByRole('region', { name: 'Upcoming document changes' }).getByRole('link', { name: 'View the published Privacy Policy' }))
    .toHaveAttribute('href', privacyPath);
  await page.goto(privacyPath);
  await expect(page.getByRole('region', { name: 'Upcoming document changes' })).toContainText('not yet in effect');
  await expect(page.getByText('Archived Example Privacy')).toBeVisible();
  await db.transaction(async trx => {
    await trx('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: privacy });
    await trx('legalDocumentChanges').where({ id: privacyChange.id }).update({ status: 'activated' });
  });
  await page.goto('/privacy');
  await expect(page.getByText('Archived Example Privacy')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Upcoming document changes' })).toHaveCount(0);
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: false, termsDocumentId: null, privacyDocumentId: null });
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
  await expect(page.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
});

test('an existing session must accept the current documents after an update', async ({ page }) => {
  await db('legalGateSettings').where({ id: 1 }).update({
    enabled: true, termsDocumentId: terms, privacyDocumentId: nextPrivacy,
  });
  const latestPrivacy = await archiveLegalDocumentVersion(db, {
    kind: 'privacy', version: '3', snapshot: snapshot('Latest Privacy'),
  });
  const email = 'existing-session-legal@example.test';
  await page.goto('/register');
  await fillSignup(page, email);
  const signupResponse = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-up/email'));
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  expect((await signupResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/setup/, { timeout: 60_000 });
  await expectEvidence(email, nextPrivacy);

  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: privacy });
  const blocked = await page.request.get('/api/leads');
  expect(blocked.status()).toBe(428);
  expect(await blocked.json()).toMatchObject({ code: 'legal_acceptance_required' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/\/legal-acceptance/);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: /Privacy Policy/ }))
    .toHaveAttribute('href', `/legal-documents/${privacy}`);
  await expect(dialog.getByRole('link', { name: 'Request account deletion' }))
    .toHaveAttribute('href', /^mailto:/);
  const acceptedDocuments = { termsDocumentId: terms, privacyDocumentId: privacy, agreed: true };
  expect((await page.request.post('/api/legal/acceptance', {
    headers: { origin: 'https://other.example.test' }, data: acceptedDocuments,
  })).status()).toBe(403);
  expect((await page.request.post('/api/legal/acceptance', {
    headers: { origin: new URL(page.url()).origin }, data: { ...acceptedDocuments, agreed: false },
  })).status()).toBe(400);

  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: latestPrivacy });
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Agree and continue' }).click();
  await expect(dialog.getByRole('alert')).toContainText('documents have changed');
  expect(await db('legalAcceptanceEvents').where({ email, privacyDocumentId: privacy, source: 'explicit' }).first())
    .toBeUndefined();
  await page.reload();
  await expect(dialog.getByRole('link', { name: /Privacy Policy/ }))
    .toHaveAttribute('href', `/legal-documents/${latestPrivacy}`);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Agree and continue' }).click();
  await expect(page).toHaveURL(/\/setup/, { timeout: 30_000 });
  await expectEvidence(email, latestPrivacy);
  const status = await page.request.get('/api/legal/status');
  expect(status.status()).toBe(200);
  expect(await status.json()).toEqual({ required: false });
});

test('a pending workspace owner can request account deletion without accepting', async ({ page }) => {
  await db('legalGateSettings').where({ id: 1 }).update({
    enabled: true, termsDocumentId: terms, privacyDocumentId: privacy,
  });
  const email = 'pending-deletion-legal@example.test';
  await page.goto('/register');
  await fillSignup(page, email);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/setup/, { timeout: 60_000 });
  const user = await db('users').where({ email }).first();
  const workspaceId = randomUUID();
  await db.transaction(async trx => {
    await trx('workspaces').insert({ id: workspaceId, ownerId: user.id, businessName: 'Deletion Example',
      businessType: 'plumbing', postalCode: '', serviceRange: '' });
    await trx('workspaceMemberships').insert({ workspaceId, userId: user.id, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId: user.id });
  });
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: nextPrivacy });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/\/legal-acceptance/);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: 'Delete account' }))
    .toHaveAttribute('href', `/settings/account?workspace=${workspaceId}`);
  await dialog.getByRole('link', { name: 'Delete account' }).click();
  await expect(page).toHaveURL(new RegExp(`/settings/account\\?workspace=${workspaceId}`));
  expect((await page.request.get('/api/leads')).status()).toBe(428);

  const request = { workspaceId, password, confirmation: 'Deletion Example', acknowledged: true };
  const origin = new URL(page.url()).origin;
  expect((await page.request.post('/api/account/delete', {
    headers: { origin: 'https://other.example.test' }, data: request,
  })).status()).toBe(403);
  expect((await page.request.post('/api/account/delete', {
    headers: { origin }, data: { ...request, password: 'wrong-password' },
  })).status()).toBe(409);
  expect(await db('accountDeletionRequests').where({ userId: user.id }).first()).toBeUndefined();
  expect((await page.request.post('/api/account/delete', {
    headers: { origin }, data: request,
  })).status()).toBe(202);
  expect(await db('accountDeletionRequests').where({ userId: user.id, workspaceId }).first()).toBeTruthy();
  expect((await page.request.get('/api/legal/status')).status()).toBe(401);
});

test('a pending owner can navigate to subscription cancellation without accepting', async ({ page }) => {
  test.skip(process.env.SALESMORA_BILLING_TEST !== '1', 'Requires isolated billing-enabled rehearsal.');
  await db('legalGateSettings').where({ id: 1 }).update({
    enabled: true, termsDocumentId: terms, privacyDocumentId: privacy,
  });
  const email = 'pending-cancellation-legal@example.test';
  const origin = process.env.SALESMORA_E2E_ORIGIN ?? 'http://127.0.0.1:3002';
  const signup = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin }, data: { name: 'Legal Example', email, password, termsAccepted: true,
      documents: { termsDocumentId: terms, privacyDocumentId: privacy } },
  });
  expect(signup.status()).toBe(200);
  const user = await db('users').where({ email }).first();
  const workspaceId = randomUUID();
  const paidThrough = new Date(Date.now() + 30 * 86_400_000);
  await db.transaction(async trx => {
    await trx('workspaces').insert({ id: workspaceId, ownerId: user.id, businessName: 'Cancellation Example',
      businessType: 'plumbing', postalCode: '', serviceRange: '' });
    await trx('workspaceMemberships').insert({ workspaceId, userId: user.id, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId: user.id });
    await trx('workspaceSubscriptions').insert({ workspaceId, plan: 'standard', status: 'active',
      catalogVersion: 'fixture', paidThrough });
  });
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: nextPrivacy });
  await page.goto('/legal-acceptance');
  const dialog = page.getByRole('dialog');
  const blockedPaths: string[] = [];
  page.on('response', response => {
    if (response.status() === 428) blockedPaths.push(new URL(response.url()).pathname);
  });
  await expect(dialog.getByRole('link', { name: 'Cancel subscription' }))
    .toHaveAttribute('href', `/settings/billing?workspace=${workspaceId}`);
  await dialog.getByRole('link', { name: 'Cancel subscription' }).click({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel subscription', exact: true })).toBeEnabled();
  await expect.poll(() => blockedPaths).toContain('/api/notifications');
  await expect(page.getByRole('button', { name: 'Change plan', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Manage payment details' })).toHaveCount(0);
  expect((await page.request.get('/api/leads')).status()).toBe(428);

  const paidPreview = { workspaceId, action: 'preview', plan: 'premium' };
  expect((await page.request.post('/api/billing/plan', {
    headers: { origin: 'https://other.example.test' }, data: paidPreview,
  })).status()).toBe(403);
  expect((await page.request.post('/api/billing/plan', {
    headers: { origin }, data: paidPreview,
  })).status()).toBe(428);
  await expect(page).toHaveURL(new RegExp(`/settings/billing\\?workspace=${workspaceId}`));

  const quoteId = randomUUID();
  const actions: string[] = [];
  await page.route('**/api/billing/plan', async route => {
    const body = route.request().postDataJSON();
    actions.push(body.action);
    if (body.action === 'preview') {
      expect(body).toMatchObject({ workspaceId, plan: 'free' });
      await route.fulfill({ json: { id: quoteId, plan: 'free', kind: 'free', amountDue: 0,
        currency: 'usd', effectiveAt: paidThrough.toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString() } });
    } else {
      expect(body).toMatchObject({ workspaceId, action: 'confirm', quoteId });
      await route.fulfill({ json: { status: 'scheduled' } });
    }
  });
  await page.getByRole('button', { name: 'Cancel subscription', exact: true }).click({ timeout: 5000 });
  const cancellation = page.getByRole('dialog', { name: 'Cancel subscription' });
  await cancellation.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(cancellation.getByText('Cancellation scheduled', { exact: true })).toBeVisible();
  expect(actions).toEqual(['preview', 'confirm']);
  expect(await db('legalAcceptanceEvents').where({ email, privacyDocumentId: nextPrivacy, source: 'explicit' }).first())
    .toBeUndefined();
});

test('a pending verified owner can access an export without accepting', async ({ page, browser }) => {
  await db('legalGateSettings').where({ id: 1 }).update({
    enabled: true, termsDocumentId: terms, privacyDocumentId: privacy,
  });
  const origin = process.env.SALESMORA_E2E_ORIGIN ?? 'http://127.0.0.1:3002';
  const email = 'pending-export-legal@example.test';
  const signup = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin }, data: { name: 'Export Owner', email, password, termsAccepted: true,
      documents: { termsDocumentId: terms, privacyDocumentId: privacy } },
  });
  expect(signup.status()).toBe(200);
  const user = await db('users').where({ email }).first();
  const workspaceId = randomUUID();
  const { SALESMORA_LEGAL_EXPORT_ID: requestId, SALESMORA_LEGAL_EXPORT_DEK: dek,
    SALESMORA_LEGAL_EXPORT_IV: iv, SALESMORA_LEGAL_EXPORT_TAG: tag,
    SALESMORA_LEGAL_EXPORT_SIZE: size } = process.env;
  if (!requestId || !dek || !iv || !tag || !size) throw Error('The local export rehearsal fixture is required.');
  await db.transaction(async trx => {
    await trx('users').where({ id: user.id }).update({ emailVerified: true });
    await trx('workspaces').insert({ id: workspaceId, ownerId: user.id, businessName: 'Export Example',
      businessType: 'plumbing', postalCode: '', serviceRange: '' });
    await trx('workspaceMemberships').insert({ workspaceId, userId: user.id, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId: user.id });
    await trx.withSchema('admin').table('workspaceExportRequests').insert({
      id: requestId, workspaceId, workspaceName: 'Export Example', ownerUserId: user.id,
      ownerName: 'Export Owner', maskedOwnerEmail: 'fixture@example.test', requestedBy: 'fixture-staff',
      requestedByName: 'Fixture Staff', requestedByRole: 'support', reason: 'Customer requested an export.',
      state: 'ready', expiresAt: new Date(Date.now() + 86_400_000),
    });
    await trx.withSchema('admin').table('workspaceExportArtifacts').insert({
      requestId, objectKey: `admin-workspace-exports/${requestId}.zip.aesgcm`,
      encryptedDek: Buffer.from(dek, 'base64'), fileIv: Buffer.from(iv, 'base64'), fileAuthTag: Buffer.from(tag, 'base64'),
      archiveSizeBytes: Number(size), artifactSizeBytes: Number(size),
    });
  });
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: nextPrivacy });
  await page.goto('/legal-acceptance');
  await expect(page.getByRole('link', { name: 'Export data' })).toHaveAttribute('href', /^mailto:/);
  await page.goto(`/workspace-exports/${requestId}`);
  await expect(page.getByRole('heading', { name: 'Workspace export ready' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download encrypted ZIP' }))
    .toHaveAttribute('href', `/api/workspace-exports/${requestId}/download`);
  expect((await page.request.get('/api/leads')).status()).toBe(428);

  const anonymous = await browser.newContext();
  try {
    expect((await anonymous.request.get(`${origin}/api/workspace-exports/${requestId}/download`)).status()).toBe(401);
    const otherSignup = await anonymous.request.post(`${origin}/api/auth/sign-up/email`, {
      headers: { origin }, data: { name: 'Other User', email: 'other-export-legal@example.test', password,
        termsAccepted: true, documents: { termsDocumentId: terms, privacyDocumentId: nextPrivacy } },
    });
    expect(otherSignup.status()).toBe(200);
    expect((await anonymous.request.get(`${origin}/api/workspace-exports/${requestId}/download`)).status()).toBe(404);
    expect((await anonymous.request.get(`${origin}/workspace-exports/${requestId}`)).status()).toBe(404);
  } finally {
    await anonymous.close();
  }
  const download = await page.request.get(`/api/workspace-exports/${requestId}/download`);
  expect(download.status()).toBe(200);
  expect(download.headers()['content-type']).toBe('application/zip');
  expect((await download.body()).toString()).toBe('Fictional encrypted export rehearsal');
  expect(await db('accountAudit').where({ userId: user.id, action: 'workspace.export.downloaded' }).first()).toBeTruthy();
  await db('users').where({ id: user.id }).update({ emailVerified: false });
  expect((await page.request.get(`/api/workspace-exports/${requestId}/download`)).status()).toBe(404);
  expect((await page.request.get(`/workspace-exports/${requestId}`)).status()).toBe(404);
  await db('users').where({ id: user.id }).update({ emailVerified: true });
  await db.withSchema('admin').table('workspaceExportRequests').where({ id: requestId })
    .update({ expiresAt: new Date(Date.now() - 1_000) });
  expect((await page.request.get(`/api/workspace-exports/${requestId}/download`)).status()).toBe(404);
  expect(await db('legalAcceptanceEvents').where({ email, privacyDocumentId: nextPrivacy, source: 'explicit' }).first())
    .toBeUndefined();
});
