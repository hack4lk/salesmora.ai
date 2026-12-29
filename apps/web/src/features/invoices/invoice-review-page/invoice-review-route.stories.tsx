import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { invoiceDeliveryReviewData as delivery } from "../invoice-delivery-review/invoice-delivery-review.data";
import { invoicePaperFixture } from "../invoice-paper/invoice-paper.data";
import { readPendingIssuance, removePendingIssuance, savePendingIssuance } from "./invoice-issuance-recovery";
import { invoiceReviewPageData as c } from "./invoice-review-page.data";
import { InvoiceReviewRoute } from "./invoice-review-route";
import { invoiceCustomerResponseData as responseCopy } from "../invoice-customer-response/invoice-customer-response.data";
import type { InvoiceCustomerResponse } from "@salesmora/contracts";
import { invoicePreviewPageData as previewCopy } from "../invoice-preview-page/invoice-preview-page.data";

const identity = { userId: "storybook-invoice-rehearsal-owner", workspaceId: "00000000-0000-4000-8000-000000000004" };
const invoiceId = "00000000-0000-4000-8000-000000000002";
const hash = "a".repeat(64);
const content = { ...invoicePaperFixture, business: { ...invoicePaperFixture.business, logoPath: null, requireServiceAddress: false } };
const amounts = { lineAmountsCents: [100000], subtotalCents: 100000, discountCents: 0, taxCents: 0, totalCents: 100000 };
const review = { workspaceId: identity.workspaceId, invoiceId, version: 1, issueDate: content.issueDate, dueDate: content.dueDate,
  canIssue: true, issues: [], reviewHash: hash, paper: { formatVersion: 1, content, amounts } };
const result = { invoiceId, number: "INV-0001", snapshotHash: "b".repeat(64), issuedAt: "2026-11-27T00:00:00.000Z" };
const issued = { invoiceId, snapshotHash: result.snapshotHash, issuedAt: result.issuedAt,
  paper: { formatVersion: 1, content: { ...content, number: result.number }, amounts } };
const writes = fn();
const linkWrites = fn();
const clipboardWrites = fn();
const responseWrites = fn();
const publicToken = "A".repeat(43);
let scenario: "success" | "lost" | "incomplete" | "logo" | "logo-loaded" | "zero" | "send" | "issued-without-link" = "success";

