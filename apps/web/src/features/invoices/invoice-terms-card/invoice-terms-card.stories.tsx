import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { InvoiceTermsCard, type InvoiceTermsCardProps } from "./invoice-terms-card";
import { invoiceTermsCardData as c, invoiceTermsCardStoryData as fixture } from "./invoice-terms-card.data";

function TermsPreview(props: InvoiceTermsCardProps) {
  const [value, setValue] = useState(props.value);
  return <InvoiceTermsCard {...props} value={value} onChange={props.onChange ? next => {
    setValue(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceTermsCard",
  component: InvoiceTermsCard,
  tags: ["!dev"],
  args: { value: fixture.value, canEdit: true, onChange: fn() },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p><Story />
  </main>],
  render: args => <TermsPreview {...args} />,
} satisfies Meta<typeof InvoiceTermsCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText(c.issueDate)).toHaveValue("");
    await expect(canvas.getByLabelText(c.dueDate)).toHaveValue("");
    await expect(canvas.queryByText("Deposit type")).not.toBeInTheDocument();
    const message = canvas.getByRole("textbox", { name: c.optional(c.fields.message.label) });
    await expect(message).toHaveAttribute("maxlength", String(c.fields.message.limit));
    fireEvent.change(message, { target: { value: fixture.updatedMessage } });
    await expect(args.onChange).toHaveBeenLastCalledWith({ ...fixture.value, message: fixture.updatedMessage });
  },
};

export const EditDates: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.change(canvas.getByLabelText(c.issueDate), { target: { value: fixture.issueDate } });
    fireEvent.change(canvas.getByLabelText(c.dueDate), { target: { value: fixture.dueDate } });
    await expect(args.onChange).toHaveBeenLastCalledWith({ ...fixture.value, issueDate: fixture.issueDate, dueDate: fixture.dueDate });
    await expect(canvas.getByLabelText(c.dueDate)).toHaveValue(fixture.dueDate);
  },
};

export const HostErrors: Story = {
  args: { errors: { dueDate: fixture.dateError, message: fixture.messageError } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText(c.dueDate)).toHaveAccessibleDescription(fixture.dateError);
    await expect(canvas.getByLabelText(c.dueDate)).toBeInvalid();
    await expect(canvas.getByRole("textbox", { name: c.optional(c.fields.message.label) })).toHaveAccessibleDescription(fixture.messageError);
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false, value: { ...fixture.value, issueDate: fixture.issueDate, dueDate: fixture.dueDate } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.readOnly)).toBeVisible();
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByText(fixture.issueDate)).toBeVisible();
    await expect(canvas.getByText(fixture.dueDate)).toBeVisible();
    await expect(canvas.queryByText("Deposit type")).not.toBeInTheDocument();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const ReadOnlyErrors: Story = {
  args: { canEdit: false, errors: { dueDate: fixture.dateError } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(fixture.dateError);
  },
};

export const NoChangeHandler: Story = {
  args: { onChange: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByText(c.readOnly)).toBeVisible();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    for (const input of canvas.getAllByRole("textbox")) await expect(input).toBeDisabled();
    const due = canvas.getByLabelText(c.dueDate);
    await expect(due).toBeDisabled();
    fireEvent.change(due, { target: { value: fixture.dueDate } });
    await expect(args.onChange).not.toHaveBeenCalled();
    await expect(due).toHaveValue("");
  },
};

export const KeyboardFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    const message = canvas.getByRole("textbox", { name: c.optional(c.fields.message.label) });
    await expect(message).toHaveFocus();
    const root = message.closest(".MuiOutlinedInput-root");
    await expect(root).not.toBeNull();
    if (root) {
      await expect(getComputedStyle(root).outlineWidth).toBe("3px");
      await expect(getComputedStyle(root).outlineStyle).toBe("solid");
    }
    await userEvent.tab();
    await expect(canvas.getByLabelText(c.issueDate)).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByLabelText(c.dueDate)).toHaveFocus();
  },
};
