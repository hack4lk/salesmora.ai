import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { useState } from "react";
import { ApiRequestError } from "../../api/api-request";
import { DocumentIntake } from "./document-intake";
import { directConversionEstimate, directConversionReview, directConversionStoryNotice, directConversionWorkspace, documentIntakeSearchFixture } from "./document-intake.data";
import * as stories from "./document-intake.stories";

const meta = {
  title: "Invoices/DocumentIntake",
  component: DocumentIntake,
  tags: ["!dev"],
  parameters: { layout: "fullscreen" },
  decorators: [(Story, context) => <div className="mx-auto max-w-6xl bg-canvas p-4 sm:p-8">
    {context.args.conversion?.direct && <p className="mb-4 text-sm text-muted">{directConversionStoryNotice}</p>}
    <Story />
  </div>],
  args: {
    documentType: "invoice",
    workspaceId: directConversionWorkspace,
    viewerId: "intake-story-viewer",
    allowedKinds: ["customer", "job", "lead"],
    search: documentIntakeSearchFixture,
    onContinue: fn(),
  },
} satisfies Meta<typeof DocumentIntake>;
export default meta;
type Story = StoryObj<typeof meta>;

export const InvoiceFromLead = stories.InvoiceFromLead;
export const InvoiceForExistingCustomer = stories.InvoiceForExistingCustomer;
export const InvoiceStartingChoices = stories.InvoiceStartingChoices;
export const InvoiceStartingWithCustomer = stories.InvoiceStartingWithCustomer;
export const InvoiceStartingWithWork = stories.InvoiceStartingWithWork;
export const InvoiceConversionCustomerScope = stories.InvoiceConversionCustomerScope;
export const InvoiceConversionSelectionReset = stories.InvoiceConversionSelectionReset;
export const InvoiceConversionUnavailable = stories.InvoiceConversionUnavailable;
export const InvoiceConversionLoading = stories.InvoiceConversionLoading;
export const InvoiceConversionSearchError = stories.InvoiceConversionSearchError;
export const InvoiceConversionEmpty = stories.InvoiceConversionEmpty;
export const InvoiceConversionInvalidResult = stories.InvoiceConversionInvalidResult;
export const InvoiceConversionStaleResults = stories.InvoiceConversionStaleResults;
export const CustomerProfilePreselected = stories.CustomerProfilePreselected;
export const MobileCustomerIntake = stories.MobileCustomerIntake;

const directSearch = async () => [directConversionEstimate];
const directReview = async () => directConversionReview;

export const DirectConversion: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: { review: directReview, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/Customer: Jordan Lee/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct?.onConvert).toHaveBeenCalledWith(directConversionReview);
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const AlreadyConverted: Story = {
  tags: ["dev"],
  args: {
    conversion: { search: directSearch, direct: {
      review: async () => ({ ...directConversionReview,
        existingInvoice: { state: "draft", invoiceId: "00000000-0000-4000-8000-000000000108" },
      }),
      onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await userEvent.click(await canvas.findByRole("button", { name: "Open invoice Draft" }));
    await expect(args.conversion?.direct.onConvert).toHaveBeenCalledWith(expect.objectContaining({
      existingInvoice: { state: "draft", invoiceId: "00000000-0000-4000-8000-000000000108" },
    }));
  },
};

export const DirectConversionUnverifiedCustomer: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: {
      review: async () => ({ ...directConversionReview, customerAssociationUnverified: true }), onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/Current linked customer: Jordan Lee/)).toBeVisible();
    await expect(canvas.getByText(/linked customer has changed/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct?.onConvert).toHaveBeenCalledWith({
      ...directConversionReview, customerAssociationUnverified: true,
    });
  },
};

export const DirectConversionChangedDetails: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: {
      review: async () => ({ ...directConversionReview, totalCents: directConversionReview.totalCents + 100 }), onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/estimate or its customer changed/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct?.onConvert).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh estimates" }));
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/estimate or its customer changed/)).toBeVisible();
  },
};

export const DirectConversionUnavailable: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: {
      review: async () => { throw new ApiRequestError("Forbidden", 403, undefined); }, onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText("The selected estimate is unavailable with your current access.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct?.onConvert).not.toHaveBeenCalled();
  },
};

export const DirectConversionInvalidReview: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: {
      review: async () => ({ ...directConversionReview, customerAssociationUnverified: undefined }), onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/selected estimate details are incomplete or invalid/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct?.onConvert).not.toHaveBeenCalled();
  },
};

const secondEstimate = {
  ...directConversionEstimate,
  id: "20000000-0000-4000-8000-000000000002",
  number: "EST-2051",
};
export const DirectConversionSwitchSelection: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: async () => [directConversionEstimate, secondEstimate], direct: {
      review: async estimateId => {
        await new Promise(resolve => setTimeout(resolve, estimateId === directConversionEstimate.id ? 200 : 10));
        return { ...directConversionReview, estimateId, number: estimateId === secondEstimate.id ? secondEstimate.number : directConversionEstimate.number };
      },
      onConvert: fn(),
    } },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("radio", { name: /EST-2051/ }));
    await expect(await canvas.findByText(/EST-2051 · Revision 2/)).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 250));
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct?.onConvert).toHaveBeenCalledWith({
      ...directConversionReview, estimateId: secondEstimate.id, number: secondEstimate.number,
    });
  },
};

export const DirectConversionPending: Story = {
  tags: ["dev"],
  args: {
    workspaceId: directConversionWorkspace,
    conversion: { search: directSearch, direct: { review: directReview, onConvert: fn() } },
  },
  render: function PendingConversion(args) {
    const [pending, setPending] = useState(false);
    if (!args.conversion?.direct) throw new Error("Direct conversion is required for this story.");
    const { search, direct } = args.conversion;
    return <DocumentIntake {...args} conversion={{ search, direct: {
      ...direct, pending, onConvert: review => { direct.onConvert(review); setPending(true); },
    } }} />;
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
    await expect(await canvas.findByText(/Customer: Jordan Lee/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct?.onConvert).toHaveBeenCalledWith(directConversionReview);
    await expect(canvas.getByText("Creating Draft…")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Start over" })).toBeDisabled();
    await expect(canvas.getByRole("searchbox", { name: "Search estimates" })).toBeDisabled();
    await expect(canvas.getByRole("radio", { name: /EST-2048/ })).toBeDisabled();
  },
};
