import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { permissionIds, type InvoiceDraftValues, type EstimateDraftValues } from '@salesmora/contracts';
import { initializeWorkspacePolicy } from '../authorization/store';
import { migrateFreshBaseline } from '../baseline-runner';
import { createDatabase } from '../database';
import { createEstimateDraft, readEstimateEditor } from '../estimates/drafts';
import { readEstimateCustomerLink, readEstimateSharingReview, readPublicEstimate, shareEstimate } from '../estimates/sharing';
import { readEstimateDecisionReview, recordEstimateDecision } from '../estimates/decisions';
import { readInvoiceConversionReview } from '../invoices/conversion';
import { createInvoiceDraft } from '../invoices/drafts';
import { issueInvoice, readInvoiceIssuanceReview, readIssuedInvoice } from '../invoices/issuance';
import { readInvoicePayment } from '../invoices/payments';
import { createInvoicePublicLink, readPublicInvoice } from '../invoices/public-links';
import { voidInvoice } from '../invoices/void';
import { sealSquareCredential, squareConfig } from './square';
import { processSquareInvoiceCheckout, processSquareEstimateCheckout } from './square-invoice-checkout';

process.loadEnvFile(fileURLToPath(new URL('../../../../.env.local', import.meta.url)));
const target = new URL(process.env.TEST_DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1'].includes(target.hostname) || target.port !== '55432' || target.pathname !== '/salesmora_test') {
  throw new Error('The Square rehearsal requires the local test database host.');
}
const production = process.argv.includes('--production');
Object.assign(process.env, {
  SQUARE_ENABLED: 'true', SQUARE_CHECKOUT_ENABLED: 'true', SQUARE_ESTIMATE_DEPOSIT_ENABLED: 'true', BETTER_AUTH_URL: 'https://fixture.example.test',
  SQUARE_ENVIRONMENT: production ? 'production' : 'sandbox',
  SQUARE_SANDBOX_APPLICATION_ID: 'sandbox-sq0idb-fixture', SQUARE_SANDBOX_APPLICATION_SECRET: 'fixture-secret',
  SQUARE_PRODUCTION_APPLICATION_ID: 'sq0idp-fixture', SQUARE_PRODUCTION_APPLICATION_SECRET: 'fixture-secret',
  SQUARE_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString('base64'),
});
const config = squareConfig(process.env)!;
const admin = createDatabase(target.href);
const name = `square_checkout_${randomUUID().replaceAll('-', '')}_test`;
target.pathname = '/' + name;
const db = createDatabase(target.href);
const asRole = (role: string, password: string | undefined) => {
  if (!password) throw new Error('A local runtime role password is required.');
  const url = new URL(target);
  url.username = role;
  url.password = password;
  return createDatabase(url.href);
};
const web = asRole('salesmora_web', process.env.DB_WEB_PASSWORD);
const worker = asRole('salesmora_worker', process.env.DB_WORKER_PASSWORD);
const workspaceId = randomUUID(), userId = randomUUID(), customerId = randomUUID(), revision = randomUUID();
const identity = { workspaceId, userId }, permissions = [...permissionIds];
const merchantId = 'fixture-merchant', locationId = 'fixture-location';
const paymentUrl = production ? 'https://squareup.com/pay-invoice/fixture' : 'https://squareupsandbox.com/pay-invoice/fixture';
const calls: { path: string; key?: string }[] = [];
let lostPublishResponse = false;
let expectedCharge = 12345;
const request: typeof fetch = async (url, options) => {
  const { origin, pathname } = new URL(String(url));
  assert.equal(origin, production ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com');
  const body = options?.body ? JSON.parse(String(options.body)) : {};
  calls.push({ path: pathname, key: body.idempotency_key });
  const location = { id: locationId, merchant_id: merchantId, status: 'ACTIVE', currency: 'USD', capabilities: ['CREDIT_CARD_PROCESSING'] };
  const invoice = { id: 'inv:fixture', order_id: 'order-1', location_id: locationId, version: 0, status: 'DRAFT' };
  switch (pathname) {
    case '/v2/locations/fixture-location':
      return Response.json({ location });
    case '/v2/customers':
      assert.deepEqual([body.given_name, body.email_address], ['Fixture Customer', 'customer@example.test']);
      return Response.json({ customer: { id: 'customer-1' } });
    case '/v2/orders':
      assert.deepEqual(body.order.line_items[0].base_price_money, { amount: expectedCharge, currency: 'USD' });
      return Response.json({ order: { id: 'order-1', location_id: locationId, total_money: { amount: expectedCharge, currency: 'USD' } } });
    case '/v2/invoices':
      assert.equal(body.invoice.delivery_method, 'SHARE_MANUALLY');
      assert.deepEqual(body.invoice.accepted_payment_methods, { card: true });
      assert.equal(body.invoice.payment_requests[0].automatic_payment_source, 'NONE');
      return Response.json({ invoice });
    case '/v2/invoices/inv%3Afixture/publish':
      if (!lostPublishResponse) {
        lostPublishResponse = true;
        throw new TypeError('Fictional lost publish response');
      }
      return Response.json({ invoice: { ...invoice, status: 'UNPAID', public_url: paymentUrl,
        payment_requests: [{ computed_amount_money: { amount: expectedCharge, currency: 'USD' } }] } });
    default: throw new Error('Unexpected fixture request.');
  }
};

let created = false;
try {
  await admin.raw('CREATE DATABASE ??', [name]);
  created = true;
  await migrateFreshBaseline(db);
  await db.transaction(async trx => {
    const now = new Date();
    await trx('users').insert({ id: userId, name: 'Fixture owner', email: 'owner@example.test',
      createdAt: now, updatedAt: now, termsVersion: 'fixture', termsAcceptedAt: now });
    await trx('workspaces').insert({ id: workspaceId, ownerId: userId, businessName: 'Square fixture', businessType: 'plumbing',
      postalCode: '', serviceRange: '', planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 3600_000),
      planOverrideReason: 'Fixture', planOverrideId: randomUUID() });
    await trx('workspaceMemberships').insert({ workspaceId, userId, role: 'owner' });
    await initializeWorkspacePolicy(trx, identity);
    await trx('workspaceEstimateSettings').insert({ workspaceId, businessName: 'Fixture', address: '123 Main St', phone: '555-0100',
      replyToEmail: 'owner@example.test', requireServiceAddress: false });
    await trx('customers').insert({ workspaceId, id: customerId, name: 'Fixture Customer', type: 'person',
      companyName: '', email: 'customer@example.test', phone: '', location: '', internalNotes: '' });
    await trx('workspaceSquareConnections').insert({ workspaceId, revision, merchantId, merchantName: 'Fixture',
      locationId, locationName: 'Fixture office', checkoutAuthorized: true,
      credential: sealSquareCredential(config, workspaceId, {
        merchantId, accessToken: 'fixture-access', refreshToken: 'fixture-refresh', expiresAt: Date.now() + 3600_000,
      }) });
    await trx.withSchema('admin').table('featureFlags').whereIn('id', ['invoice.sharing.enabled', 'estimate.sharing.enabled'])
      .update({ enabled: true, defaultEnabled: true });
  });
  const values: InvoiceDraftValues = {
    details: { name: 'Fixture repair', recipientName: 'Fixture Customer', recipientEmail: 'customer@example.test', serviceAddress: '', ownerId: userId },
    items: [{ description: 'Repair', quantity: '1', unitPrice: '123.45', taxable: false, included: false }],
    totals: { discount: { type: 'none' }, taxRate: '0' },
    terms: { message: '', paymentTerms: '', termsNote: '', issueDate: '', dueDate: '2029-01-05' },
    scope: '', internalNotes: '', paymentLink: 'https://example.test/manual',
  };
  const draft = await createInvoiceDraft(web, identity, permissions, { workspaceId, customerId, parentType: 'customer',
    parentId: customerId, submissionId: randomUUID(), values });
  const query = { workspaceId, invoiceId: draft.id };
  const review = await readInvoiceIssuanceReview(web, identity, permissions, query);
  assert.deepEqual(review.issues, []);
  assert.equal(review.squareCheckoutRevision, revision);
  const issue = { ...query, reviewHash: review.reviewHash, expectedVersion: review.version, submissionId: randomUUID() };
  await assert.rejects(issueInvoice(web, identity, permissions, { ...issue, squareCheckout: randomUUID() }), /changed/);
  const issued = await issueInvoice(web, identity, permissions, { ...issue, squareCheckout: revision });
  assert.deepEqual(await issueInvoice(web, identity, permissions, { ...issue, squareCheckout: revision }), issued);
  assert.equal((await readIssuedInvoice(web, identity, permissions, query)).paper.content.paymentLink, undefined);
  const checkout = () => db('squareInvoiceCheckouts').where(query).first();
  assert.equal((await checkout()).status, 'queued');
  const link = await createInvoicePublicLink(web, identity, permissions, query);
  const before = await readPublicInvoice(web, link.token, 'square-before');
  assert.ok(before.state === 'ready');
  assert.equal(before.value.squarePaymentUrl, undefined);
  assert.equal(before.value.squarePaymentPending, true);
  assert.equal((await readInvoicePayment(web, identity, permissions, query)).canManagePayments, false);
  for (let step = 0; step < 5; step++) await processSquareInvoiceCheckout(worker, config, request);
  assert.equal((await checkout()).publishStarted, true);
  assert.equal((await checkout()).attempts, 1);
  assert.equal((await checkout()).status, 'queued');
  await db('squareInvoiceCheckouts').where(query).update({ availableAt: new Date(0) });
  await Promise.all([processSquareInvoiceCheckout(worker, config, request), processSquareInvoiceCheckout(worker, config, request)]);
  const publishCalls = calls.filter(call => call.path.endsWith('/publish'));
  assert.equal(publishCalls.length, 2);
  assert.ok(publishCalls[0].key);
  assert.equal(publishCalls[0].key, publishCalls[1].key);
  assert.equal((await checkout()).status, 'ready');
  const after = await readPublicInvoice(web, link.token, 'square-after');
  assert.ok(after.state === 'ready');
  assert.equal(after.value.squarePaymentUrl, paymentUrl);
  assert.equal(after.value.squarePaymentPending, undefined);
  assert.notEqual(after.value.paymentStatus, 'paid');
  await assert.rejects(voidInvoice(web, identity, permissions,
    { ...query, expectedSnapshotHash: issued.snapshotHash, reason: 'Fixture cancellation' }), /changed|conflict/i);
  expectedCharge = 5000;
  const estimateValues: EstimateDraftValues = {
    details: values.details,
    items: [{ description: 'Repair', quantity: '1', unitPrice: '200', taxable: false, included: false }],
    totals: values.totals,
    terms: { message: '', paymentTerms: '', termsNote: '', deposit: { type: 'percent', value: '25' },
      validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10) },
    scope: '', internalNotes: '', paymentLink: 'https://example.test/manual-estimate', squareDepositRevision: revision,
  };
  const estimate = await createEstimateDraft(web, identity, permissions, { workspaceId, customerId,
    parentType: 'customer', parentId: customerId, submissionId: randomUUID(), values: estimateValues });
  const seed = await readEstimateEditor(web, identity, permissions, estimate.id);
  assert.equal(seed.estimate?.values.squareDepositRevision, revision);
  assert.equal(seed.estimate?.values.paymentLink, estimateValues.paymentLink);
  const estimateReview = await readEstimateSharingReview(web, identity, permissions, estimate.id);
  assert.deepEqual(estimateReview.issues, []);
  assert.equal(estimateReview.draftPaper?.content.paymentLink, '');
  const publish = { workspaceId, estimateId: estimate.id, expectedVersion: estimate.version,
    snapshotHash: estimateReview.snapshotHash, submissionId: randomUUID(), mode: 'publish' };
  const shared = await shareEstimate(web, identity, permissions, publish);
  assert.deepEqual(await shareEstimate(web, identity, permissions, publish), shared);
  const estimateLink = await readEstimateCustomerLink(web, identity, permissions, estimate.id);
  assert.equal((await readPublicEstimate(web, estimateLink.path.slice(3), 'estimate-before')).state, 'ready');
  for (let step = 0; step < 5; step++) await processSquareEstimateCheckout(worker, config, request);
  const depositPage = await readPublicEstimate(web, estimateLink.path.slice(3), 'estimate-ready');
  assert.ok(depositPage.state === 'ready');
  assert.deepEqual(depositPage.squareDeposit, { status: 'ready', paymentUrl });
  assert.equal(depositPage.snapshot.amounts.depositCents, 5000);
  assert.equal(depositPage.snapshot.amounts.totalCents, 20000);
  assert.equal(depositPage.snapshot.content.paymentLink, '');
  const decision = await readEstimateDecisionReview(web, identity, permissions, estimate.id);
  await recordEstimateDecision(web, identity, permissions, { workspaceId, estimateId: estimate.id, mode: 'record',
    outcome: 'accepted', expectedVersion: shared.version, snapshotHash: decision.snapshotHash,
    expectedDecisionId: null, decisionDate: decision.today, channel: 'phone', note: '', submissionId: randomUUID() });
  await assert.rejects(readInvoiceConversionReview(web, identity, permissions, { workspaceId, estimateId: estimate.id }),
    /Square deposit checkout is queued or publication has started/);

  await db('workspaces').where({ id: workspaceId })
    .update({ planOverride: null, planOverrideEndsAt: null, planOverrideReason: null, planOverrideId: null });
  const freeDraft = await createInvoiceDraft(web, identity, permissions, { workspaceId, customerId, parentType: 'customer',
    parentId: customerId, submissionId: randomUUID(), values });
  const freeQuery = { workspaceId, invoiceId: freeDraft.id };
  const freeReview = await readInvoiceIssuanceReview(web, identity, permissions, freeQuery);
  assert.equal(freeReview.squareCheckoutRevision, undefined);
  await assert.rejects(issueInvoice(web, identity, permissions, {
    ...freeQuery, reviewHash: freeReview.reviewHash, expectedVersion: freeReview.version, submissionId: randomUUID(), squareCheckout: revision,
  }), /changed/);
  assert.equal(await db('squareInvoiceCheckouts').where(freeQuery).first(), undefined);
  const replacementLink = 'https://payments.example.test/new-invoice';
  const manualIssue = { ...freeQuery, reviewHash: freeReview.reviewHash, expectedVersion: freeReview.version,
    submissionId: randomUUID(), paymentLink: replacementLink };
  const manual = await issueInvoice(web, identity, permissions, manualIssue);
  assert.deepEqual(await issueInvoice(web, identity, permissions, manualIssue), manual);
  await assert.rejects(issueInvoice(web, identity, permissions, { ...manualIssue, paymentLink: '' }), /changed/);
  assert.equal((await readIssuedInvoice(web, identity, permissions, freeQuery)).paper.content.paymentLink, replacementLink);
  const manualLink = await createInvoicePublicLink(web, identity, permissions, freeQuery);
  const publicManual = await readPublicInvoice(web, manualLink.token, 'invoice-manual');
  assert.ok(publicManual.state === 'ready');
  assert.equal(publicManual.value.paper.content.paymentLink, replacementLink);
  console.log('PASS Square issuance, safe publish retry, public link, manual-payment guards, Free-plan denial and a manual link entered during review, and publishing only the frozen estimate deposit.');
} finally {
  await Promise.all([web.destroy(), worker.destroy(), db.destroy()]);
  if (created) await admin.raw('DROP DATABASE ?? WITH (FORCE)', [name]);
  await admin.destroy();
}
