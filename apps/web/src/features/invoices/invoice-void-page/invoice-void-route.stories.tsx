import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import { invoiceVoidCommandSchema, invoiceVoidReadSchema } from "@salesmora/contracts";
import { InvoiceVoidRoute } from "./invoice-void-route";

const identity = {
  userId: "00000000-0000-4000-8000-000000000101",
  workspaceId: "00000000-0000-4000-8000-000000000102",
};
const invoiceId = "00000000-0000-4000-8000-000000000103";
const invoice = invoiceVoidReadSchema.parse({
  workspaceId: identity.workspaceId, invoiceId, snapshotHash: "a".repeat(64), status: "unpaid",
  invoiceNumber: "INV-1048", invoiceName: "Hall renovation", customerName: "Jordan Lee",
  issueDate: "2026-11-25", totalCents: 380000, canVoid: true,
});
let posted: unknown;

const meta = {
  title: "Invoices/InvoiceVoidRoute",
  component: InvoiceVoidRoute,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="min-w-0 bg-canvas p-4 sm:p-8"><Story /></main>],
  args: { identity, invoiceId },
  beforeEach: () => {
    let current = invoice;
    posted = undefined;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname !== `/api/invoices/${invoiceId}/void`) return original(input, init);
      if (init?.method === "POST") {
        const body: unknown = JSON.parse(String(init.body));
        if (!body || typeof body !== "object" || !("actorId" in body) || body.actorId !== identity.userId) {
          return Response.json({ error: "Invalid actor" }, { status: 422 });
        }
        posted = invoiceVoidCommandSchema.parse(Object.fromEntries(
          Object.entries(body).filter(([key]) => key !== "actorId"),
        ));
        current = invoiceVoidReadSchema.parse({ ...invoice, status: "void" });
        return Response.json({ invoiceId, state: "void" });
      }
      return Response.json(current);
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof InvoiceVoidRoute>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConfirmVoid: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Unpaid", { exact: true })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Void invoice" }));
    await userEvent.type(canvas.getByLabelText("Reason for voiding"), "Issued in error");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm void" }));
    await expect(await canvas.findByText("Invoice voided.")).toBeVisible();
    expect(posted).toMatchObject({
      workspaceId: identity.workspaceId, invoiceId, expectedSnapshotHash: invoice.snapshotHash, reason: "Issued in error",
    });
  },
};