async function clear(id = invoiceId) {
  const record = await readPendingIssuance(identity, id);
  if (record) await removePendingIssuance(record);
}
const meta = {
  title: "Invoices/InvoiceReviewRoute",
  component: InvoiceReviewRoute,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-6xl bg-canvas p-4 sm:p-8"><Story /></main>],
  args: { identity, invoiceId, onBack: fn(), onList: fn() },
  beforeEach: async ({ args, id }) => {
    const httpRehearsal = id === "invoices-invoicereviewroute--browser-rehearsal";
    const fixtureInvoiceId = args.invoiceId;
    const fixtureReview = { ...review, invoiceId: fixtureInvoiceId };
    const fixtureIssued = { ...issued, invoiceId: fixtureInvoiceId };
    const fixtureResult = { ...result, invoiceId: fixtureInvoiceId };
    if (!httpRehearsal) await clear(fixtureInvoiceId);
    scenario = "success"; writes.mockClear(); linkWrites.mockClear(); clipboardWrites.mockClear();
    responseWrites.mockClear();
    let customerResponse: InvoiceCustomerResponse = { status: "awaiting", respondedAt: null, reason: "" };
    let isIssued = false;
    let linkExists = false;
    let deliveryState: "not-sent" | "queued" | "sent" | "failed" = "not-sent";
    const original = globalThis.fetch;
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrites },
    });
    Reflect.set(window, "__invoiceReviewNativeFetch", original);
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), location.origin);
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/response`) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          responseWrites(body);
          customerResponse = body.decision === "accepted"
            ? { status: "accepted", respondedAt: result.issuedAt, reason: "" }
            : { status: "declined", respondedAt: result.issuedAt, reason: body.reason };
        }
        return Response.json({
          invoiceId: fixtureInvoiceId, snapshotHash: result.snapshotHash, customerResponse,
          canRecordResponse: customerResponse.status === "awaiting",
          recordedBy: customerResponse.status === "awaiting" ? null : { source: "staff", name: "Storybook owner" },
        });
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/payment`) {
        return Response.json({
          workspaceId: identity.workspaceId, invoiceId: fixtureInvoiceId, snapshotHash: fixtureIssued.snapshotHash,
          status: scenario === "zero" ? "noPaymentRequired" : "unpaid",
          invoiceNumber: fixtureResult.number, customerName: content.recipientName,
          issueDate: content.issueDate, dueDate: content.dueDate, defaultPaymentDate: "2026-11-27",
          totalCents: scenario === "zero" ? 0 : amounts.totalCents,
          currentPaymentId: null, paymentDate: null, recordedBy: null, history: [], canManagePayments: true,
        });
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/public-link` && init?.method === "POST") {
        linkWrites(JSON.parse(String(init.body)));
        linkExists = true;
        return Response.json({ path: `/i/${publicToken}` });
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/delivery` && init?.method === "POST") {
        writes(JSON.parse(String(init.body)));
        linkExists = true;
        deliveryState = "queued";
        return Response.json({ state: deliveryState, deliveryId: "00000000-0000-4000-8000-000000000005" });
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/delivery`) {
        return Response.json({
          state: "ready",
          invoiceId: fixtureInvoiceId,
          canSend: true,
          canCreateLink: true,
          deliveryAvailable: scenario === "send",
          publicLinkPath: linkExists ? `/i/${publicToken}` : null,
          customerResponse: isIssued || scenario === "issued-without-link"
            ? { status: "awaiting", reason: "", respondedAt: null } : null,
          recipientEmail: content.recipientEmail,
          delivery: {
            state: deliveryState,
            recipientEmail: deliveryState === "not-sent" ? null : content.recipientEmail,
            updatedAt: deliveryState === "not-sent" ? null : "2026-11-27T00:00:00.000Z",
            nextAttemptAt: deliveryState === "queued" ? "2026-11-27T00:00:05.000Z" : null,
            failureMessage: null,
          },
        });
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/review`) {
        if (scenario === "issued-without-link") isIssued = true;
        if (isIssued) return Response.json({ error: "Unavailable" }, { status: 404 });
        if (scenario === "incomplete") return Response.json({ ...fixtureReview, dueDate: "", issues: ["Choose a due date."], reviewHash: null, paper: null });
        if (scenario === "logo" || scenario === "logo-loaded") return Response.json({ ...fixtureReview, paper: { ...review.paper,
          content: { ...content, business: { ...content.business, logoPath: `/api/invoices/${fixtureInvoiceId}/review-logo?version=1&reviewHash=${hash}` } } } });
        if (scenario === "zero") return Response.json({ ...fixtureReview, paper: { ...review.paper,
          content: { ...content, discount: { type: "percent", value: "100" } },
          amounts: { ...amounts, discountCents: 100000, totalCents: 0 } } });
        return Response.json(fixtureReview);
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/issued`) {
        if (!isIssued) return Response.json({ error: "Unavailable" }, { status: 404 });
        if (scenario === "zero") return Response.json({ ...fixtureIssued, paper: { ...issued.paper,
          content: { ...issued.paper.content, discount: { type: "percent", value: "100" } },
          amounts: { ...amounts, discountCents: 100000, totalCents: 0 } } });
        return Response.json(fixtureIssued);
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/issue` && init?.method === "POST") {
        writes(JSON.parse(String(init.body))); isIssued = true;
        if (scenario === "lost") throw new Error("Response lost");
        return Response.json(fixtureResult);
      }
      if (url.pathname === `/api/invoices/${fixtureInvoiceId}/issuance-resolution` && init?.method === "POST") {
        writes(JSON.parse(String(init.body)));
        return Response.json(isIssued ? { state: "issued", result: fixtureResult } : { state: "cancelled" });
      }
      return original(input, init);
    };
    return async () => {
      globalThis.fetch = original;
      if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      if (!httpRehearsal) await clear(fixtureInvoiceId);
    };
  },
} satisfies Meta<typeof InvoiceReviewRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RecordPaymentFromIssuedInvoice: Story = {
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const payment = within(await canvas.findByRole("region", { name: c.paymentTitle }));
    await expect(payment.getByText("Unpaid", { exact: true })).toBeVisible();
    await expect(payment.getByRole("link", { name: "Record payment" })).toHaveAttribute(
      "href", `/invoices/${invoiceId}/payment?workspace=${identity.workspaceId}`,
    );
  },
};

