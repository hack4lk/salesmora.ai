import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { copy as pickerCopy, pickerOptions, searchFixtures } from "../../materials/material-picker/material-picker.data";
import { estimateItemsEditorData as shared } from "../../estimates/estimate-items-editor/estimate-items-editor.data";
import { InvoiceItemsEditor, type InvoiceItemsEditorProps } from "./invoice-items-editor";
import { invoiceItemsEditorData as c, invoiceItemsEditorStoryData as fixture } from "./invoice-items-editor.data";

function ItemsPreview(props: InvoiceItemsEditorProps) {
  const [items, setItems] = useState(props.items);
  return <InvoiceItemsEditor {...props} items={items} onChange={props.onChange ? next => {
    setItems(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceItemsEditor",
  component: InvoiceItemsEditor,
  tags: ["!dev"],
  args: {
    items: fixture.items,
    canEdit: true,
    onChange: fn(),
    catalog: { search: searchFixtures, canViewPrices: true },
  },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-4xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p><Story />
  </main>],
  render: args => <ItemsPreview {...args} />,
} satisfies Meta<typeof InvoiceItemsEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("$1,000.00")).toBeVisible();
    const first = within(canvas.getByRole("group", { name: shared.line(1) }));
    fireEvent.change(first.getByRole("textbox", { name: shared.quantity }), { target: { value: "2" } });
    await expect(first.getByRole("group", { name: shared.amount })).toHaveTextContent("$170.00");
    await expect(canvas.getByText("$490.00")).toBeVisible();
    await expect(args.onChange).toHaveBeenCalledWith([{ ...fixture.items[0], quantity: "2" }, fixture.items[1]]);
  },
};

export const AddAndRemove: Story = {
  args: { items: [] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.emptyHint)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: shared.add }));
    const line = within(canvas.getByRole("group", { name: shared.line(1) }));
    await expect(line.getByRole("textbox", { name: shared.descriptionLabel })).toHaveFocus();
    await expect(args.onChange).toHaveBeenCalledWith([expect.objectContaining({ quantity: "1", unitPrice: "", included: false })]);
    await userEvent.click(canvas.getByRole("button", { name: shared.action(shared.remove, shared.line(1)) }));
    await expect(canvas.getByRole("button", { name: shared.add })).toHaveFocus();
    await expect(canvas.getByText(shared.empty)).toBeVisible();
  },
};

export const IncludedAtNoCharge: Story = {
  args: { items: [fixture.items[0]] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: shared.included }));
    await expect(canvas.getByRole("textbox", { name: shared.unitPrice })).toHaveValue("0.00");
    await userEvent.click(canvas.getByRole("checkbox", { name: shared.included }));
    await expect(canvas.getByText(shared.errors["zero-price"])).toBeVisible();
  },
};

export const Rounding: Story = {
  args: { items: [{ ...fixture.items[0], quantity: "1.005", unitPrice: "1.00" }] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByText("$1.01")).toHaveLength(2);
  },
};

export const InvalidLine: Story = {
  args: { items: [{ ...fixture.items[0], quantity: "1.0001", unitPrice: "-1" }], showErrors: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("textbox", { name: shared.quantity })).toHaveAccessibleDescription(shared.errors.quantity);
    await expect(canvas.getByRole("textbox", { name: shared.unitPrice })).toBeInvalid();
    await expect(canvas.getByText(shared.unavailable)).toBeVisible();
  },
};

export const FromMaterials: Story = {
  args: { items: [] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: shared.addMaterial }));
    await expect(canvas.getByText(c.catalogHint)).toBeVisible();
    const search = canvas.getByRole("combobox", { name: pickerCopy.label });
    await userEvent.click(search);
    fireEvent.change(search, { target: { value: pickerOptions[1].sku } });
    await userEvent.click(await canvas.findByRole("option", { name: new RegExp(pickerOptions[1].name) }, { timeout: 10000 }));
    await expect(canvas.getByRole("textbox", { name: shared.unitPrice })).toHaveValue("5.20");
    await expect(canvas.getByText(c.catalogSnapshot)).toBeVisible();
    await expect(args.onChange).toHaveBeenCalledWith([expect.objectContaining({ description: pickerOptions[1].name, unitPrice: "5.20" })]);
  },
};

export const MaterialsWithoutPrices: Story = {
  args: { items: [], catalog: { search: async () => pickerOptions.map(item => ({ ...item, priceCents: null })), canViewPrices: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: shared.addMaterial }));
    await userEvent.click(canvas.getByRole("combobox", { name: pickerCopy.label }));
    await expect(canvas.getByText(c.catalogNoPrices)).toBeVisible();
    await userEvent.click(await canvas.findByRole("option", { name: new RegExp(pickerOptions[0].name) }, { timeout: 10000 }));
    await expect(canvas.getByRole("textbox", { name: shared.unitPrice })).toHaveValue("");
    await expect(canvas.getByText(shared.catalogMissingPrice)).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.locked)).toBeVisible();
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    for (const input of canvas.getAllByRole("textbox")) await expect(input).toBeDisabled();
    for (const button of canvas.getAllByRole("button")) await expect(button).toBeDisabled();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};
