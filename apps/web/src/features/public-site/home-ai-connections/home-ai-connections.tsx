'use client';

import { useState } from 'react';
import Image from 'next/image';
import useMediaQuery from '@mui/material/useMediaQuery';
import { homeAiConnectionsData as copy } from './home-ai-connections.data';
import styles from './home-ai-connections.module.css';

export interface HomeAiConnectionsProps {
  createAccountHref: string;
}

export function HomeAiConnections({ createAccountHref }: HomeAiConnectionsProps) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', { defaultMatches: true });
  const [playbackOverride, setPlaybackOverride] = useState<boolean | null>(null);
  const playing = playbackOverride ?? !reducedMotion;

  return (
    <section aria-labelledby="home-ai-connections-heading" className={styles.section}>
      <div className={styles.panel}>
        <div className={styles.content}>
          <div className={styles.introduction}>
            <p className={styles.eyebrow}><span aria-hidden="true" />{copy.eyebrow}</p>
            <h2 id="home-ai-connections-heading" className={styles.heading}>
              <span>{copy.titleFirst}</span>{' '}<span className={styles.accent}>{copy.titleSecond}</span>
            </h2>
            <div>
              <p className={styles.description}>{copy.description}</p>
              <a href={createAccountHref} className={styles.action}>
                {copy.createAccount}
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                  <path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </a>
            </div>
          </div>
          <figure className={styles.demo}>
            <div className={styles.window}>
              <div className={styles.windowHeader}>
                <div className={styles.windowBrand}>
                  <Image src="/branding/ai-connections/claude.svg" width={24} height={24} alt="" />
                  <p>{copy.previewLabel}</p>
                </div>
                <button
                  type="button"
                  className={styles.playback}
                  aria-label={playing ? copy.stopAnimation : copy.playAnimation}
                  title={playing ? copy.stopAnimation : copy.playAnimation}
                  aria-controls="home-ai-connections-demo"
                  onClick={() => setPlaybackOverride(!playing)}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
                    {playing ? <rect x="6" y="6" width="12" height="12" rx="1" /> : <path d="m8 5 11 7-11 7V5Z" />}
                  </svg>
                </button>
              </div>
              <Image
                id="home-ai-connections-demo"
                src={playing ? copy.recording : copy.poster}
                alt={copy.recordingAlt}
                width={1200}
                height={564}
                className={styles.recording}
                unoptimized
              />
            </div>
          </figure>
        </div>
        <div className={styles.footer}>
          <div className={styles.apps}>
            <p id="home-ai-connections-apps" className={styles.appsLabel}>{copy.appsLabel}</p>
            <ul aria-labelledby="home-ai-connections-apps" className={styles.appList}>
              {copy.apps.map(app => (
                <li key={app.name}>
                  <span className={styles.appIcon}><Image src={app.image} width={22} height={22} alt="" /></span>
                  {app.name}
                </li>
              ))}
            </ul>
          </div>
          <p className={styles.reassurance}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="m8.5 12 2.5 2.5 4.5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {copy.reassurance}
          </p>
        </div>
      </div>
    </section>
  );
}
