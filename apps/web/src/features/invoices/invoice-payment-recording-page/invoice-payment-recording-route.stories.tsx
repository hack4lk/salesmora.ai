import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  invoicePaymentMutationSchema,
  invoicePaymentReadSchema,
} from "@salesmora/contracts";
import { InvoicePaymentRecordingRoute } from "./invoice-payment-recording-route";

const identity = {
  userId: "00000000-0000-4000-8000-000000000101",
  workspaceId: "00000000-0000-4000-8000-000000000102",
};
const invoiceId = "00000000-0000-4000-8000-000000000103";
const hash = "a".repeat(64);
const payment = invoicePaymentReadSchema.parse({
  workspaceId: identity.workspaceId,
  invoiceId,
  snapshotHash: hash,
  status: "unpaid",
  invoiceNumber: "INV-1048",
  customerName: "Jordan Lee · Harbor Home Services",
  issueDate: "2026-11-01",
  dueDate: "2026-11-30",
  totalCents: 100000,
  defaultPaymentDate: "2026-11-27",
  currentPaymentId: null,
  paymentDate: null,
  recordedBy: null,
  history: [],
  canManagePayments: true,
});
const recordId = "00000000-0000-4000-8000-000000000104";
const reversalId = "00000000-0000-4000-8000-000000000105";
const requests = fn();
let current = payment;
let failureStatus = 0;
let postedBody: unknown;

const meta = {
  title: "Invoices/InvoicePaymentRecordingRoute",
  component: InvoicePaymentRecordingRoute,
  parameters: { layout: "fullscreen" },
  decorators: [
    Story => <main className="min-w-0 bg-canvas p-4 sm:p-8"><Story /></main>,
  ],
  args: { identity, invoiceId },
  beforeEach: () => {
    current = payment;
    failureStatus = 0;
    postedBody = undefined;
    requests.mockClear();
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname !== `/api/invoices/${invoiceId}/payment`) {
        return original(input, init);
      }
      if (init?.method === "POST") {
        const rawBody: unknown = JSON.parse(String(init.body));
        postedBody = rawBody;
        requests(String(input), postedBody);
        if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody) ||
            !("actorId" in rawBody) || typeof rawBody.actorId !== "string") {
          return Response.json({ error: "Invalid payment action." }, { status: 422 });
        }
        const body = Object.fromEntries(
          Object.entries(rawBody).filter(([key]) => key !== "actorId"),
        );
        const requestBody = invoicePaymentMutationSchema.parse(body);
        if (failureStatus) {
          return Response.json({ error: "Invoice payment details changed." }, {
            status: failureStatus,
          });
        }
        if (requestBody.action === "record") {
          current = invoicePaymentReadSchema.parse({
            ...payment,
            status: "paid",
            currentPaymentId: recordId,
            paymentDate: requestBody.paymentDate,
            recordedBy: "Ava Morgan",
            history: [{
              id: recordId,
              action: "recorded",
              amountCents: 100000,
              date: requestBody.paymentDate,
              actor: "Ava Morgan",
            }],
          });
          return Response.json({ action: "recorded", invoiceId, eventId: recordId });
        }
        if (requestBody.action === "reverse") {
          current = invoicePaymentReadSchema.parse({
            ...payment,
            history: [
              {
                id: recordId,
                action: "recorded",
                amountCents: 100000,
                date: "2026-11-25",
                actor: "Ava Morgan",
              },
              {
                id: reversalId,
                action: "reversed",
                amountCents: 100000,
                date: "2026-11-27",
                actor: "Ava Morgan",
                reason: requestBody.reason,
              },
            ],
          });
          return Response.json({ action: "reversed", invoiceId, eventId: reversalId });
        }
        return Response.json({ error: "Invalid payment action." }, { status: 422 });
      }
      if (failureStatus) {
        return Response.json({ error: "Invoice payment information is unavailable." }, {
          status: failureStatus,
        });
      }
      return Response.json(current);
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof InvoicePaymentRecordingRoute>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RecordPayment: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Unpaid", { exact: true })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Record full payment" }));
    await userEvent.click(canvas.getByRole("button", { name: "Record payment" }));
    await expect(await canvas.findByText("Paid", { exact: true })).toBeVisible();
    expect(postedBody).toMatchObject({
      actorId: identity.userId,
      workspaceId: identity.workspaceId,
      invoiceId,
      expectedSnapshotHash: hash,
      action: "record",
      paymentDate: "2026-11-27",
    });
  },
};

export const ReversePayment: Story = {
  beforeEach: () => {
    current = invoicePaymentReadSchema.parse({
      ...payment,
      status: "paid",
      currentPaymentId: recordId,
      paymentDate: "2026-11-25",
      recordedBy: "Ava Morgan",
      history: [{
        id: recordId,
        action: "recorded",
        amountCents: 100000,
        date: "2026-11-25",
        actor: "Ava Morgan",
      }],
    });
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Paid", { exact: true })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Reverse payment record" }));
    await userEvent.type(canvas.getByLabelText("Reason for correction"), "Duplicate entry");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm reversal" }));
    await expect(await canvas.findByText("Reversed · Unpaid")).toBeVisible();
    expect(postedBody).toMatchObject({
      actorId: identity.userId,
      expectedPaymentId: recordId,
      action: "reverse",
      reason: "Duplicate entry",
    });
  },
};

export const LoadFailureCanRetry: Story = {
  beforeEach: () => { failureStatus = 500; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Invoice payment details could not be loaded. Try again.",
    );
    failureStatus = 0;
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(await canvas.findByText("Unpaid", { exact: true })).toBeVisible();
  },
};

export const AccessDenied: Story = {
  beforeEach: () => { failureStatus = 404; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("alert")).toHaveTextContent(
      "Invoice payment information is unavailable.",
    );
  },
};
