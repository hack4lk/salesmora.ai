import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { DocumentIntake, type DocumentIntakeConversionReview } from "../../documents/document-intake/document-intake";
import {
  directConversionEstimate, directConversionReview, directConversionWorkspace, documentIntakeSearchFixture,
} from "../../documents/document-intake/document-intake.data";
import { estimateButton } from "../../estimates/estimate-ui";
import { InvoiceReviewPage } from "../invoice-review-page/invoice-review-page";
import { InvoiceChangeOrderReview } from "./invoice-change-order-review";
import {
  changeOrderInvoiceDraft, changeOrderInvoiceIssued, confirmedChangeOrders, conversionChangeOrders,
  dimmer, draftChangeOrders, paidChangeOrders,
} from "./invoice-change-order-review.fixtures";

type Variant = "conversion" | "draft" | "issued";

function InvoiceChangeOrderIntegration({ variant, onConvert, onIssue }: {
  variant: Variant;
  onConvert: (review: DocumentIntakeConversionReview) => void;
  onIssue: () => void;
}) {
  const [view, setView] = useState(draftChangeOrders);
  const [email, setEmail] = useState("morgan@example.test");
  if (variant === "conversion") {
    const totalCents = conversionChangeOrders.originalTotalCents;
    return <DocumentIntake documentType="invoice" workspaceId={directConversionWorkspace} viewerId="intake-story-viewer"
      allowedKinds={["customer", "job", "lead"]} search={documentIntakeSearchFixture} onContinue={() => {}}
      conversion={{
        search: async () => [{ ...directConversionEstimate, totalCents }],
        direct: {
          review: async () => ({ ...directConversionReview, totalCents }),
          onConvert,
          renderChangeOrderReview: () => <InvoiceChangeOrderReview view={conversionChangeOrders} />,
        },
      }} />;
  }

  if (variant === "issued") return <InvoiceReviewPage state={{ kind: "issued", source: changeOrderInvoiceIssued, delivery: "not-sent" }}
    changeOrderReview={{ view: paidChangeOrders }} email={email} canIssue={false} canSend={false} reviewReady />;

  const changedDraft = view.draftVersion !== draftChangeOrders.draftVersion;
  const source = changedDraft ? {
    ...changeOrderInvoiceDraft,
    content: { ...changeOrderInvoiceDraft.content, items: [{
      ...changeOrderInvoiceDraft.content.items[0], unitPrice: "10900.00",
    }] },
  } : changeOrderInvoiceDraft;

  return <>
    <div className="mb-4 flex flex-wrap gap-2">
      <button type="button" className={estimateButton} disabled={changedDraft}
        onClick={() => setView(current => ({ ...current, draftVersion: 2, invoiceTotalCents: 1_090_000 }))}>
        Simulate a draft edit
      </button>
      <button type="button" className={estimateButton} disabled={view.acceptedSetVersion === "orders-2"}
        onClick={() => setView(current => ({
          ...current, acceptedSetVersion: "orders-2", orders: [...current.orders, dimmer], agreedTotalCents: 1_125_000,
        }))}>Simulate another acceptance</button>
    </div>
    <InvoiceReviewPage state={{ kind: "draft", source }} email={email} onEmailChange={setEmail}
      canIssue canSend reviewReady onSaveWithoutEmail={onIssue} onSend={onIssue}
      changeOrderReview={{
        view,
        onChangeCoverage: (orderId, selection) => setView(current => ({
          ...current, selections: { ...current.selections, [orderId]: selection },
        })),
        onConfirmCoverage: confirmation => setView(current => ({ ...current, confirmation })),
      }} />
  </>;
}

const meta = {
  title: "Invoices/Invoice editor/Change-order review integration",
  component: InvoiceChangeOrderIntegration,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-7xl p-4 sm:p-8"><Story /></main>],
  args: { variant: "draft", onConvert: fn(), onIssue: fn() },
} satisfies Meta<typeof InvoiceChangeOrderIntegration>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConvertFromEstimate: Story = {
  args: { variant: "conversion" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    const card = within(await canvas.findByRole("region", { name: "Accepted change orders" }));
    await expect(card.getByText("$11,100.00")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.onConvert).toHaveBeenCalledWith(expect.objectContaining({ totalCents: 1_000_000 }));
  },
};

export const DraftRequiresCurrentReview: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const panel = within(canvas.getByRole("region", { name: "Accepted change orders" }));
    const issue = canvas.getByRole("button", { name: "Publish without emailing" });
    const send = canvas.getByRole("button", { name: "Send invoice" });
    const confirm = panel.getByRole("button", { name: "Confirm which changes are covered" });
    const delivery = within(canvas.getByRole("region", { name: "Delivery" }));
    await expect(issue).toBeDisabled();
    await expect(send).toBeDisabled();
    await expect(delivery.getByText(/Confirm which changes are covered in Accepted change orders/)).toBeVisible();
    await expect(delivery.queryByText(/Reload and review the current invoice/)).not.toBeInTheDocument();
    for (const order of confirmedChangeOrders.orders) {
      await userEvent.selectOptions(panel.getByRole("combobox", { name: `Invoice coverage · ${order.number}` }),
        confirmedChangeOrders.selections[order.id] ?? "");
    }
    await userEvent.click(confirm);
    await expect(issue).toBeEnabled();
    await expect(send).toBeEnabled();
    await expect(delivery.queryByText(/Confirm which changes are covered in Accepted change orders/)).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Simulate a draft edit" }));
    await expect(panel.getByRole("alert")).toHaveTextContent("The draft changed.");
    await expect(issue).toBeDisabled();
    await userEvent.click(confirm);
    await userEvent.click(canvas.getByRole("button", { name: "Simulate another acceptance" }));
    await expect(panel.getByRole("alert")).toHaveTextContent("The accepted change orders changed.");
    await expect(issue).toBeDisabled();
    await expect(send).toBeDisabled();
    await userEvent.selectOptions(panel.getByRole("combobox", { name: /CO-04/ }), "separate");
    await userEvent.click(confirm);
    await userEvent.click(issue);
    await expect(args.onIssue).toHaveBeenCalledOnce();
  },
};

export const PaidInvoiceWithLaterChange: Story = {
  args: { variant: "issued" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const panel = within(canvas.getByRole("region", { name: "Accepted change orders" }));
    await expect(panel.getAllByText("$10,800.00")).toHaveLength(2);
    await expect(panel.getByText("$10,400.00")).toBeVisible();
    await expect(panel.getByText("Needs billing review", { exact: true })).toBeVisible();
    await expect(canvas.getByText("INV-2048")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Publish without emailing" })).not.toBeInTheDocument();
  },
};
