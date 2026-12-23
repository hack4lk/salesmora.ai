'use client';

import { useId } from 'react';
import Image from 'next/image';
import { helpVideoGalleryData as copy } from './help-video-gallery.data';

export interface HelpVideo {
  id: string;
  title: string;
  description: string;
  youtubeVideoId?: string;
  thumbnailSrc?: string;
}

export interface HelpVideoGalleryProps {
  videos: readonly HelpVideo[];
  onSelect: (id: string) => void;
}

export function HelpVideoGallery({ videos, onSelect }: HelpVideoGalleryProps) {
  const headingId = useId();
  return <section aria-labelledby={headingId}>
    <h2 id={headingId} className="m-0 text-heading font-semibold text-ink">{copy.title}</h2>
    <p className="mb-0 mt-2 text-base leading-6 text-muted">{copy.description}</p>
    {videos.length === 0
      ? <p className="mb-0 mt-5 rounded-xl border border-line bg-paper p-5 text-muted">{copy.empty}</p>
      : <ul className="mb-0 mt-5 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {videos.map(video => <li key={video.id} className="min-w-0">
          <button type="button" aria-label={copy.watch(video.title)} onClick={() => onSelect(video.id)}
            className="grid h-full w-full min-w-0 cursor-pointer content-start gap-3 rounded-xl border border-line bg-paper p-4 text-left hover:border-primary focus-visible:focus-ring">
            <span aria-hidden="true" className="relative grid aspect-video place-items-center overflow-hidden rounded-lg bg-[#e3f0fa]">
              {video.thumbnailSrc
                ? <Image src={video.thumbnailSrc} alt="" fill sizes="(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw" className="object-cover" />
                : <span className="absolute h-2/3 w-3/4 rounded-xl border-2 border-primary/25 bg-paper/60" />}
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid size-12 place-items-center rounded-full bg-ink/90 text-white">
                  <svg viewBox="0 0 24 24" className="size-6" fill="currentColor" focusable="false">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
              </span>
            </span>
            <span className="grid gap-1">
              <span className="font-semibold text-ink wrap-anywhere">{video.title}</span>
              <span className="text-sm leading-6 text-muted wrap-anywhere">{video.description}</span>
            </span>
          </button>
        </li>)}
      </ul>}
  </section>;
}
