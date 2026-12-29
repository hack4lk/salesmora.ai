import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createDatabase } from "@salesmora/data";
import type { WorkspacePolicy } from "@salesmora/contracts";
import { startInvoiceEmails } from "../../worker/src/invoice-emails";

const connection = process.env.TEST_DATABASE_URL;
if (!connection || !new URL(connection).pathname.endsWith("_test") ||
    !["127.0.0.1", "localhost"].includes(new URL(connection).hostname) ||
    connection === process.env.DATABASE_URL) {
  throw new Error("Use a separate local test database.");
}
const db = createDatabase(connection);
const workerConnection = new URL(connection);
workerConnection.searchParams.set("options", "-c role=salesmora_worker");
const workerDb = createDatabase(workerConnection.toString());
const origin = process.env.SALESMORA_E2E_ORIGIN ?? "http://127.0.0.1:3002";
const headers = { Origin: origin };

test.beforeEach(async () => { await db("rateLimits").where("key", "like", "%/sign-up/email%").delete(); });
test.afterAll(async () => { await Promise.all([db.destroy(), workerDb.destroy()]); });

test("signed-in invoice issuance, local delivery, payment and reporting", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const privileges = await db.raw(`SELECT
    has_table_privilege('salesmora_web', '"invoiceIssuances"', 'UPDATE') AS web_update,
    has_table_privilege('salesmora_worker', '"invoiceIssuances"', 'UPDATE') AS worker_update`);
  expect(privileges.rows[0]).toEqual({ web_update: false, worker_update: false });
  const api = page.context().request;
  const email = `invoice-e2e-${randomUUID()}@example.test`;
  const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
    name: "Invoice tester", email, password: "Fictional-invoice-password-42!", termsAccepted: true,
  } });
  expect(signup.status(), await signup.text()).toBe(200);
  const user = await db("users").where({ email }).first("id");
  expect(user).toBeTruthy();
  const setup = await api.post("/api/workspaces", { headers, data: {
    business: { businessName: "Invoice test business", businessType: "plumbing" },
    services: { services: ["repairs"], postalCode: "", serviceRange: "" },
    team: { invitations: [] },
  } });
  expect(setup.status(), await setup.text()).toBe(201);
  const { workspaceId } = await setup.json();
  const customer = await api.post("/api/customers", { headers, data: {
    workspaceId, submissionId: randomUUID(), values: {
      name: "Invoice test customer", type: "person", companyName: "",
      email: "customer@example.test", phone: "", location: "", internalNotes: "", ownerId: "",
    },
  } });
  expect(customer.status(), await customer.text()).toBe(201);
  const { customerId } = await customer.json();
  const settings = await (await api.get(`/api/settings/estimates?workspace=${workspaceId}`)).json();
  const profile = await api.put("/api/settings/estimates", { headers, data: {
    workspaceId, expectedVersion: settings.record.version,
    profile: { ...settings.record.profile, name: "Invoice test business", address: "1 Test Street",
      phone: "555-0100", email: "office@example.test", requireServiceAddress: false },
  } });
  expect(profile.status(), await profile.text()).toBe(200);
  await db.withSchema("admin").table("featureFlags").where({ id: "invoice.sharing.enabled" }).update({ enabled: true });

  const draft = await api.post("/api/invoices", { headers, data: {
    actorId: user.id, workspaceId, customerId, parentType: "customer", parentId: customerId,
    submissionId: randomUUID(), values: {
      details: { name: "Invoice journey fixture", recipientName: "Invoice test customer",
        recipientEmail: "customer@example.test", serviceAddress: "", ownerId: "" },
      items: [{ description: "Fixture repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
      totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "2026-01-01", dueDate: "9999-12-31" },
      scope: "", internalNotes: "Private fixture notes", paymentLink: "https://example.test/pay",
    },
  } });
  expect(draft.status(), await draft.text()).toBe(201);
  const { id } = await draft.json();
  await page.goto("/invoices");
  await expect(page.getByRole("heading", { name: "Invoices", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("tab", { name: "Unpaid" })).toBeVisible();
  await expect(page.getByText("Invoice journey fixture").first()).toBeVisible();
  await page.goto(`/invoices/${id}`);
  await page.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoice preview", exact: true })).toBeVisible();
  await expect(page.getByText("Draft - for review only", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Back to edit", exact: true }).click();
  const invoiceName = page.getByRole("textbox", { name: /^Invoice name/ });
  await invoiceName.fill("Unsaved invoice preview check");
  await page.getByRole("button", { name: /^Actions for/ }).click();
  await expect(page.getByRole("menuitem", { name: "Preview", exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await invoiceName.fill("Invoice journey fixture");
  await page.goto(`/invoices/${id}/review`);
  await expect(page.getByRole("heading", { name: "Review invoice" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Record payment", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send invoice", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Send invoice", exact: true }).click();
  await expect.poll(async () => (await (await api.get(`/api/invoices/${id}/delivery`)).json()).delivery.state).toBe("queued");
  await expect(page.getByRole("button", { name: "Void invoice", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /^Actions for/ }).click();
  await expect(page.getByRole("menuitem", { name: "Void invoice", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoice preview", exact: true })).toBeVisible();
  await expect(page.getByRole("article")).not.toContainText("Private fixture notes");
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.invoicePrinted = "true"; }; });
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-invoice-printed", "true");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to invoice", exact: true })).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("link", { name: "Back to invoice", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoice issued", exact: true })).toBeVisible();

  const previousOrigin = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = origin;
  const stop = await startInvoiceEmails(workerDb);
  try {
    await expect.poll(async () => (await (await api.get(`/api/invoices/${id}/delivery`)).json()).delivery.state,
      { timeout: 30_000 }).toBe("sent");
  } finally {
    await stop();
    if (previousOrigin === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousOrigin;
  }
  const delivery = await db("invoiceDeliveries").where({ workspaceId, invoiceId: id }).first("id");
  const mailbox = await fetch(`http://127.0.0.1:18025/api/v1/search?query=${encodeURIComponent(`message-id:invoice-delivery-${delivery.id}@salesmora.test`)}`);
  expect(mailbox.ok).toBe(true);
  const found = await mailbox.json();
  expect(found.messages_count).toBe(1);
  const messageId = found.messages[0].ID as string;
  let publicToken = "";
  try {
    const message = await (await fetch(`http://127.0.0.1:18025/api/v1/message/${encodeURIComponent(messageId)}`)).json();
    expect(message.To[0].Address).toBe("customer@example.test");
    expect(message.Text).not.toContain("Private fixture notes");
    const link = (message.Text as string).match(new RegExp(`${origin}/i/[A-Za-z0-9_-]+`))?.[0];
    expect(link).toBeTruthy();
    publicToken = new URL(link!).pathname.split("/").pop()!;
    const signedOut = await browser.newContext();
    try {
      const publicPage = await signedOut.newPage();
      await publicPage.goto(link!);
      await expect(publicPage.getByRole("rowheader", { name: "Fixture repair" })).toBeVisible();
      await expect(publicPage.getByRole("link", { name: /Open payment link/ })).toHaveAttribute("href", "https://example.test/pay");
      await expect(publicPage.getByRole("button", { name: /accept|decline/i })).toHaveCount(0);
      await expect(publicPage.getByRole("main")).not.toContainText(/accept|decline|customer response|awaiting response/i);
      for (const width of [1440, 768, 320]) {
        await publicPage.setViewportSize({ width, height: 900 });
        const status = await publicPage.getByRole("complementary", { name: "Invoice status" }).boundingBox();
        const paper = await publicPage.getByRole("article").boundingBox();
        expect(status && paper && status.y + status.height <= paper.y).toBe(true);
      }
      const response = await signedOut.request.get(`${origin}/api/invoices?view=all`);
      expect(response.status()).toBe(401);
    } finally { await signedOut.close(); }
  } finally {
    const deleted = await fetch("http://127.0.0.1:18025/api/v1/messages", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ IDs: [messageId] }),
    });
    expect(deleted.ok).toBe(true);
  }

  const payment = page.getByRole("region", { name: "Payment", exact: true });
  await expect(payment.getByText("Unpaid", { exact: true })).toBeVisible();
  await payment.getByRole("link", { name: "Record payment", exact: true }).click();
  await page.getByRole("button", { name: "Record full payment", exact: true }).click();
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Back to invoice", exact: true }).click();
  await expect(payment.getByText("Paid", { exact: true })).toBeVisible();
  await expect(payment.getByRole("link", { name: "View payment details", exact: true })).toBeVisible();
  await page.goto("/reports/invoices");
  await expect(page.getByRole("heading", { name: "Invoice reporting" })).toBeVisible();
  await page.getByRole("tab", { name: "Manually paid" }).click();
  await expect(page.getByRole("button", { name: /View record:.*Invoice journey fixture/ })).toBeVisible();
  await expect(page.getByText(/Invoice amounts require the View financial reports permission/)).toBeVisible();
  await expect(page.getByRole("group", { name: "Recorded payments", exact: true })).toHaveCount(0);
  const policyResponse = await api.get(`/api/permissions?workspace=${workspaceId}`);
  expect(policyResponse.status()).toBe(200);
  const { policy } = await policyResponse.json() as { policy: WorkspacePolicy };
  const grant = await api.post("/api/permissions", { headers, data: {
    expectedRevision: policy.revision, policy: { ...policy, revision: policy.revision + 1,
      grants: [...policy.grants, { role: "owner", permission: "reports.financial.read", scope: "enabled" }] },
  } });
  expect(grant.status(), await grant.text()).toBe(200);
  await page.reload();
  await page.getByRole("tab", { name: "Manually paid" }).click();
  await expect(page.getByRole("group", { name: "Recorded payments", exact: true })).toContainText("$100.00");

  const paid = await (await api.get(`/api/invoices/${id}/payment`)).json();
  expect(paid.status).toBe("paid");
  const reversed = await api.post(`/api/invoices/${id}/payment`, { headers, data: {
    actorId: user.id, workspaceId, invoiceId: id, expectedSnapshotHash: paid.snapshotHash,
    action: "reverse", expectedPaymentId: paid.currentPaymentId, reason: "Test correction",
  } });
  expect(reversed.status(), await reversed.text()).toBe(200);
  const voided = await api.post(`/api/invoices/${id}/void`, { headers, data: {
    actorId: user.id, workspaceId, invoiceId: id, expectedSnapshotHash: paid.snapshotHash,
    reason: "Test void",
  } });
  expect(voided.status(), await voided.text()).toBe(200);
  expect((await (await api.get(`/api/invoices/${id}/payment`)).json()).status).toBe("void");
  const revoked = await api.get(`/api/public/invoices/${publicToken}`);
  expect(revoked.status()).toBe(404);
  expect(revoked.headers()["cache-control"]).toContain("no-store");
});
