'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { featureGuideData as copy } from './feature-guide.data';
import styles from './feature-guide.module.css';

export interface FeatureGuideSlide {
  id: string;
  section: string;
  title: string;
  description: string;
  /** A static screenshot or preview, with accessible alternative text when needed. */
  screenshot: ReactNode;
  caption?: string;
  callout?: { title: string; description: string };
}

export interface FeatureGuideProps {
  open: boolean;
  /** Slides resolved for the current workspace and viewer, in their viewing order. */
  slides: readonly FeatureGuideSlide[];
  onClose: (outcome: 'dismissed' | 'finished') => void;
}

export function FeatureGuide({ open, slides, onClose }: FeatureGuideProps) {
  return open && slides.length > 0 ? <GuideDialog slides={slides} onClose={onClose} /> : null;
}

function GuideDialog({ slides, onClose }: Omit<FeatureGuideProps, 'open'>) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [position, setPosition] = useState(0);
  const index = Math.min(position, slides.length - 1);
  const slide = slides[index];
  const atEnd = index === slides.length - 1;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (content.current) content.current.scrollTop = 0;
  }, [slide.id]);

  function close(outcome: Parameters<FeatureGuideProps['onClose']>[0]) {
    dialog.current?.close();
    onClose(outcome);
  }

  function advance() {
    if (atEnd) close('finished');
    else setPosition(index + 1);
  }

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} className={styles.dialog}
      onCancel={event => { event.preventDefault(); close('dismissed'); }}>
      <header className={styles.header}>
        <h2 id={`${id}-title`}>{copy.title}</h2>
        <button type="button" className={styles.close} onClick={() => close('dismissed')} aria-label={copy.close}>×</button>
      </header>
      <div className={styles.progress} aria-hidden="true">
        <span style={{ width: `${(index + 1) / slides.length * 100}%` }} />
      </div>
      <div className={styles.content} ref={content}>
        <div className={styles.heading}>
          <p>{slide.section}</p>
          <h3 ref={heading} tabIndex={-1}>{slide.title}</h3>
        </div>
        <div className={styles.copy}>
          <p className={styles.description}>{slide.description}</p>
          {slide.callout && (
            <div className={styles.callout}>
              <strong>{slide.callout.title}</strong>
              <p>{slide.callout.description}</p>
            </div>
          )}
        </div>
        <figure className={styles.screenshot}>
          <div className={styles.visual}>{slide.screenshot}</div>
          {slide.caption && <figcaption>{slide.caption}</figcaption>}
        </figure>
      </div>
      <footer className={styles.footer}>
        <button type="button" className={styles.dismiss} onClick={() => close('dismissed')}>{copy.dismiss}</button>
        <p className={styles.counter} role="status">{copy.progress(index + 1, slides.length)}</p>
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={index === 0} onClick={() => setPosition(index - 1)}>
            <span aria-hidden="true">←</span> {copy.back}
          </button>
          <button type="button" className={`${styles.button} ${styles.primary}`} onClick={advance}>
            {atEnd ? copy.finish : copy.next} <span aria-hidden="true">{atEnd ? '✓' : '→'}</span>
          </button>
        </div>
      </footer>
    </dialog>
  );
}
