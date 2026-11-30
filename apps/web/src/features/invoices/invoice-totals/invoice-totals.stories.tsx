import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { estimateTotalsData as shared } from "../../estimates/estimate-totals/estimate-totals.data";
import { InvoiceTotals, type InvoiceTotalsProps } from "./invoice-totals";
import { invoiceTotalsData as c, invoiceTotalsStoryData as fixture } from "./invoice-totals.data";

function TotalsPreview(props: InvoiceTotalsProps) {
  const [value, setValue] = useState(props.value);
  return <InvoiceTotals {...props} value={value} onChange={props.onChange ? next => {
    setValue(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceTotals",
  component: InvoiceTotals,
  tags: ["!dev"],
  args: {
    items: fixture.items,
    value: { discount: { type: "percent", value: "10" }, taxRate: "8.875" },
    canEdit: true,
    onChange: fn(),
  },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p><Story />
  </main>],
  render: args => <TotalsPreview {...args} />,
} satisfies Meta<typeof InvoiceTotals>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  tags: ["dev"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: c.title })).toBeVisible();
    for (const [label, amount] of [
      [shared.subtotal, "$1,000.00"], [shared.discount, "-$100.00"],
      [shared.taxableBase, "$540.00"], [shared.tax, "$47.93"], [shared.total, "$947.93"],
    ]) await expect(canvas.getByRole("group", { name: label })).toHaveTextContent(amount);
    await expect(canvas.queryByRole("group", { name: shared.deposit })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("group", { name: shared.balance })).not.toBeInTheDocument();
    await expect(canvas.queryByText(shared.depositSetting)).not.toBeInTheDocument();
  },
};

export const EditDiscountAndTax: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: shared.discountType }), "amount");
    fireEvent.change(canvas.getByRole("textbox", { name: shared.discountAmount }), { target: { value: "100" } });
    fireEvent.change(canvas.getByRole("textbox", { name: shared.taxRate }), { target: { value: "8.125" } });
    await expect(args.onChange).toHaveBeenLastCalledWith({ discount: { type: "amount", value: "100" }, taxRate: "8.125" });
    await expect(canvas.getByRole("group", { name: shared.total })).toHaveTextContent("$943.88");
  },
};

export const Rounding: Story = {
  args: { items: fixture.smallItems, value: { discount: { type: "amount", value: "0.01" }, taxRate: "100" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: shared.taxableBase })).toHaveTextContent("$0.00");
    await expect(canvas.getByRole("group", { name: shared.tax })).toHaveTextContent("$0.00");
    await expect(canvas.getByRole("group", { name: shared.total })).toHaveTextContent("$0.01");
  },
};

export const InvalidAndRecovery: Story = {
  args: { value: { discount: { type: "amount", value: "1000.01" }, taxRate: "8.8751" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const discount = canvas.getByRole("textbox", { name: shared.discountAmount });
    const tax = canvas.getByRole("textbox", { name: shared.taxRate });
    await expect(discount).toHaveAccessibleDescription(shared.errors["discount-exceeds-subtotal"]);
    await expect(tax).toHaveAccessibleDescription(shared.errors["tax-rate"]);
    fireEvent.change(discount, { target: { value: "100" } });
    fireEvent.change(tax, { target: { value: "8.875" } });
    await expect(discount).not.toBeInvalid();
    await expect(tax).not.toBeInvalid();
    await expect(canvas.getByRole("group", { name: shared.total })).toHaveTextContent("$947.93");
  },
};

export const EmptyItems: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(shared.itemsEmpty);
  },
};

export const TooManyItems: Story = {
  args: { items: Array.from({ length: 101 }, () => fixture.items[0]) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(c.tooManyItems);
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.locked)).toBeVisible();
    await expect(canvas.queryByRole("combobox")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByRole("group", { name: shared.total })).toHaveTextContent("$947.93");
    await expect(canvas.queryByText(shared.depositSetting)).not.toBeInTheDocument();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("combobox", { name: shared.discountType })).toBeDisabled();
    for (const input of canvas.getAllByRole("textbox")) await expect(input).toBeDisabled();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};
