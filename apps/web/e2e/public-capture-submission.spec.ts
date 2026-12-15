import { expect as baseExpect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase, createCaptureDraft, beginCaptureRevision, saveCaptureDraft, readCapturePublicationReview, publishCaptureDraft, readCaptureSource } from '@salesmora/data';
import type { CaptureDraftConfiguration, PermissionId } from '@salesmora/contracts';
const expect = baseExpect.configure({ timeout: 40000 });
const target = process.env.TEST_DATABASE_URL, origin = process.env.SALESMORA_E2E_ORIGIN!, publicOrigin = process.env.CAPTURE_PUBLIC_ORIGIN!;
if (!target || target === process.env.DATABASE_URL || !new URL(target).pathname.endsWith('_test') || publicOrigin !== 'http://localhost:3018' || process.env.CAPTURE_TURNSTILE_TEST_ORIGIN !== 'http://127.0.0.1:3019') throw Error('Isolated submission fixture required.');
const db = createDatabase(target), runtime = new URL(target); runtime.searchParams.set('options', '-c role=salesmora_web'); const web = createDatabase(runtime.toString());
const enabled: PermissionId[] = ['leadCapture.read', 'leadCapture.create', 'leadCapture.update', 'leadCapture.activate'];
const delivery = { websiteReady: async () => true, gmailReady: async () => false };
test.afterAll(async () => { await web.destroy(); await db.destroy(); });
async function fill(page: Page, index: number) { await page.getByRole('textbox', { name: /^Visitor name/ }).fill(`Visitor ${index}`); await page.getByRole('textbox', { name: /^Visitor email/ }).fill(`visitor-${index}@example.test`); await page.getByRole('textbox', { name: /^Service requested/ }).fill('Repair'); await page.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true }).check(); }
async function checkDelayedHydration(page: Page, url: string) {
  let releaseScripts: () => void = () => {};
  const scriptsReady = new Promise<void>(resolve => { releaseScripts = resolve; });
  const scripts = '**/_next/**/*.js*';
  const submitted: string[] = [];
  await page.route(scripts, async route => { await scriptsReady; await route.continue(); });
  // This UI-only check must not consume attempts needed by the durable submission checks below.
  await page.route('**/api/public/capture/**', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON(); submitted.push(body.requestId);
    await route.fulfill({ json: { state: 'accepted', requestId: body.requestId } });
  });
  try {
    await page.goto(url, { waitUntil: 'commit' });
    await expect(page.getByText('Loading form. Please wait.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /^Visitor name/ })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true })).toBeDisabled();
    const submit = page.getByRole('button', { name: 'Send request', exact: true });
    await expect(submit).toBeDisabled();
    await submit.click({ force: true });
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url);
    expect(submitted).toHaveLength(0);
    releaseScripts();
    await expect(submit).toBeEnabled();
    await expect(page.getByText('Loading form. Please wait.')).toHaveCount(0);
    await fill(page, 0);
    await submit.click();
    await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible();
    expect(submitted).toHaveLength(1);
    await expect(page).toHaveURL(url);
  } finally {
    releaseScripts();
    await page.unroute(scripts);
    await page.unroute('**/api/public/capture/**');
  }
}
test('loader is a standalone cross-origin classic script', async ({ context, page }) => {
  test.setTimeout(120000);
  const response = await context.request.get(`${publicOrigin}/embed.js`); expect(response.status()).toBe(200); expect(response.headers()['content-type']).toContain('application/javascript');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:3019/host');
  await page.evaluate(({ publicOrigin }) => { const script = document.createElement('script'); script.src = `${publicOrigin}/embed.js`; script.setAttribute('data-public-key', 'a'.repeat(64)); document.body.append(script); }, { publicOrigin });
  await expect(page.locator('iframe')).toHaveCount(1).catch(error => { throw Error(`${error.message} Browser errors: ${JSON.stringify(errors)}`); }); expect(errors.filter(error => !error.includes('status of 404'))).toEqual([]);
});
test('real public writes, challenge verification, lost acknowledgements, stale forms and rate recovery are durable', async ({ browser, context, page }) => {
  test.setTimeout(480000); context.setDefaultTimeout(40000); const headers = { Origin: origin }, publicHeaders = { Origin: publicOrigin };
  expect((await context.request.post(`${origin}/api/auth/sign-up/email`, { headers, data: { name: 'Capture owner', email: `submit-${randomUUID()}@example.test`, password: 'Fictional-submit-password-42!', termsAccepted: true, plan: 'free' } })).ok()).toBe(true);
  const created = await context.request.post(`${origin}/api/workspaces`, { headers, data: { business: { businessName: 'Fixture business', businessType: 'plumbing' }, services: { services: ['drain-cleaning'], postalCode: '10013', serviceRange: '25-miles' }, team: { invitations: [] } } }); expect(created.status()).toBe(201); const { workspaceId } = await created.json(); const workspace = await db('workspaces').where({ id: workspaceId }).first(); const identity = { workspaceId, userId: workspace.ownerId };
  await db('workspaces').where({ id: workspaceId }).update({ planOverride: 'premium', planOverrideEndsAt: new Date(Date.now() + 86400000), planOverrideReason: 'Browser fixture', planOverrideId: randomUUID() });
  const configuration: CaptureDraftConfiguration = { schemaVersion: 1, type: 'website', contactRequired: true, fields: [{ id: 'name', key: 'name', label: 'Visitor name', type: 'short_text', required: true, options: [] }, { id: 'email', key: 'email', label: 'Visitor email', type: 'email', required: false, options: [] }, { id: 'service', key: 'service', label: 'Service requested', type: 'short_text', required: true, options: [] }], workflow: { assignment: { kind: 'default' }, stage: 'contacted', tags: ['Website'], notifyAssigned: true }, content: { businessName: 'Fixture business', title: 'Request service', intro: '', submitLabel: 'Send request', thankYou: 'Thanks for your request.', unavailableMessage: 'Please call our team.', businessEmail: '', businessPhone: '', showBusinessEmail: false, showBusinessPhone: false, consent: { id: 'contact', version: 1, label: 'I agree to be contacted.', required: true }, privacy: { label: 'Privacy', href: 'https://example.test/privacy' } } };
  async function publish(sourceId: string) { const review = await readCapturePublicationReview(web, identity, enabled, { workspaceId, sourceId }, delivery); return publishCaptureDraft(web, identity, enabled, { workspaceId, sourceId, requestId: randomUUID(), confirmed: true, expectedVersion: review.sourceVersion, draftVersion: review.draftVersion, configurationVersion: review.configurationVersion, baseApprovedVersion: review.baseApprovedVersion, timing: { kind: 'now' } }, delivery); }
  async function fixture(name: string) { const draft = await createCaptureDraft(web, identity, enabled, { workspaceId, requestId: randomUUID(), name, configuration }); await publish(draft.sourceId); return db('capturePublications').where({ sourceId: draft.sourceId }).first(); }
  const publication = await fixture('Submission fixture'), url = `${publicOrigin}/f/${publication.publicKey}`, endpoint = `${publicOrigin}/api/public/capture/${publication.publicKey}`;
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|violates.*directive/.test(message.text())) errors.push(message.text()); });
  await context.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', route => route.fulfill({ contentType: 'application/javascript', body: `window.turnstile={render:(el,opts)=>{const button=document.createElement('button');button.type='button';button.textContent='Complete test security check';button.onclick=()=>opts.callback('fixture-turnstile:'+opts.cData);el.append(button);return 'fixture';},remove:()=>{}};` }));
  await context.clearCookies();
  const noJavaScript = await browser.newContext({ javaScriptEnabled: false });
  try {
    for (const path of ['f', 'embed']) {
      const target = `${publicOrigin}/${path}/${publication.publicKey}`;
      const staticPage = await noJavaScript.newPage();
      await staticPage.goto(target);
      await expect(staticPage.getByRole('textbox', { name: /^Visitor name/ })).toBeDisabled({ timeout: 5000 });
      await expect(staticPage.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true })).toBeDisabled();
      await expect(staticPage.locator('noscript p')).toBeVisible();
      await expect(staticPage.locator('noscript p')).toHaveText('This form requires JavaScript. Enable it and reload the page.');
      const submit = staticPage.getByRole('button', { name: 'Send request', exact: true });
      await expect(submit).toBeDisabled();
      await submit.click({ force: true });
      await staticPage.keyboard.press('Enter');
      await expect(staticPage).toHaveURL(target);
      await staticPage.close();
      await checkDelayedHydration(page, target);
    }
  } finally { await noJavaScript.close(); }
  expect((await db('captureReceipts').where({ sourceId: publication.sourceId })).length).toBe(0);
  let lost = false; const retries: string[] = [];
  await page.route('**/api/public/capture/**', async route => { if (route.request().method() !== 'POST') return route.continue(); retries.push(route.request().postDataJSON().requestId); if (!lost) { lost = true; await route.fetch(); return route.abort('failed'); } return route.continue(); });
  await page.goto(url); await fill(page, 1); await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('button', { name: 'Retry same request', exact: true })).toBeVisible(); await expect(page.getByRole('textbox', { name: /^Visitor name/ })).toBeDisabled(); await page.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible(); expect(retries[0]).toBe(retries[1]); expect((await db('captureReceipts').where({ sourceId: publication.sourceId })).length).toBe(1); await page.unroute('**/api/public/capture/**');
  for (let index = 2; index <= 5; index++) { await page.goto(url); await fill(page, index); await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible(); }
  expect((await (await context.request.get('http://127.0.0.1:3019/stats')).json()).verifications).toBe(0);
  let lostChallengeAck = false;
  await page.route('**/api/public/capture/**', async route => { if (route.request().method() !== 'POST' || !route.request().postDataJSON().challengeToken || lostChallengeAck) return route.continue(); lostChallengeAck = true; await route.fetch(); return route.abort('failed'); });
  await page.goto(url); await fill(page, 6); await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('button', { name: 'Retry same request', exact: true })).toBeDisabled(); await page.getByRole('button', { name: 'Complete test security check', exact: true }).click(); await page.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(page.getByRole('button', { name: 'Retry same request', exact: true })).toBeEnabled(); await page.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible(); await page.unroute('**/api/public/capture/**');
  expect((await (await context.request.get('http://127.0.0.1:3019/stats')).json()).verifications).toBe(1); expect((await db('captureReceipts').where({ sourceId: publication.sourceId })).length).toBe(6);
  const view = await (await context.request.get(endpoint)).json();
  const body = (index: number) => ({ context: view.context, requestId: randomUUID(), answers: { name: `API visitor ${index}`, email: `api-${index}@example.test`, service: 'Repair' }, consent: { id: 'contact', version: 1, accepted: true }, website: '' });
  const providerRetry = body(7); const required = await (await context.request.post(endpoint, { headers: publicHeaders, data: providerRetry })).json(); expect(required.state).toBe('challenge-required');
  const withToken = { ...providerRetry, challengeToken: `fixture-turnstile:${required.cData}` }; await context.request.post('http://127.0.0.1:3019/drop-next');
  expect((await (await context.request.post(endpoint, { headers: publicHeaders, data: withToken })).json()).state).toBe('challenge-error'); expect((await (await context.request.post(endpoint, { headers: publicHeaders, data: withToken })).json()).state).toBe('accepted');
  const stats = await (await context.request.get('http://127.0.0.1:3019/stats')).json(); expect(stats.verifications).toBe(2); expect(stats.calls).toBe(3);
  const duplicate = { ...body(8), answers: { name: 'Possible duplicate', email: 'visitor-1@example.test', service: 'Repair' } }; const duplicateCheck = await (await context.request.post(endpoint, { headers: publicHeaders, data: duplicate })).json(); const duplicateResult = await (await context.request.post(endpoint, { headers: publicHeaders, data: { ...duplicate, challengeToken: `fixture-turnstile:${duplicateCheck.cData}` } })).json(); expect(duplicateResult).toEqual({ state: 'accepted', requestId: duplicate.requestId }); expect((await db('intakeItems').where({ sourceId: publication.sourceId }).first()).flags).toContain('duplicate');
  expect((await context.request.post(endpoint, { headers, data: body(99) })).status()).toBe(403);
  expect((await context.request.post(endpoint, { headers: publicHeaders, data: { ...body(99), workspaceId } })).status()).toBe(422);
  expect((await context.request.post(endpoint, { headers: publicHeaders, data: { ...body(99), website: 'bot.example' } })).status()).toBe(422);
  expect((await context.request.post(endpoint, { headers: { ...publicHeaders, 'Content-Type': 'application/json' }, data: JSON.stringify({ oversized: 'a'.repeat(262144) }) })).status()).toBe(413);
  for (let index = 9; index <= 20; index++) expect((await (await context.request.post(endpoint, { headers: publicHeaders, data: body(index) })).json()).state).toBe('challenge-required');
  const rate = await context.request.post(endpoint, { headers: publicHeaders, data: body(21) }); expect(rate.status()).toBe(429); expect(rate.headers()['retry-after']).toBeTruthy();
  await page.clock.install(); await page.goto(url); await fill(page, 21); await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('button', { name: 'Retry same request', exact: true })).toBeDisabled(); await expect(page.getByRole('textbox', { name: /^Visitor name/ })).toHaveValue('Visitor 21');
  await db('captureSubmissionAttempts').where({ publicationId: publication.id }).update({ expiresAt: new Date(Date.now() - 1000) }); await page.clock.fastForward(601000); await expect(page.getByRole('button', { name: 'Retry same request', exact: true })).toBeEnabled(); await page.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible();
  expect((await db('captureReceipts').where({ sourceId: publication.sourceId })).length).toBe(9);
  const stale = await fixture('Stale fixture'), staleURL = `${publicOrigin}/f/${stale.publicKey}`; await page.goto(staleURL); await fill(page, 30);
  const sourceRow = await db('captureSources').where({ id: stale.sourceId }).first(); const draft = await beginCaptureRevision(web, identity, enabled, { workspaceId, sourceId: stale.sourceId, requestId: randomUUID(), expectedVersion: sourceRow.version });
  await saveCaptureDraft(web, identity, enabled, { workspaceId, sourceId: stale.sourceId, requestId: randomUUID(), expectedVersion: draft.sourceVersion, expectedDraftVersion: draft.draftVersion, name: 'Revised fixture', configuration: { ...configuration, content: { ...configuration.content!, title: 'Revised public form', consent: { id: 'contact', version: 2, label: 'I agree to be contacted.', required: true } } } }); await publish(stale.sourceId);
  await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('button', { name: 'Refresh form', exact: true })).toBeVisible(); await expect(page.getByRole('textbox', { name: /^Visitor name/ })).toHaveValue('Visitor 30'); await page.getByRole('button', { name: 'Refresh form', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Revised public form', exact: true })).toBeVisible(); await expect(page.getByRole('textbox', { name: /^Visitor name/ })).toHaveValue('Visitor 30'); await expect(page.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true }).check(); await page.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible(); expect((await db('captureReceipts').where({ sourceId: stale.sourceId }).first()).evidence.consent.version).toBe(2);
  const embed = await fixture('Embedded fixture'); await page.goto(`${origin}/register`); await page.setContent(`<iframe title="Service form" src="${publicOrigin}/embed/${embed.publicKey}" style="width:100%;height:1000px;border:0"></iframe>`); const frame = page.frameLocator('iframe'); await frame.getByRole('textbox', { name: /^Visitor name/ }).fill('Embedded visitor'); await frame.getByRole('textbox', { name: /^Visitor email/ }).fill('embedded@example.test'); await frame.getByRole('textbox', { name: /^Service requested/ }).fill('Repair'); await frame.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true }).check(); await frame.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(frame.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible();
  expect((await db('captureReceipts').where({ sourceId: embed.sourceId })).length).toBe(1); expect(errors).toEqual([]); await page.close();
  const loaderSource = await fixture('Loader fixture');
  const installed = (await readCaptureSource(web, identity, enabled, { workspaceId, sourceId: loaderSource.sourceId }, publicOrigin)).installation!;
  const auth = await context.request.post(`${origin}/api/auth/sign-in/email`, { headers, data: { email: (await db('users').where({ id: identity.userId }).first()).email, password: 'Fictional-submit-password-42!' } }); expect(auth.ok()).toBe(true);
  const details = await context.request.get(`${origin}/api/lead-capture/${loaderSource.sourceId}?workspace=${workspaceId}`); expect(details.ok()).toBe(true); expect((await details.json()).installation).toEqual(installed);
  const dashboard = await context.newPage(); await dashboard.goto(`${origin}/lead-capture/${loaderSource.sourceId}?workspace=${workspaceId}&tab=publication`); await expect(dashboard.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible(); await expect(dashboard.getByRole('textbox', { name: 'Hosted form link' })).toHaveValue(installed.hostedUrl); await dashboard.close();
  await context.clearCookies();
  const host = await context.newPage(), cdp = await context.newCDPSession(host); await cdp.send('Network.setCookieControls', { enableThirdPartyCookieRestriction: true });
  const hostErrors: string[] = []; host.on('pageerror', error => hostErrors.push(error.message)); host.on('console', message => { if (message.type() === 'error' && /Content Security Policy|violates.*directive/.test(message.text())) hostErrors.push(message.text()); });
  await host.goto('http://127.0.0.1:3019/host');
  const script = installed.embeds.find(item => item.method === 'javascript')!.code;
  await host.setContent(`<html><body style="margin:0"><script>window.captureMessages=[];window.addEventListener('message',event=>{if(event.data?.type==='salesmora.capture.resize')window.captureMessages.push(event.data)});</script>${script}${script}</body></html>`);
  await expect(host.locator('iframe')).toHaveCount(2); const first = host.frameLocator('iframe').first();
  await expect(first.getByRole('heading', { name: 'Request service', exact: true })).toBeVisible();
  await expect.poll(async () => Number(await host.locator('iframe').first().getAttribute('height'))).not.toBe(1000);
  const natural = await host.locator('iframe').first().getAttribute('height');
  await host.evaluate(() => { const frame = document.querySelector('iframe')!, data = (window as unknown as { captureMessages: { channel: string }[] }).captureMessages[0]; window.postMessage({ type: 'salesmora.capture.resize', version: 1, channel: data.channel, height: 18000 }, location.origin); window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.test', source: frame.contentWindow, data: { type: 'salesmora.capture.resize', version: 1, channel: data.channel, height: 18000 } })); });
  const child = host.frames().find(frame => frame.url().includes(`/embed/${loaderSource.publicKey}`))!;
  await child.evaluate(() => { window.parent.postMessage({ type: 'salesmora.capture.resize', version: 1, channel: 'wrong', height: 18000 }, 'http://127.0.0.1:3019'); });
  await expect(host.locator('iframe').first()).toHaveAttribute('height', natural!);
  for (const width of [1440, 320]) { await host.setViewportSize({ width, height: 1000 }); await expect.poll(() => host.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
  await first.getByRole('textbox', { name: /^Visitor name/ }).fill('Loader visitor'); await first.getByRole('textbox', { name: /^Visitor email/ }).fill('loader@example.test'); await first.getByRole('textbox', { name: /^Service requested/ }).fill('Repair'); await first.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true }).check(); await first.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(first.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible();
  await expect.poll(async () => Number(await host.locator('iframe').first().getAttribute('height'))).toBeLessThan(Number(natural));
  expect((await db('captureReceipts').where({ sourceId: loaderSource.sourceId })).length).toBe(1); await expect(host.frameLocator('iframe').nth(1).getByRole('textbox', { name: /^Visitor name/ })).toHaveValue(''); expect(await context.cookies(publicOrigin)).toEqual([]);
  const metadata = await host.evaluate(() => (window as unknown as { captureMessages: Record<string, unknown>[] }).captureMessages); expect(metadata.length).toBeGreaterThan(0); for (const message of metadata) expect(Object.keys(message).sort()).toEqual(['channel', 'height', 'type', 'version']);
  const loaderEndpoint = `${publicOrigin}/api/public/capture/${loaderSource.publicKey}`, loaderView = await (await context.request.get(loaderEndpoint)).json();
  for (let index = 2; index <= 5; index++) expect((await (await context.request.post(loaderEndpoint, { headers: publicHeaders, data: { ...body(100 + index), context: loaderView.context } })).json()).state).toBe('accepted');
  await host.setContent(`<html><body style="margin:0">${script}</body></html>`); const challenged = host.frameLocator('iframe');
  await challenged.getByRole('textbox', { name: /^Visitor name/ }).fill('Challenged loader visitor'); await challenged.getByRole('textbox', { name: /^Visitor email/ }).fill('loader-challenge@example.test'); await challenged.getByRole('textbox', { name: /^Service requested/ }).fill('Repair'); await challenged.getByRole('checkbox', { name: 'I agree to be contacted.', exact: true }).check(); await challenged.getByRole('button', { name: 'Send request', exact: true }).click(); await expect(challenged.getByRole('button', { name: 'Complete test security check', exact: true })).toBeVisible();
  await host.screenshot({ path: '/private/tmp/capture-4e-loader-challenge-320.png', fullPage: true });
  await context.request.post('http://127.0.0.1:3019/drop-next'); await challenged.getByRole('button', { name: 'Complete test security check', exact: true }).click(); await challenged.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(challenged.getByRole('button', { name: 'Retry security check', exact: true })).toBeVisible(); await expect(challenged.getByRole('textbox', { name: /^Visitor name/ })).toHaveValue('Challenged loader visitor');
  await challenged.getByRole('button', { name: 'Retry security check', exact: true }).click(); await challenged.getByRole('button', { name: 'Complete test security check', exact: true }).last().click(); await challenged.getByRole('button', { name: 'Retry same request', exact: true }).click(); await expect(challenged.getByRole('heading', { name: 'Request received', exact: true })).toBeVisible(); expect((await db('captureReceipts').where({ sourceId: loaderSource.sourceId })).length).toBe(6);
  const row = await db('captureSources').where({ id: loaderSource.sourceId }).first(); const revision = await beginCaptureRevision(web, identity, enabled, { workspaceId, sourceId: loaderSource.sourceId, requestId: randomUUID(), expectedVersion: row.version }); await saveCaptureDraft(web, identity, enabled, { workspaceId, sourceId: loaderSource.sourceId, requestId: randomUUID(), expectedVersion: revision.sourceVersion, expectedDraftVersion: revision.draftVersion, name: 'Loader revised', configuration: { ...configuration, content: { ...configuration.content!, title: 'Revised loader form' } } }); await publish(loaderSource.sourceId);
  const revised = (await readCaptureSource(web, identity, enabled, { workspaceId, sourceId: loaderSource.sourceId }, publicOrigin)).installation!; expect(revised.hostedUrl).toBe(installed.hostedUrl); expect(revised.embeds).toEqual(installed.embeds); expect(revised.version).toBe(2);
  await host.setContent(`<html><body style="margin:0">${script}</body></html>`); await expect(host.frameLocator('iframe').getByRole('heading', { name: 'Revised loader form', exact: true })).toBeVisible();
  for (const status of ['paused', 'scheduled', 'archived']) { await db('captureSources').where({ id: loaderSource.sourceId }).update({ status, scheduledAt: status === 'scheduled' ? new Date(Date.now() + 60000) : null, timezone: status === 'scheduled' ? 'America/New_York' : null }); await host.setContent(`<html><body style="margin:0">${script}</body></html>`); await expect(host.frameLocator('iframe').getByText('Please call our team.', { exact: true })).toBeVisible(); await expect(host.frameLocator('iframe').getByRole('button', { name: 'Send request', exact: true })).toHaveCount(0); }
  await db('captureSources').where({ id: loaderSource.sourceId }).update({ status: 'active', scheduledAt: null, timezone: null });
  for (const table of ['workspaces', 'users']) { const id = table === 'workspaces' ? workspaceId : identity.userId; await db(table).where({ id }).update({ suspendedAt: new Date(), suspendedReason: 'Embed fixture' }); await host.setContent(`<html><body>${script}</body></html>`); await expect(host.frameLocator('iframe').getByText('Please call our team.', { exact: true })).toBeVisible(); await db(table).where({ id }).update({ suspendedAt: null, suspendedReason: null }); }
  expect((await db('captureReceipts').where({ sourceId: loaderSource.sourceId })).length).toBe(6);
  expect((await context.request.get(`${origin}/embed.js`)).status()).toBe(404); expect((await context.request.post(`${publicOrigin}/embed.js`)).status()).toBe(404); expect(hostErrors).toEqual([]); await host.close();
});
