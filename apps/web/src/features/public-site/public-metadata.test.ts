import { describe, expect, it } from 'vitest';
import { publicPageMetadata } from './public-metadata';

describe('public page metadata', () => {
  it.each([
    ['home', '/'], ['terms', '/terms'], ['privacy', '/privacy'],
    ['login', '/login'], ['register', '/register'],
  ] as const)('uses the production URL and matching social metadata for %s', (page, path) => {
    const metadata = publicPageMetadata[page];
    expect(metadata.alternates?.canonical).toBe(`https://salesmora.ai${path}`);
    expect(metadata.description).toBeTruthy();
    expect(metadata.openGraph).toMatchObject({
      url: `https://salesmora.ai${path}`, title: metadata.title, description: metadata.description,
      images: [{ url: 'https://salesmora.ai/public-site/home-team-office.png', width: 491, height: 204 }],
    });
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image', title: metadata.title, description: metadata.description });
  });
  it('keeps legal and authentication pages out of search indexes', () => {
    expect(publicPageMetadata.terms.robots).toMatchObject({ index: false, follow: true });
    expect(publicPageMetadata.privacy.robots).toMatchObject({ index: false, follow: true });
    expect(publicPageMetadata.login.robots).toMatchObject({ index: false, follow: false });
    expect(publicPageMetadata.register.robots).toMatchObject({ index: false, follow: false });
  });
});
