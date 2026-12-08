import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkOrderPhotos } from './work-order-photos';

describe('work-order file upload capability', () => {
  const props = {
    status: 'issued' as const, photos: [], workspaceId: 'workspace', workOrderId: 'order',
    capabilities: { update: true, progress: true }, onPhotosChange: () => {},
  };

  it('hides upload actions when the file authorization denies them', () => {
    const markup = renderToStaticMarkup(createElement(WorkOrderPhotos, { ...props, canUpload: false }));
    expect(markup).not.toContain('Add before photo');
    expect(markup).not.toContain('Add file');
  });

  it('shows upload actions when the file authorization permits them', () => {
    const markup = renderToStaticMarkup(createElement(WorkOrderPhotos, { ...props, canUpload: true }));
    expect(markup).toContain('Add before photo');
  });

  it('loads private thumbnails directly without the image optimizer', () => {
    const url = '/api/work-orders/order/files/file/thumbnail?workspace=workspace';
    const photos = [{ id: 'file', name: 'photo.jpg', kind: 'image' as const, category: 'before' as const,
      caption: '', uploader: 'User', uploadedAt: '2026-10-19T15:00:00Z', state: 'ready' as const,
      thumbnailUrl: url, canRemove: false }];
    const markup = renderToStaticMarkup(createElement(WorkOrderPhotos, { ...props, photos }));
    expect(markup).toContain(`src="${url}"`);
    expect(markup).not.toContain('/_next/image');
  });
});
