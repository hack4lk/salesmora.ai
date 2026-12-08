import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { JobFileUploadDialog } from './job-file-upload-dialog';

const meta = {
  title: 'Jobs/JobFileUploadDialog',
  component: JobFileUploadDialog,
  parameters: {
    layout: 'centered',
  },
  args: {
    isOpen: true,
    workspaceId: 'workspace-123',
    jobId: 'job-456',
    category: 'before',
    onClose: fn(),
    onUploadComplete: fn(),
  },
} satisfies Meta<typeof JobFileUploadDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Before: Story = {
  args: {
    category: 'before',
  },
};

export const After: Story = {
  args: {
    category: 'after',
  },
};

export const OtherFiles: Story = {
  args: {
    category: 'other',
  },
};

export const Closed: Story = {
  args: {
    isOpen: false,
  },
};

export const StorageQuota: Story = {
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ error: 'Workspace storage quota exceeded. Remove files or ask the owner to upgrade.' }, { status: 413 });
    return () => { globalThis.fetch = original; };
  },
  play: async ({ canvasElement, args }) => {
    const input = canvasElement.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('File input not found.');
    await userEvent.upload(input, new File(['image'], 'photo.jpg', { type: 'image/jpeg' }));
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Upload' }));
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Workspace storage quota exceeded');
    await expect(args.onUploadComplete).not.toHaveBeenCalled();
  },
};

export const UploadSucceeds: Story = {
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ fileId: 'file-123', name: 'photo.jpg' }, { status: 201 });
    return () => { globalThis.fetch = original; };
  },
  play: async ({ canvasElement, args }) => {
    const input = canvasElement.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('File input not found.');
    await userEvent.upload(input, new File(['image'], 'photo.jpg', { type: 'image/jpeg' }));
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Upload' }));
    await expect(args.onUploadComplete).toHaveBeenCalledOnce();
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
