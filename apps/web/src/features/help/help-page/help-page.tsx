'use client';

import { useState } from 'react';
import { HelpAssistant, type HelpAssistantProps } from '../help-assistant/help-assistant';
import { HelpVideoGallery, type HelpVideo } from '../help-video-gallery/help-video-gallery';
import { HelpVideoModal } from '../help-video-modal/help-video-modal';
import { helpPageData as copy } from './help-page.data';

export interface HelpPageProps {
  assistant: HelpAssistantProps;
  videos: readonly HelpVideo[];
}

export function HelpPage({ assistant, videos }: HelpPageProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedVideo = videos.find(video => video.id === selectedId) ?? null;
  return <div className="grid min-w-0 gap-8">
    <header>
      <h1 className="m-0 text-heading-lg font-semibold text-ink">{copy.title}</h1>
      <p className="mb-0 mt-2 text-base leading-6 text-muted">{copy.description}</p>
    </header>
    <HelpAssistant {...assistant} />
    <HelpVideoGallery videos={videos} onSelect={setSelectedId} />
    <HelpVideoModal video={selectedVideo} onClose={() => setSelectedId(null)} />
  </div>;
}