export const IssueWithoutEmail: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole("button", { name: delivery.save });
    await waitFor(() => expect(button).toBeEnabled());
    await expect(canvas.queryByRole("button", { name: delivery.send })).not.toBeInTheDocument();
    await userEvent.click(button);
    await expect(await canvas.findByText("INV-0001")).toBeVisible();
    await expect(await canvas.findByRole("heading", { name: c.issuedTitle })).toBeVisible();
    const progress = within(canvas.getByRole("navigation", { name: c.progress }));
    await expect(progress.getAllByRole("listitem")[2]).toHaveAttribute("aria-current", "step");
    await expect(canvas.getByText(delivery.issuedSendingUnavailable)).toBeVisible();
    await expect(canvas.getByText(c.publicLinkPolicy)).toBeVisible();
    const linkInput = await canvas.findByRole("textbox", { name: /Customer invoice link/ });
    await expect(linkInput).toHaveValue(`${location.origin}/i/${publicToken}`);
    await userEvent.click(canvas.getByRole("button", { name: delivery.copyLink }));
    await expect(await canvas.findByText(delivery.linkCopied)).toBeVisible();
    await expect(clipboardWrites).toHaveBeenCalledWith(`${location.origin}/i/${publicToken}`);
    await expect(writes).toHaveBeenCalledOnce();
    await expect(linkWrites).toHaveBeenCalledOnce();
    await expect(await readPendingIssuance(identity, invoiceId)).toBeNull();
  },
};

export const IssueWithPastedPaymentLink: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = await canvas.findByRole("textbox", { name: "Payment link (optional)" });
    const save = canvas.getByRole("button", { name: delivery.save });
    await waitFor(() => expect(link).toBeEnabled());
    await userEvent.clear(link);
    await userEvent.type(link, "http://payments.example.test/invoice");
    await expect(save).toBeDisabled();
    const url = "https://payments.example.test/invoice";
    await userEvent.clear(link);
    await userEvent.type(link, url);
    await expect(save).toBeEnabled();
    await userEvent.click(save);
    await expect(await canvas.findByText("INV-0001")).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ paymentLink: url, reviewHash: hash }));
  },
};

export const IssueAndQueueEmail: Story = {
  beforeEach: () => { scenario = "send"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole("button", { name: delivery.send });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await expect(await canvas.findByText("INV-0001")).toBeVisible();
    await expect(await canvas.findByText(delivery.sendQueued)).toBeVisible();
    await expect(canvas.getByText(delivery.delivery.queued.label)).toBeVisible();
    await expect(writes).toHaveBeenCalledTimes(2);
    await expect(writes).toHaveBeenLastCalledWith(expect.objectContaining({
      invoiceId,
      expectedSnapshotHash: result.snapshotHash,
      recipientEmail: content.recipientEmail,
    }));
    await expect(await readPendingIssuance(identity, invoiceId)).toBeNull();
  },
};

export const CreateLinkForIssuedInvoice: Story = {
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: delivery.createLink }));
    const linkInput = await canvas.findByRole("textbox", { name: /Customer invoice link/ });
    await expect(linkInput).toHaveValue(`${location.origin}/i/${publicToken}`);
    await expect(await canvas.findByText(delivery.linkReady)).toBeVisible();
    await expect(linkWrites).toHaveBeenCalledOnce();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const PreviewAndVoidFromMenu: Story = {
  args: { onPreview: fn(), onVoid: fn() },
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    await canvas.findByRole("heading", { name: c.issuedTitle });
    await expect(canvas.queryByRole("button", { name: previewCopy.void })).not.toBeInTheDocument();
    const trigger = canvas.getByRole("button", { name: /^Actions for/ });
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole("menuitem", { name: previewCopy.preview }));
    await expect(args.onPreview).toHaveBeenCalledOnce();
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole("menuitem", { name: previewCopy.void }));
    await expect(args.onVoid).toHaveBeenCalledOnce();
    await expect(writes).not.toHaveBeenCalled();
    await expect(responseWrites).not.toHaveBeenCalled();
  },
};
export const PreviewWithoutVoidPermission: Story = {
  args: { onPreview: fn(), onVoid: undefined },
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    await canvas.findByRole("heading", { name: c.issuedTitle });
    await userEvent.click(canvas.getByRole("button", { name: /^Actions for/ }));
    await expect(await body.findByRole("menuitem", { name: previewCopy.preview })).toBeEnabled();
    await expect(body.queryByRole("menuitem", { name: previewCopy.void })).not.toBeInTheDocument();
  },
};
export const PreviewIncompleteDraft: Story = {
  args: { onPreview: fn(), onVoid: fn() },
  beforeEach: () => { scenario = "incomplete"; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    await canvas.findByText("Choose a due date.");
    await userEvent.click(canvas.getByRole("button", { name: /^Actions for/ }));
    await expect(body.queryByRole("menuitem", { name: previewCopy.void })).not.toBeInTheDocument();
    await userEvent.click(await body.findByRole("menuitem", { name: previewCopy.preview }));
    await expect(args.onPreview).toHaveBeenCalledOnce();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const RecordAcceptanceFromDetails: Story = {
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: responseCopy.staff.accept }));
    await userEvent.click(within(await within(document.body).findByRole("alertdialog")).getByRole("button", { name: responseCopy.confirmAccept }));
    await expect(await canvas.findByText(c.recordedByStaff("Storybook owner"))).toBeVisible();
    await expect(responseWrites).toHaveBeenCalledOnce();
    await expect(responseWrites).toHaveBeenCalledWith({
      workspaceId: identity.workspaceId, invoiceId, actorId: identity.userId,
      expectedSnapshotHash: result.snapshotHash, decision: "accepted", reason: "",
    });
    await expect(canvas.queryByRole("button", { name: responseCopy.staff.decline })).not.toBeInTheDocument();
    await expect(writes).not.toHaveBeenCalled();
    await expect(linkWrites).not.toHaveBeenCalled();
  },
};

