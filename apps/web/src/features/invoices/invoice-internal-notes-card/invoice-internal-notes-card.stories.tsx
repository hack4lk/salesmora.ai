import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { estimateInternalNotesCardData as shared } from "../../estimates/estimate-internal-notes-card/estimate-internal-notes-card.data";
import { InvoiceInternalNotesCard, type InvoiceInternalNotesCardProps } from "./invoice-internal-notes-card";
import { invoiceInternalNotesCardData as c } from "./invoice-internal-notes-card.data";

function NotesPreview(props: InvoiceInternalNotesCardProps) {
  const [value, setValue] = useState(props.value);
  return <InvoiceInternalNotesCard {...props} value={value} onChange={props.onChange ? next => {
    setValue(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceInternalNotesCard",
  component: InvoiceInternalNotesCard,
  tags: ["!dev"],
  args: { value: c.stories.value, canEdit: true, onChange: fn() },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted print:hidden">{c.stories.notice}</p><Story />
  </main>],
  render: args => <NotesPreview {...args} />,
} satisfies Meta<typeof InvoiceInternalNotesCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("textbox", { name: shared.optionalLabel });
    await expect(canvas.getByRole("region", { name: shared.title })).toHaveAccessibleDescription(shared.privacy);
    await expect(canvas.getByText(shared.badge)).toBeVisible();
    await expect(field).toHaveAttribute("maxlength", String(shared.limit));
    fireEvent.change(field, { target: { value: c.stories.updated } });
    await expect(field).toHaveValue(c.stories.updated);
    await expect(args.onChange).toHaveBeenCalledWith(c.stories.updated);
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.readOnly)).toBeVisible();
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByRole("definition").textContent).toBe(c.stories.value);
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const NoChangeHandler: Story = {
  args: { onChange: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByRole("definition").textContent).toBe(c.stories.value);
  },
};

export const EmptyReadOnly: Story = {
  args: { value: " \n ", canEdit: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("definition")).toHaveTextContent(shared.notProvided);
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const field = within(canvasElement).getByRole("textbox", { name: shared.optionalLabel });
    await expect(field).toBeDisabled();
    fireEvent.change(field, { target: { value: c.stories.updated } });
    await expect(field).toHaveValue(c.stories.value);
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const ValidationFeedback: Story = {
  args: { error: c.stories.error },
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: shared.optionalLabel });
    await expect(field).toBeInvalid();
    await expect(field).toHaveAccessibleDescription(c.stories.error);
  },
};

export const PlainText: Story = {
  args: { canEdit: false, value: c.stories.literalText },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("definition").textContent).toBe(c.stories.literalText);
    await expect(canvasElement.querySelector("script")).toBeNull();
  },
};

export const KeyboardFocus: Story = {
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: shared.optionalLabel });
    await userEvent.tab();
    await expect(field).toHaveFocus();
    const root = field.closest(".MuiOutlinedInput-root");
    await expect(root).not.toBeNull();
    if (root) {
      await expect(getComputedStyle(root).outlineWidth).toBe("3px");
      await expect(getComputedStyle(root).outlineStyle).toBe("solid");
    }
  },
};
