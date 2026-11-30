import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createDatabase, operateInvoiceChatIssue, operateInvoiceChatPayment, operateInvoiceChatSend, proposeInvoiceChatPayment, proposeInvoiceChatSend } from "@salesmora/data";
import { chatStreamEventSchema, invoiceConversionChatBindingSchema, invoiceDraftChatBindingSchema, invoiceIssueChatBindingSchema, invoicePaymentChatBindingSchema, invoiceSendChatBindingSchema, invoiceVoidChatBindingSchema, permissionIds, type PermissionId } from "@salesmora/contracts";
import { estimateSharingAmounts } from "@salesmora/domain";
import { estimateSnapshotHash } from "../../../packages/data/src/estimates/sharing-paper";

const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL || !new URL(connection).pathname.endsWith("_test") ||
    !["127.0.0.1", "localhost"].includes(new URL(connection).hostname)) {
  throw new Error("Use a separate local test database.");
}
const db = createDatabase(connection);
const origin = process.env.SALESMORA_E2E_ORIGIN ?? "http://127.0.0.1:3002";
const headers = { Origin: origin };
test.beforeEach(async () => { await db("rateLimits").where("key", "like", "%/sign-up/email%").delete(); });
test.afterAll(async () => { await db.destroy(); });

test("invoice draft proposal requires explicit confirmation for creation and editing", async ({ page }) => {
  test.setTimeout(120_000);
  const api = page.context().request;
  const email = `invoice-draft-${randomUUID()}@example.test`;
  const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
    name: "Fictional owner", email, password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(signup.status(), await signup.text()).toBe(200);
  const user = await db("users").where({ email }).first("id");
  const setup = await api.post("/api/workspaces", { headers, data: {
    business: { businessName: "Fictional business", businessType: "plumbing" },
    services: { services: ["repairs"], postalCode: "", serviceRange: "" }, team: { invitations: [] },
  } });
  expect(setup.status(), await setup.text()).toBe(201);
  const { workspaceId } = await setup.json();
  const customerId = randomUUID();
  await db("customers").insert({ id: customerId, workspaceId, name: "Fictional customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  const changes = { name: null, scope: null, message: null, paymentTerms: null, termsNote: null, discount: null,
    taxRate: null, items: null, issueDate: null, dueDate: null, recipientName: null, recipientEmail: null,
    serviceAddress: null, internalNotes: null, paymentLink: null };
  async function proposal(request: object) {
    const clientTurnId = randomUUID();
    const response = await api.post("/api/chat/turns", { headers, data: {
      workspaceId, surfaceKey: "invoices.list", clientTurnId,
      message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: { request } })}`,
    } });
    expect(response.status(), await response.text()).toBe(200);
    const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
      .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
    const event = frames.find(item => item.type === "invoices.draft");
    if (!event || event.type !== "invoices.draft") throw new Error("Missing Draft review.");
    const { id, actionType, inputHash, authorizationVersion } = event.result;
    const binding = invoiceDraftChatBindingSchema.parse({ id, actionType, inputHash, authorizationVersion });
    const turn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("threadId");
    return { binding, threadId: turn.threadId };
  }
  const create = await proposal({ operation: "create", parentType: "customer", parentRef: customerId, invoiceRef: null,
    changes: { ...changes, name: "Fictional roof invoice" } });
  expect(await db("invoices").where({ workspaceId })).toHaveLength(0);
  await page.goto("/invoices");
  await page.evaluate(({ workspaceId: workspace, thread }) =>
    sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: create.threadId });
  await page.reload();
  await page.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const card = page.getByRole("region", { name: "Invoice Draft review" });
  await expect(card.getByText("Fictional roof invoice")).toBeVisible();
  await card.getByRole("button", { name: "Create invoice Draft" }).click();
  await expect(card.getByRole("link", { name: "Open Draft" })).toBeVisible();
  const invoice = await db("invoices").where({ workspaceId }).first("id", "version", "scope");
  expect(invoice.version).toBe(1);
  const edit = await proposal({ operation: "update", parentType: null, parentRef: null, invoiceRef: invoice.id,
    changes: { ...changes, scope: "Repair fictional roof" } });
  expect((await db("invoices").where({ id: invoice.id }).first("scope")).scope).toBe("");
  const editPage = await page.context().newPage();
  await editPage.goto("/invoices");
  await editPage.evaluate(({ workspaceId: workspace, thread }) =>
    sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: edit.threadId });
  await editPage.reload();
  await editPage.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const editCard = editPage.getByRole("region", { name: "Invoice Draft review" });
  await expect(editCard.getByText("Repair fictional roof")).toBeVisible();
  await editCard.getByRole("button", { name: "Confirm invoice changes" }).click();
  await expect(editCard.getByRole("link", { name: "Open Draft" })).toBeVisible();
  expect(await db("invoices").where({ id: invoice.id }).first("version", "scope"))
    .toMatchObject({ version: 2, scope: "Repair fictional roof" });
  expect(await db("invoiceIssuances").where({ workspaceId })).toHaveLength(0);
  expect(await db("invoiceDeliveries").where({ workspaceId })).toHaveLength(0);
  await editPage.close();
});

test("invoice conversion proposal requires explicit confirmation", async ({ page }) => {
  test.setTimeout(120_000);
  const api = page.context().request;
  const email = `invoice-conversion-${randomUUID()}@example.test`;
  const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
    name: "Fictional owner", email, password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(signup.status(), await signup.text()).toBe(200);
  const user = await db("users").where({ email }).first("id");
  const setup = await api.post("/api/workspaces", { headers, data: {
    business: { businessName: "Fictional business", businessType: "plumbing" },
    services: { services: ["repairs"], postalCode: "", serviceRange: "" }, team: { invitations: [] },
  } });
  expect(setup.status(), await setup.text()).toBe(201);
  const { workspaceId } = await setup.json();
  const customerId = randomUUID(), estimateId = randomUUID(), snapshotId = randomUUID();
  await db("customers").insert({ id: customerId, workspaceId, name: "Fictional customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  const [estimate] = await db("estimates").insert({ id: estimateId, workspaceId, name: "Accepted work",
    status: "accepted", version: 2, acceptedTotalCents: 10000, parentType: "customer", customerId })
    .returning<{ estimateNumber: number; revision: number }[]>(["estimateNumber", "revision"]);
  const content = {
    number: `EST-${String(estimate.estimateNumber).padStart(4, "0")}`, revision: estimate.revision, name: "Accepted work",
    business: { name: "Business", address: "Street", phone: "123", email: "business@example.test",
      licenseLine: "", logoPath: null, requireServiceAddress: true },
    recipientName: "Fictional customer", recipientEmail: "customer@example.test", serviceAddress: "Address",
    estimateDate: "2026-01-01", validUntil: "2026-12-30", preparedBy: "Someone",
    relatedRecord: "Original source", scope: "Frozen scope", message: "Frozen message", paymentTerms: "Net 30",
    termsNote: "Frozen terms", items: [{ description: "Repair", quantity: "2", unitPrice: "50",
      taxable: false, included: false, unit: "hours" }], discount: { type: "none" as const }, taxRate: "0",
    deposit: { type: "none" as const }, paymentLink: "",
  };
  const amounts = estimateSharingAmounts(content);
  expect(amounts).not.toBeNull();
  if (!amounts) throw new Error("Missing estimate amounts.");
  const snapshot = { formatVersion: 1 as const, content, amounts };
  await db("estimate_snapshots").insert({ id: snapshotId, workspaceId, estimateId,
    content: JSON.stringify(snapshot), contentHash: estimateSnapshotHash(snapshot) });
  await db("estimate_decisions").insert({ id: randomUUID(), workspaceId, estimateId, snapshotId,
    estimateVersion: 2, outcome: "accepted", decisionDate: "2026-01-02", channel: "email",
    note: "", snapshotTotalCents: 10000, actorId: user.id });
  async function proposal() {
    const clientTurnId = randomUUID();
    const response = await api.post("/api/chat/turns", { headers, data: {
      workspaceId, surfaceKey: "invoices.list", clientTurnId,
      message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: {
        request: { operation: "convert", estimateRef: estimateId },
      } })}`,
    } });
    expect(response.status(), await response.text()).toBe(200);
    const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
      .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
    const event = frames.find(item => item.type === "invoices.convert");
    if (!event || event.type !== "invoices.convert") throw new Error("Missing conversion review.");
    const { id, actionType, estimateId: source, inputHash, authorizationVersion, snapshotHash } = event.result;
    const binding = invoiceConversionChatBindingSchema.parse({ id, actionType, estimateId: source, inputHash, authorizationVersion, snapshotHash });
    const turn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("threadId");
    return { binding, threadId: turn.threadId };
  }
  const cancelled = await proposal();
  expect((await api.post("/api/chat/invoices/conversions", { headers, data: {
    workspaceId, request: cancelled.binding, decision: "cancel",
  } })).status()).toBe(200);
  const review = await proposal();
  expect((await api.post("/api/chat/invoices/conversions", { headers, data: {
    workspaceId, request: { ...review.binding, snapshotHash: "0".repeat(64) }, decision: "confirm",
  } })).status()).toBe(409);
  expect(await db("invoices").where({ workspaceId })).toHaveLength(0);
  await page.goto("/invoices");
  await page.evaluate(({ workspaceId: workspace, thread }) =>
    sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: review.threadId });
  await page.reload();
  await page.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const card = page.getByRole("region", { name: "Invoice conversion review" });
  await expect(card.getByText(/Accepted work/)).toBeVisible();
  await card.getByRole("button", { name: "Convert to invoice Draft" }).click();
  await expect(card.getByRole("link", { name: "Open Draft" })).toBeVisible();
  expect(await db("invoices").where({ workspaceId })).toHaveLength(1);
  expect(await db("invoiceIssuances").where({ workspaceId })).toHaveLength(0);
  expect(await db("invoiceDeliveries").where({ workspaceId })).toHaveLength(0);
});