export const RecordDeclineFromDetails: Story = {
  beforeEach: () => { scenario = "issued-without-link"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: responseCopy.staff.decline }));
    const dialog = within(await within(document.body).findByRole("alertdialog"));
    await userEvent.type(dialog.getByRole("textbox", { name: responseCopy.reason }), "Wrong scope");
    await userEvent.click(dialog.getByRole("button", { name: responseCopy.confirmDecline }));
    await expect(await canvas.findByText("Wrong scope")).toBeVisible();
    await expect(responseWrites).toHaveBeenCalledOnce();
    await expect(responseWrites).toHaveBeenCalledWith(expect.objectContaining({ decision: "declined", reason: "Wrong scope" }));
    await expect(writes).not.toHaveBeenCalled();
    await expect(linkWrites).not.toHaveBeenCalled();
  },
};

export const LostIssuanceResponse: Story = {
  beforeEach: () => { scenario = "lost"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole("button", { name: delivery.save });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await expect(await canvas.findByText(c.issueFailed)).toBeVisible();
    await expect(await readPendingIssuance(identity, invoiceId)).not.toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: c.resolve }));
    await expect(await canvas.findByText("INV-0001")).toBeVisible();
    await expect(await readPendingIssuance(identity, invoiceId)).toBeNull();
  },
};

export const Incomplete: Story = {
  beforeEach: () => { scenario = "incomplete"; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Choose a due date.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.back }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const LogoUnavailable: Story = {
  args: { invoiceId: "00000000-0000-4000-8000-000000000006" },
  beforeEach: () => { scenario = "logo"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(c.logoFailed)).toBeVisible();
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const LogoLoaded: Story = {
  beforeEach: () => { scenario = "logo-loaded"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const image = await canvas.findByRole("img", { name: `${content.business.name} logo` });
    if (!(image instanceof HTMLImageElement)) throw new Error("The logo must render as an image.");
    await expect(image).toBeVisible();
    await waitFor(() => expect(image.naturalWidth).toBeGreaterThan(0));
    await waitFor(() => expect(canvas.getByRole("button", { name: delivery.save })).toBeEnabled());
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const CancelUncertainIssuance: Story = {
  beforeEach: async () => {
    await savePendingIssuance({ userId: identity.userId, input: { workspaceId: identity.workspaceId, invoiceId,
      submissionId: "00000000-0000-4000-8000-000000000003", expectedVersion: 1, reviewHash: hash } });
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: c.resolve }));
    await expect(await canvas.findByText(c.cancelled)).toBeVisible();
    await expect(await readPendingIssuance(identity, invoiceId)).toBeNull();
    await waitFor(() => expect(canvas.getByRole("button", { name: delivery.save })).toBeEnabled());
  },
};

export const ZeroTotal: Story = {
  beforeEach: () => { scenario = "zero"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole("button", { name: delivery.save });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await expect(await canvas.findByText(c.issuedNoPayment)).toBeVisible();
    const payment = within(canvas.getByRole("region", { name: c.paymentTitle }));
    await expect(payment.getByText("No payment required", { exact: true })).toBeVisible();
    await expect(payment.queryByRole("link", { name: "Record payment" })).not.toBeInTheDocument();
  },
};

export const BrowserRehearsal: Story = {
  tags: ["!dev"],
  beforeEach: () => {
    const nativeFetch = Reflect.get(window, "__invoiceReviewNativeFetch");
    if (typeof nativeFetch !== "function") throw new Error("Native browser fetch is unavailable.");
    globalThis.fetch = nativeFetch;
  },
};
