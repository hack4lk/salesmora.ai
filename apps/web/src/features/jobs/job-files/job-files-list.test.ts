import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { JobFilesList } from './job-files-list';

it('loads private job thumbnails directly without the image optimizer', () => {
  const url = '/api/jobs/job/files/file/thumbnail?workspace=workspace';
  const markup = renderToStaticMarkup(createElement(JobFilesList, {
    jobId: 'job', workspaceId: 'workspace',
    initialFiles: [{ id: 'file', name: 'photo.jpg', kind: 'image', category: 'before', caption: '',
      uploader: 'User', uploadedAt: '2026-10-19T15:00:00Z', state: 'ready', thumbnailUrl: url, canRemove: false }],
  }));
  expect(markup).toContain(`src="${url}"`);
  expect(markup).not.toContain('/_next/image');
});