test("selected invoice chat saves evidence and withholds history after access is revoked", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const api = page.context().request;
  const email = `invoice-chat-${randomUUID()}@example.test`;
  const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
    name: "Fictional invoice chat owner", email, password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(signup.status(), await signup.text()).toBe(200);
  const user = await db("users").where({ email }).first("id");
  const workspace = await api.post("/api/workspaces", { headers, data: {
    business: { businessName: "Fictional invoice chat", businessType: "plumbing" },
    services: { services: ["repairs"], postalCode: "", serviceRange: "" }, team: { invitations: [] },
  } });
  expect(workspace.status(), await workspace.text()).toBe(201);
  const { workspaceId } = await workspace.json();
  const customer = await api.post("/api/customers", { headers, data: {
    workspaceId, submissionId: randomUUID(), values: {
      name: "Fictional customer", type: "person", companyName: "",
      email: "", phone: "", location: "", internalNotes: "", ownerId: "",
    },
  } });
  expect(customer.status(), await customer.text()).toBe(201);
  const { customerId } = await customer.json();
  const draft = await api.post("/api/invoices", { headers, data: {
    actorId: user.id, workspaceId, customerId, parentType: "customer", parentId: customerId,
    submissionId: randomUUID(), values: {
      details: { name: "Fictional chat invoice", recipientName: "Fictional customer",
        recipientEmail: "", serviceAddress: "", ownerId: "" },
      items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
      totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "9999-12-31" },
      scope: "", internalNotes: "Private invoice note", paymentLink: "https://example.test/pay",
    },
  } });
  expect(draft.status(), await draft.text()).toBe(201);
  const { id } = await draft.json();
  const officeContext = await browser.newContext();
  const officeApi = officeContext.request;
  const officeEmail = `invoice-office-${randomUUID()}@example.test`;
  const officeSignup = await officeApi.post(`${origin}/api/auth/sign-up/email`, { headers, data: {
    name: "Fictional office member", email: officeEmail, password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(officeSignup.status(), await officeSignup.text()).toBe(200);
  const office = await db("users").where({ email: officeEmail }).first("id");
  await db("workspaceMemberships").insert({ workspaceId, userId: office.id, role: "office" });
  await db("workspaceRolePolicies").insert({ workspaceId, role: "office", permission: "invoices.read", scope: "workspace" });
  const officePage = await officeContext.newPage();
  await officePage.goto(`${origin}/invoices/${id}`);
  await officePage.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const captured = officePage.waitForRequest(request => request.url().endsWith("/api/chat/turns") && request.method() === "POST");
  const streamed = officePage.waitForResponse(response => response.url().endsWith("/api/chat/turns") &&
    response.request().method() === "POST");
  await officePage.getByRole("textbox", { name: "Ask the SalesMora assistant", exact: true }).fill(
    `fixture:tool:${JSON.stringify({ name: "invoices_query", args: { request: { operation: "get", invoiceRef: null } } })}`,
  );
  await officePage.getByRole("button", { name: "Ask assistant", exact: true }).click();
  const input = (await captured).postDataJSON();
  expect(input.surfaceKey).toBe("invoice.detail");
  expect(input.recordRefs).toContainEqual({ type: "invoice", id });
  const response = await streamed;
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/event-stream");
  await expect(officePage.getByRole("log")).toContainText("Fictional tool result checked: invoice-read.");
  await expect(officePage.getByRole("textbox", { name: "Ask the SalesMora assistant", exact: true })).toBeEnabled();
  const saved = await db("chatTurns").where({ clientTurnId: input.clientTurnId, workspaceId, userId: office.id }).first();
  expect(saved.state).toBe("completed");
  expect(saved.invoiceReadEvidence).toEqual({ ids: [id] });
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  expect(await db("invoiceDeliveries").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  const historyUrl = `/api/chat/threads?workspace=${workspaceId}&thread=${saved.threadId}`;
  const history = await officeApi.get(`${origin}${historyUrl}`);
  expect(history.status()).toBe(200);
  const visible = await history.json();
  expect(visible.messages.find((item: { role: string }) => item.role === "assistant").text)
    .toContain("invoice-read");
  const followup = { workspaceId, threadId: saved.threadId, surfaceKey: "home", clientTurnId: randomUUID(),
    message: `fixture:tool:${JSON.stringify({ name: "invoices_query", args: { request: { operation: "get", invoiceRef: null } } })}` };
  const followupResponse = await officeApi.post(`${origin}/api/chat/turns`, { headers, data: followup });
  expect(followupResponse.status(), await followupResponse.text()).toBe(200);
  const followupEvents = (await followupResponse.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
    .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
  expect(followupEvents.at(-1)?.type).toBe("turn.completed");
  const followupTurn = await db("chatTurns").where({ clientTurnId: followup.clientTurnId }).first();
  expect(followupTurn.historyEvidence).toContain(saved.id);
  expect(followupTurn.invoiceReadEvidence).toBeNull();
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "invoices.read" }).delete();
  await db("workspacePolicies").where({ workspaceId }).increment("revision", 1);
  const restricted = await (await officeApi.get(`${origin}${historyUrl}`)).json();
  expect(restricted.messages.find((item: { role: string }) => item.role === "assistant").text)
    .not.toContain("invoice-read");
  expect((await officeApi.post(`${origin}/api/chat/turns`, { headers, data: input })).status()).toBe(403);
  expect((await officeApi.post(`${origin}/api/chat/turns`, { headers, data: followup })).status()).toBe(403);
  await officeContext.close();
});

test("invoice void proposal requires the reviewed reason and explicit browser confirmation", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const api = page.context().request;
  const email = `invoice-void-chat-${randomUUID()}@example.test`;
  const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
    name: "Fictional owner", email, password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(signup.status(), await signup.text()).toBe(200);
  const user = await db("users").where({ email }).first("id");
  const setup = await api.post("/api/workspaces", { headers, data: {
    business: { businessName: "Fictional business", businessType: "plumbing" },
    services: { services: ["repairs"], postalCode: "", serviceRange: "" }, team: { invitations: [] },
  } });
  expect(setup.status(), await setup.text()).toBe(201);
  const { workspaceId } = await setup.json();
  const customer = await api.post("/api/customers", { headers, data: {
    workspaceId, submissionId: randomUUID(), values: {
      name: "Fictional customer", type: "person", companyName: "",
      email: "", phone: "", location: "", internalNotes: "", ownerId: "",
    },
  } });
  expect(customer.status(), await customer.text()).toBe(201);
  const { customerId } = await customer.json();
  const settings = await (await api.get(`/api/settings/estimates?workspace=${workspaceId}`)).json();
  const profile = await api.put("/api/settings/estimates", { headers, data: {
    workspaceId, expectedVersion: settings.record.version,
    profile: { ...settings.record.profile, name: "Fictional business", address: "1 Test Street",
      phone: "555-0100", email: "office@example.test", requireServiceAddress: false },
  } });
  expect(profile.status(), await profile.text()).toBe(200);
  const draft = await api.post("/api/invoices", { headers, data: {
    actorId: user.id, workspaceId, customerId, parentType: "customer", parentId: customerId,
    submissionId: randomUUID(), values: {
      details: { name: "Fictional void invoice", recipientName: "Fictional customer",
        recipientEmail: "", serviceAddress: "", ownerId: "" },
      items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
      totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "9999-12-31" },
      scope: "", internalNotes: "", paymentLink: "",
    },
  } });
  expect(draft.status(), await draft.text()).toBe(201);
  const { id } = await draft.json();
  const issuanceTurns: string[] = [];
  async function issueProposal() {
    const clientTurnId = randomUUID();
    issuanceTurns.push(clientTurnId);
    const response = await api.post("/api/chat/turns", { headers, data: {
      workspaceId, surfaceKey: "invoice.detail", clientTurnId, recordRefs: [{ type: "invoice", id }],
      message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: {
        request: { operation: "issue", invoiceRef: null },
      } })}`,
    } });
    expect(response.status(), await response.text()).toBe(200);
    const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
      .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
    expect(frames.at(-1)?.type).toBe("turn.completed");
    const event = frames.find(item => item.type === "invoices.issue");
    if (!event || event.type !== "invoices.issue") throw new Error("Missing issuance review.");
    const { id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, reviewHash } = event.result;
    const binding = invoiceIssueChatBindingSchema.parse({ id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, reviewHash });
    const turn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("threadId");
    return { binding, threadId: turn.threadId };
  }
  const cancelledIssue = await issueProposal();
  const cancelledIssueDecision = { workspaceId, request: cancelledIssue.binding, decision: "cancel" };
  expect((await api.post("/api/chat/invoices/issues", { headers, data: cancelledIssueDecision })).status()).toBe(200);
  expect((await api.post("/api/chat/invoices/issues", { headers, data: {
    ...cancelledIssueDecision, decision: "confirm",
  } })).status()).toBe(409);
  const staleIssue = await issueProposal();
  const issuance = await issueProposal();
  await expect(operateInvoiceChatIssue(db, { workspaceId, userId: user.id },
    permissionIds.filter(permission => permission !== "invoices.issue"), {
      workspaceId, request: issuance.binding, decision: "confirm",
    })).rejects.toThrow();
  expect((await api.post("/api/chat/invoices/issues", { headers, data: {
    workspaceId, request: { ...issuance.binding, reviewHash: "0".repeat(64) }, decision: "confirm",
  } })).status()).toBe(409);
  expect(await db("invoiceIssuances").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  expect(await db("invoiceDeliveries").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  const issuePage = await page.context().newPage();
  await issuePage.goto(`/invoices/${id}/review`);
  await issuePage.evaluate(({ workspaceId: workspace, thread }) =>
    sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: issuance.threadId });
  await issuePage.reload();
  await issuePage.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const issueCard = issuePage.getByRole("region", { name: "Invoice issuance review" });
  await issueCard.getByRole("button", { name: "Publish without emailing" }).click();
  await expect(issueCard.getByText(/issued\. No email was sent/)).toBeVisible();
  const issueDecision = { workspaceId, request: issuance.binding, decision: "confirm" };
  const repeatedIssue = await Promise.all([0, 1].map(() => api.post("/api/chat/invoices/issues", {
    headers, data: issueDecision,
  })));
  expect(repeatedIssue.map(response => response.status())).toEqual([200, 200]);
  expect((await api.post("/api/chat/invoices/issues", { headers, data: {
    workspaceId, request: staleIssue.binding, decision: "confirm",
  } })).status()).toBe(409);
  expect(await db("invoiceIssuances").where({ workspaceId, invoiceId: id })).toHaveLength(1);
  expect(await db("invoiceDeliveries").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  await issuePage.close();
  // Keep the later payment and void journeys outside the per-minute chat admission window.
  await db("chatTurns").where({ workspaceId, userId: user.id }).whereIn("clientTurnId", issuanceTurns)
    .update({ createdAt: new Date(Date.now() - 120_000) });
  async function paymentProposal(request: object) {
    const clientTurnId = randomUUID();
    const response = await api.post("/api/chat/turns", { headers, data: {
      workspaceId, surfaceKey: "invoice.detail", clientTurnId, recordRefs: [{ type: "invoice", id }],
      message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: { request } })}`,
    } });
    expect(response.status(), await response.text()).toBe(200);
    const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
      .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
    expect(frames.at(-1)?.type).toBe("turn.completed");
    const event = frames.find(item => item.type === "invoices.payment");
    if (!event || event.type !== "invoices.payment") throw new Error("Missing payment review.");
    const { id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash } = event.result;
    const binding = invoicePaymentChatBindingSchema.parse({ id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash });
    const turn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("threadId");
    return { binding, threadId: turn.threadId };
  }
  async function openPaymentReview(threadId: string) {
    const reviewPage = await page.context().newPage();
    await reviewPage.goto(`/invoices/${id}/review`);
    await reviewPage.evaluate(({ workspaceId: workspace, thread }) =>
      sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: threadId });
    await reviewPage.reload();
    await reviewPage.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
    return { reviewPage, card: reviewPage.getByRole("region", { name: "Invoice payment review" }) };
  }
  const recordInput = { operation: "record", invoiceRef: null, paymentDate: "2026-11-27", amount: "100.00" };
  const partialTurnId = randomUUID();
  const partial = await api.post("/api/chat/turns", { headers, data: {
    workspaceId, surfaceKey: "invoice.detail", clientTurnId: partialTurnId, recordRefs: [{ type: "invoice", id }],
    message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: {
      request: { ...recordInput, amount: "50.00" },
    } })}`,
  } });
  expect(partial.status()).toBe(200);
  const partialEvents = (await partial.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
    .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
  expect(partialEvents.at(-1)?.type).toBe("turn.completed");
  expect(partialEvents.some(event => event.type === "invoices.payment")).toBe(false);
  const provenanceTurn = await db("chatTurns").where({ workspaceId, clientTurnId: partialTurnId }).first("id");
  await db("chatTurns").where({ id: provenanceTurn.id }).update({
    state: "running", leaseUntil: new Date(Date.now() + 180_000),
  });

  const foreignIdentity = { workspaceId, userId: user.id };
  async function checkSendProposal() {
    const sendContext = await browser.newContext({ baseURL: origin });
    const page = await sendContext.newPage();
    const api = page.context().request;
    const email = `invoice-send-chat-${randomUUID()}@example.test`;
    const signup = await api.post("/api/auth/sign-up/email", { headers, data: {
      name: "Fictional owner", email, password: "Fictional-invoice-chat-42!", termsAccepted: true,
    } });
    expect(signup.status(), await signup.text()).toBe(200);
    const user = await db("users").where({ email }).first("id");
    const setup = await api.post("/api/workspaces", { headers, data: {
      business: { businessName: "Fictional business", businessType: "plumbing" },
      services: { services: ["repairs"], postalCode: "", serviceRange: "" }, team: { invitations: [] },
    } });
    expect(setup.status(), await setup.text()).toBe(201);
    const { workspaceId } = await setup.json();
    const customer = await api.post("/api/customers", { headers, data: {
      workspaceId, submissionId: randomUUID(), values: {
        name: "Fictional customer", type: "person", companyName: "",
        email: "customer@example.test", phone: "", location: "", internalNotes: "", ownerId: "",
      },
    } });
    expect(customer.status(), await customer.text()).toBe(201);
    const { customerId } = await customer.json();
    const settings = await (await api.get(`/api/settings/estimates?workspace=${workspaceId}`)).json();
    const profile = await api.put("/api/settings/estimates", { headers, data: {
      workspaceId, expectedVersion: settings.record.version,
      profile: { ...settings.record.profile, name: "Fictional business", address: "1 Test Street",
        phone: "555-0100", email: "office@example.test", requireServiceAddress: false },
    } });
    expect(profile.status(), await profile.text()).toBe(200);
    await db.withSchema("admin").table("featureFlags").where({ id: "invoice.sharing.enabled" }).update({ enabled: true });
    const draft = await api.post("/api/invoices", { headers, data: {
      actorId: user.id, workspaceId, customerId, parentType: "customer", parentId: customerId,
      submissionId: randomUUID(), values: {
        details: { name: "Fictional send invoice", recipientName: "Fictional customer",
          recipientEmail: "customer@example.test", serviceAddress: "", ownerId: "" },
        items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
        totals: { discount: { type: "none" }, taxRate: "0" },
        terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "9999-12-31" },
        scope: "", internalNotes: "", paymentLink: "",
      },
    } });
    expect(draft.status(), await draft.text()).toBe(201);
    const { id } = await draft.json();
    const review = await (await api.get(`/api/invoices/${id}/review`)).json();
    const issued = await api.post(`/api/invoices/${id}/issue`, { headers, data: {
      actorId: user.id, workspaceId, invoiceId: id, expectedVersion: review.version,
      reviewHash: review.reviewHash, submissionId: randomUUID(),
    } });
    expect(issued.status(), await issued.text()).toBe(200);
    async function proposal() {
      const clientTurnId = randomUUID();
      const response = await api.post("/api/chat/turns", { headers, data: {
        workspaceId, surfaceKey: "invoice.detail", clientTurnId, recordRefs: [{ type: "invoice", id }],
        message: `fixture:tool:${JSON.stringify({ name: "invoices_propose_action", args: {
          request: { operation: "send", invoiceRef: null, recipientEmail: null },
        } })}`,
      } });
      expect(response.status(), await response.text()).toBe(200);
      const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
        .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
      expect(frames.at(-1)?.type).toBe("turn.completed");
      const event = frames.find(item => item.type === "invoices.send");
      if (!event || event.type !== "invoices.send") throw new Error("Missing delivery review.");
      const { id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash } = event.result;
      const binding = invoiceSendChatBindingSchema.parse({ id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash });
      const turn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("id", "threadId");
      return { binding, turn };
    }
    const cancelled = await proposal();
    expect((await api.post("/api/chat/invoices/sends", { headers, data: {
      workspaceId, request: cancelled.binding, decision: "cancel",
    } })).status()).toBe(200);
    expect((await api.post("/api/chat/invoices/sends", { headers, data: {
      workspaceId, request: cancelled.binding, decision: "confirm",
    } })).status()).toBe(409);
    const stale = await proposal();
    const send = await proposal();
    const decision = { workspaceId, request: send.binding, decision: "confirm" };
    await expect(operateInvoiceChatSend(db, { workspaceId, userId: user.id },
      permissionIds.filter(permission => permission !== "invoices.send"), decision)).rejects.toThrow();
    await expect(operateInvoiceChatSend(db, foreignIdentity, permissionIds, decision)).rejects.toThrow();
    await expect(operateInvoiceChatSend(db, { workspaceId, userId: foreignIdentity.userId },
      permissionIds, decision)).rejects.toThrow();
    expect((await api.post("/api/chat/invoices/sends", { headers, data: {
      ...decision, request: { ...send.binding, snapshotHash: "0".repeat(64) },
    } })).status()).toBe(409);
    await db("chatTurns").where({ id: cancelled.turn.id }).update({ state: "running", leaseUntil: new Date(Date.now() + 60_000) });
    await db("chatMessages").where({ turnId: cancelled.turn.id, role: "user" }).update({ text: "Send the invoice" });
    await expect(proposeInvoiceChatSend(db, { workspaceId, userId: user.id }, permissionIds, cancelled.turn.id, {
      request: { operation: "send", invoiceRef: null, recipientEmail: "invented@example.test" },
    }, new AbortController().signal)).rejects.toThrow("Quote the recipient email");
    await db("chatTurns").where({ id: cancelled.turn.id }).update({ state: "completed" });
    expect(await db("invoiceDeliveries").where({ workspaceId, invoiceId: id })).toHaveLength(0);
    expect(await db("invoicePublicLinks").where({ workspaceId, invoiceId: id })).toHaveLength(0);
    await page.goto(`/invoices/${id}/review`);
    await page.evaluate(({ workspaceId: workspace, thread }) =>
      sessionStorage.setItem(`salesmora-chat:${workspace}`, thread), { workspaceId, thread: send.turn.threadId });
    await page.reload();
    await page.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
    const card = page.getByRole("region", { name: "Invoice delivery review" });
    await expect(card.getByLabel("Delivery email")).toHaveValue("customer@example.test");
    await expect(card.getByLabel("Delivery email")).toHaveAttribute("readonly");
    await card.getByRole("button", { name: "Send invoice" }).click();
    await expect(card.getByText("Email queued. Delivery is not yet confirmed.")).toBeVisible();
    const repeated = await Promise.all([0, 1].map(() => api.post("/api/chat/invoices/sends", { headers, data: decision })));
    expect(repeated.map(response => response.status())).toEqual([200, 200]);
    expect((await api.post("/api/chat/invoices/sends", { headers, data: {
      workspaceId, request: stale.binding, decision: "confirm",
    } })).status()).toBe(409);
    const deliveries = await db("invoiceDeliveries").where({ workspaceId, invoiceId: id });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].recipient).toBe("customer@example.test");
    expect(deliveries[0].status).toBe("queued");
    await sendContext.close();
  }
  await checkSendProposal();
  await db("chatMessages").where({ turnId: provenanceTurn.id, role: "user" })
    .update({ text: "Record $100.00 received on 2026-11-27" });
  const propose = (request: object, enabled: readonly PermissionId[] = permissionIds) => proposeInvoiceChatPayment(
    db, { workspaceId, userId: user.id }, enabled, provenanceTurn.id, { request }, new AbortController().signal,
  );
  await expect(propose({ ...recordInput, paymentDate: "2026-11-26" })).rejects.toThrow("Quote the payment date and amount");
  await expect(propose({ ...recordInput, amount: "99.00" })).rejects.toThrow("Quote the payment date and amount");
  await expect(propose({ operation: "reverse", invoiceRef: null, reason: "Invented" })).rejects.toThrow("Quote a reason");
  await expect(propose(recordInput, permissionIds.filter(permission => permission !== "invoices.paymentRecord"))).rejects.toThrow();
  await db("chatTurns").where({ id: provenanceTurn.id }).update({ state: "completed" });
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  const cancelledPayment = await paymentProposal(recordInput);
  const cancelledDecision = { workspaceId, request: cancelledPayment.binding, decision: "cancel" };
  expect((await api.post("/api/chat/invoices/payments", { headers, data: cancelledDecision })).status()).toBe(200);
  expect((await api.post("/api/chat/invoices/payments", { headers, data: {
    ...cancelledDecision, decision: "confirm",
  } })).status()).toBe(409);
  const stalePayment = await paymentProposal(recordInput);
  const record = await paymentProposal(recordInput);
  await expect(operateInvoiceChatPayment(db, { workspaceId, userId: user.id },
    permissionIds.filter(permission => permission !== "invoices.paymentRecord"), {
      workspaceId, request: record.binding, decision: "confirm",
    })).rejects.toThrow();
  const tampered = await api.post("/api/chat/invoices/payments", { headers, data: {
    workspaceId, request: { ...record.binding, inputHash: "0".repeat(64) }, decision: "confirm",
  } });
  expect(tampered.status()).toBe(409);
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  const { card: recordCard, reviewPage: recordPage } = await openPaymentReview(record.threadId);
  await recordCard.getByRole("button", { name: "Record full payment" }).click();
  await expect(recordCard.getByLabel("Date received")).toHaveValue("2026-11-27");
  await expect(recordCard.getByLabel("Date received")).toHaveAttribute("readonly");
  await recordCard.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect.poll(async () => (await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).length).toBe(1);
  const repeated = { workspaceId, request: record.binding, decision: "confirm" };
  expect((await api.post("/api/chat/invoices/payments", { headers, data: repeated })).status()).toBe(200);
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(1);
  expect((await api.post("/api/chat/invoices/payments", { headers, data: {
    workspaceId, request: stalePayment.binding, decision: "confirm",
  } })).status()).toBe(409);
  await expect(recordCard.getByText(/Full payment recorded on/)).toBeVisible();
  await recordPage.close();
  const reverse = await paymentProposal({ operation: "reverse", invoiceRef: null, reason: "Recorded in error" });
  const { card: reverseCard, reviewPage: reversePage } = await openPaymentReview(reverse.threadId);
  await expect(reverseCard.getByRole("button", { name: "Reverse payment record" })).toBeVisible({ timeout: 15_000 });
  await reverseCard.getByRole("button", { name: "Reverse payment record" }).click();
  await expect(reverseCard.getByLabel("Reason for correction")).toHaveValue("Recorded in error");
  await expect(reverseCard.getByLabel("Reason for correction")).toHaveAttribute("readonly");
  await reverseCard.getByRole("button", { name: "Confirm reversal" }).click();
  await expect.poll(async () => (await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).length).toBe(2);
  expect((await api.post("/api/chat/invoices/payments", { headers, data: {
    workspaceId, request: reverse.binding, decision: "confirm",
  } })).status()).toBe(200);
  const reversal = await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id, action: "reversed" }).first("reason");
  expect(reversal.reason).toBe("Recorded in error");
  await expect(reverseCard.getByText("Reversed · Unpaid")).toBeVisible();
  await reversePage.close();
  const concurrentRecord = await paymentProposal(recordInput);
  const simultaneousRecord = await Promise.all([0, 1].map(() => api.post("/api/chat/invoices/payments", {
    headers, data: { workspaceId, request: concurrentRecord.binding, decision: "confirm" },
  })));
  expect(simultaneousRecord.map(response => response.status())).toEqual([200, 200]);
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(3);
  const concurrentReverse = await paymentProposal({ operation: "reverse", invoiceRef: null, reason: "Recorded in error" });
  const simultaneousReverse = await Promise.all([0, 1].map(() => api.post("/api/chat/invoices/payments", {
    headers, data: { workspaceId, request: concurrentReverse.binding, decision: "confirm" },
  })));
  expect(simultaneousReverse.map(response => response.status())).toEqual([200, 200]);
  expect(await db("invoicePaymentEvents").where({ workspaceId, invoiceId: id })).toHaveLength(4);
  const message = `fixture:tool:${JSON.stringify({ name: "invoices_propose_action",
    args: { request: { operation: "void", invoiceRef: null, reason: "Issued in error" } } })}`;
  const clientTurnId = randomUUID();
  const stream = await api.post("/api/chat/turns", { headers, data: {
    workspaceId, surfaceKey: "invoice.detail", clientTurnId, recordRefs: [{ type: "invoice", id }], message,
  } });
  expect(stream.status(), await stream.text()).toBe(200);
  const events = (await stream.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
    .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
  expect(events.at(-1)?.type).toBe("turn.completed");
  const ticket = events.find(event => event.type === "invoices.void");
  expect(ticket?.type).toBe("invoices.void");
  if (!ticket || ticket.type !== "invoices.void") throw new Error("Missing invoice review.");
  const { id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash } = ticket.result;
  const binding = invoiceVoidChatBindingSchema.parse({
    id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash,
  });
  const decision = { workspaceId, request: binding, decision: "confirm" };
  const changedBinding = await api.post("/api/chat/invoices/voids", { headers, data: {
    ...decision, request: { ...binding, inputHash: "0".repeat(64) },
  } });
  expect(changedBinding.status()).toBe(409);
  const otherContext = await browser.newContext();
  const otherApi = otherContext.request;
  const otherEmail = `other-void-${randomUUID()}@example.test`;
  const otherSignup = await otherApi.post(`${origin}/api/auth/sign-up/email`, { headers, data: {
    name: "Other fictional user", email: otherEmail,
    password: "Fictional-invoice-chat-42!", termsAccepted: true,
  } });
  expect(otherSignup.status()).toBe(200);
  const otherUser = await db("users").where({ email: otherEmail }).first("id");
  await db("workspaceMemberships").insert({ workspaceId, userId: otherUser.id, role: "office" });
  expect((await otherApi.post(`${origin}/api/chat/invoices/voids`, { headers, data: decision })).status()).toBe(404);
  expect((await otherApi.post(`${origin}/api/chat/invoices/payments`, { headers, data: {
    workspaceId, request: record.binding, decision: "confirm",
  } })).status()).toBe(404);
  expect((await otherApi.post(`${origin}/api/chat/invoices/issues`, { headers, data: {
    workspaceId, request: issuance.binding, decision: "confirm",
  } })).status()).toBe(404);
  await otherContext.close();
  async function anotherBinding() {
    const response = await api.post("/api/chat/turns", { headers, data: {
      workspaceId, surfaceKey: "invoice.detail", clientTurnId: randomUUID(), recordRefs: [{ type: "invoice", id }], message,
    } });
    expect(response.status()).toBe(200);
    const frames = (await response.text()).split("\n\n").filter(frame => frame.startsWith("data:"))
      .map(frame => chatStreamEventSchema.parse(JSON.parse(frame.slice(5))));
    expect(frames.at(-1)?.type).toBe("turn.completed");
    const proposal = frames.find(event => event.type === "invoices.void");
    if (!proposal || proposal.type !== "invoices.void") throw new Error("Missing invoice review.");
    const { id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash } = proposal.result;
    return invoiceVoidChatBindingSchema.parse({ id: proposalId, actionType, invoiceId, inputHash, authorizationVersion, snapshotHash });
  }
  const cancelled = { workspaceId, request: await anotherBinding(), decision: "cancel" };
  expect((await api.post("/api/chat/invoices/voids", { headers, data: cancelled })).status()).toBe(200);
  expect((await api.post("/api/chat/invoices/voids", { headers, data: cancelled })).status()).toBe(200);
  expect((await api.post("/api/chat/invoices/voids", { headers, data: { ...cancelled, decision: "confirm" } })).status()).toBe(409);
  const stale = { workspaceId, request: await anotherBinding(), decision: "confirm" };
  expect(await db("invoiceVoids").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  expect(await db("invoiceDeliveries").where({ workspaceId, invoiceId: id })).toHaveLength(0);
  const savedTurn = await db("chatTurns").where({ workspaceId, userId: user.id, clientTurnId }).first("threadId");
  await page.goto(`/invoices/${id}/review`);
  await page.evaluate(({ workspaceId: workspace, threadId }) =>
    sessionStorage.setItem(`salesmora-chat:${workspace}`, threadId), { workspaceId, threadId: savedTurn.threadId });
  await page.reload();
  await page.getByRole("button", { name: "SalesMora assistant How can I help?", exact: true }).click();
  const card = page.getByRole("region", { name: "Invoice void review" });
  await card.getByRole("button", { name: "Void invoice", exact: true }).click();
  const reason = card.getByLabel("Reason for voiding");
  await expect(reason).toHaveValue("Issued in error");
  await expect(reason).toHaveAttribute("readonly");
  await card.getByRole("button", { name: "Confirm void", exact: true }).click();
  await expect.poll(async () => (await db("invoiceVoids").where({ workspaceId, invoiceId: id })).length).toBe(1);
  const saved = await db("invoiceVoids").where({ workspaceId, invoiceId: id }).first("reason", "actorId");
  expect(saved).toEqual({ reason: "Issued in error", actorId: user.id });
  const repeats = await Promise.all([1, 2].map(() => api.post("/api/chat/invoices/voids", { headers, data: decision })));
  expect(repeats.map(response => response.status())).toEqual([200, 200]);
  expect((await api.post("/api/chat/invoices/voids", { headers, data: stale })).status()).toBe(409);
  expect(await db("invoiceVoids").where({ workspaceId, invoiceId: id })).toHaveLength(1);
  expect((await (await api.get(`/api/invoices/${id}/payment`)).json()).status).toBe("void");
});
