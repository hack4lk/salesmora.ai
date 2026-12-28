import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { estimateItemsEditorData as items } from "../../estimates/estimate-items-editor/estimate-items-editor.data";
import { estimateLinkedRecordData as linked } from "../../estimates/estimate-linked-record/estimate-linked-record.data";
import { estimateTotalsData as totals } from "../../estimates/estimate-totals/estimate-totals.data";
import { invoiceCreationFlowData as flow } from "../invoice-creation-flow/invoice-creation-flow.data";
import { InvoiceChangeOrderReview } from "../invoice-change-order-review/invoice-change-order-review";
import { invoiceDetailsCardStoryData as details } from "../invoice-details-card/invoice-details-card.data";
import { invoiceLinkedRecordData } from "../invoice-linked-record/invoice-linked-record.data";
import { invoicePaymentOptionData as payment, invoicePaymentOptionStoryData } from "../invoice-payment-option/invoice-payment-option.data";
import { invoiceTermsCardData as terms } from "../invoice-terms-card/invoice-terms-card.data";
import { InvoiceDetailsPage, type InvoiceDetailsPageProps } from "./invoice-details-page";
import { invoiceDetailsPageData as c, invoiceDetailsPageStoryValues } from "./invoice-details-page.data";

function PageStory(props: InvoiceDetailsPageProps) {
  const [values, setValues] = useState(props.values);
  return <InvoiceDetailsPage {...props} values={values} onChange={next => {
    setValues(next);
    props.onChange(next);
  }} />;
}

const meta = {
  title: "Invoices/InvoiceDetailsPage",
  component: InvoiceDetailsPage,
  tags: ["!dev"],
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-6xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{c.stories.notice}</p><Story />
  </main>],
  args: {
    values: invoiceDetailsPageStoryValues,
    linkedRecord: { record: linked.stories.customer },
    members: details.members,
    canEdit: true,
    canAssignOwner: true,
    canViewInternalNotes: true,
    onChange: fn(),
    onBack: fn(),
    onContinue: fn(),
    onSaveDraft: fn(),
  },
  render: args => <PageStory {...args} />,
} satisfies Meta<typeof InvoiceDetailsPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Customer: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: c.title, level: 1 })).toBeVisible();
    await expect(canvas.getByText(`${linked.kinds.customer} · ${linked.stories.customer.number}`)).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: /^Invoice name/ })).toHaveValue(details.value.name);
    const first = within(canvas.getByRole("group", { name: items.line(1) }));
    fireEvent.change(first.getByRole("textbox", { name: items.quantity }), { target: { value: "2" } });
    await expect(canvas.getByRole("group", { name: totals.total })).toHaveTextContent("$490.00");
    await expect(args.onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      items: [{ ...invoiceDetailsPageStoryValues.items[0], quantity: "2" }, invoiceDetailsPageStoryValues.items[1]],
    }));
    await expect(canvas.queryByRole("group", { name: totals.deposit })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: flow.send })).not.toBeInTheDocument();
  },
};

export const SelectedEstimate: Story = {
  args: { linkedRecord: { record: linked.stories.job, sourceEstimate: invoiceLinkedRecordData.stories.source } },
  play: async ({ canvasElement }) => {
    const source = invoiceLinkedRecordData.stories.source;
    await expect(within(canvasElement).getByText(invoiceLinkedRecordData.source(source.number, source.revision))).toBeVisible();
  },
};

export const WithAcceptedChangeOrder: Story = {
  args: {
    values: { ...invoiceDetailsPageStoryValues, items: [...invoiceDetailsPageStoryValues.items,
      { id: "inspection", description: "Additional inspection", quantity: "1", unitPrice: "60", taxable: false, included: false }] },
    changeOrders: <InvoiceChangeOrderReview view={{ kind: "editor", originalTotalCents: 30000,
      acceptedDeltaCents: 6000, agreedTotalCents: 36000, invoiceTotalCents: 36000,
      orders: [{ id: "inspection", number: "CO-01", title: "Additional inspection", deltaCents: 6000 }],
    }} />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole("region", { name: "Accepted change orders" });
    await expect(card).toHaveTextContent("$360.00");
    await expect(canvas.getByRole("group", { name: totals.total })).toHaveTextContent("$360.00");
  },
};

export const Lead: Story = {
  args: { linkedRecord: { record: linked.stories.lead } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(linked.stories.lead.name)).toBeVisible();
    await expect(canvas.getByText(linked.stories.lead.customer.name)).toBeVisible();
  },
};

export const EditFields: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.change(canvas.getByRole("textbox", { name: /^Invoice name/ }), { target: { value: c.stories.updatedName } });
    fireEvent.change(canvas.getByRole("textbox", { name: payment.field }), { target: { value: invoicePaymentOptionStoryData.link } });
    fireEvent.change(canvas.getByRole("textbox", { name: terms.optional(terms.fields.message.label) }),
      { target: { value: "Updated customer message." } });
    await expect(args.onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      details: { ...invoiceDetailsPageStoryValues.details, name: c.stories.updatedName },
      paymentLink: invoicePaymentOptionStoryData.link,
      terms: { ...invoiceDetailsPageStoryValues.terms, message: "Updated customer message." },
    }));
  },
};

export const Actions: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: flow.backSelection }));
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await userEvent.click(canvas.getByRole("button", { name: flow.continue.details }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    await expect(args.onSaveDraft).toHaveBeenCalledOnce();
    await expect(args.onContinue).toHaveBeenCalledOnce();
  },
};

export const DeleteDraft: Story = {
  args: { onDelete: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const menu = canvas.getByRole("button", { name: `Actions for ${args.values.details.name}` });
    const open = async () => {
      await userEvent.click(menu);
      await userEvent.click(body.getByRole("menuitem", { name: c.deleteDraft }));
      return within(await body.findByRole("alertdialog", { name: c.deleteTitle }));
    };
    let dialog = await open();
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect(args.onDelete).not.toHaveBeenCalled();
    dialog = await open();
    await userEvent.click(dialog.getByRole("button", { name: c.deleteDraft }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false, canViewInternalNotes: false, onSaveDraft: undefined, continueDisabled: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.queryByText(invoiceDetailsPageStoryValues.internalNotes)).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: flow.continue.details })).toBeDisabled();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("textbox", { name: /^Invoice name/ })).toBeDisabled();
    for (const name of [flow.backSelection, flow.save, flow.pending]) {
      await expect(canvas.getByRole("button", { name })).toBeDisabled();
    }
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const HostError: Story = {
  args: { showErrors: true, error: c.stories.error, errors: { details: { name: details.error } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(c.stories.error);
    await expect(canvas.getByRole("textbox", { name: /^Invoice name/ })).toHaveFocus();
  },
};
