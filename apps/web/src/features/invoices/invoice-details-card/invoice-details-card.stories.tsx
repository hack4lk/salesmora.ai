import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { InvoiceDetailsCard, type InvoiceDetailsCardProps } from "./invoice-details-card";
import { invoiceDetailsCardData as c, invoiceDetailsCardStoryData as fixture } from "./invoice-details-card.data";

function DetailsPreview(props: InvoiceDetailsCardProps) {
  const [value, setValue] = useState(props.value);
  return <InvoiceDetailsCard {...props} value={value} onChange={next => {
    setValue(next);
    props.onChange?.(next);
  }} />;
}

const meta = {
  title: "Invoices/InvoiceDetailsCard",
  component: InvoiceDetailsCard,
  tags: ["!dev"],
  args: {
    value: fixture.value,
    number: null,
    members: fixture.members,
    canEdit: true,
    canAssignOwner: true,
    onChange: fn(),
  },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p>
    <Story />
  </main>],
  render: args => <DetailsPreview {...args} />,
} satisfies Meta<typeof InvoiceDetailsCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NewInvoice: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.generatedNumber)).toBeVisible();
    await expect(canvas.queryByRole("textbox", { name: c.number })).not.toBeInTheDocument();
    fireEvent.change(canvas.getByRole("textbox", { name: /^Invoice name/ }), { target: { value: fixture.updatedName } });
    await expect(args.onChange).toHaveBeenCalledWith({ ...fixture.value, name: fixture.updatedName });
  },
};

export const ExistingNumber: Story = {
  args: { number: fixture.number },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(fixture.number)).toBeVisible();
    await expect(canvas.queryByText(c.revision)).not.toBeInTheDocument();
  },
};

export const ChangePreparer: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.selectOptions(within(canvasElement).getByRole("combobox", { name: c.owner }), fixture.members[1].id);
    await expect(args.onChange).toHaveBeenCalledWith({ ...fixture.value, ownerId: fixture.members[1].id });
  },
};

export const CannotAssignPreparer: Story = {
  args: { canAssignOwner: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("combobox")).not.toBeInTheDocument();
    await expect(canvas.getByText(fixture.members[0].name)).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByText(fixture.value.name)).toBeVisible();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    for (const input of canvas.getAllByRole("textbox")) await expect(input).toBeDisabled();
    await expect(canvas.getByRole("combobox")).toBeDisabled();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const ValidationFeedback: Story = {
  args: { errors: { name: fixture.error } },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: /^Invoice name/ });
    await expect(input).toBeInvalid();
    await expect(input).toHaveAccessibleDescription(fixture.error);
  },
};
