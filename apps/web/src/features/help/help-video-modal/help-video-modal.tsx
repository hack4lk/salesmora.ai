'use client';

import { useId } from 'react';
import Dialog from '@mui/material/Dialog';
import { CloseOutlined } from '@salesmora/ui';
import type { HelpVideo } from '../help-video-gallery/help-video-gallery';
import { helpVideoModalData as copy } from './help-video-modal.data';

export interface HelpVideoModalProps {
  video: HelpVideo | null;
  onClose: () => void;
}

export function HelpVideoModal({ video, onClose }: HelpVideoModalProps) {
  const id = useId();
  return <Dialog open={video !== null} onClose={onClose} fullWidth maxWidth="lg" scroll="paper"
    slotProps={{
      backdrop: { className: 'bg-ink/50' },
      paper: {
        'aria-labelledby': `${id}-title`,
        'aria-describedby': `${id}-description`,
        className: 'm-3 min-w-0 rounded-2xl border border-assistant-border bg-assistant-surface text-assistant-foreground sm:m-8',
      },
    }}>
    {video && <div className="min-w-0 p-4 sm:p-6">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="m-0 text-xl font-semibold wrap-anywhere">{video.title}</h2>
          <p id={`${id}-description`} className="mb-0 mt-2 text-sm leading-6 text-assistant-muted wrap-anywhere">{video.description}</p>
        </div>
        <button type="button" autoFocus aria-label={copy.close} onClick={onClose}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-assistant-border text-assistant-accent hover:bg-assistant-header focus-visible:focus-ring focus-visible:outline-assistant-accent">
          <CloseOutlined aria-hidden="true" />
        </button>
      </header>
      {video.youtubeVideoId
        ? <iframe key={video.youtubeVideoId} title={video.title}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeVideoId)}?rel=0`}
          allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="block aspect-video w-full rounded-xl border-0 bg-assistant-user" />
        : <div className="grid aspect-video place-items-center rounded-xl border border-assistant-border bg-assistant-user p-6">
          <p className="m-0 max-w-reading text-center text-sm leading-6 text-assistant-muted">{copy.placeholder}</p>
        </div>}
    </div>}
  </Dialog>;
}
