import type { Metadata } from 'next';

const origin = 'https://salesmora.ai';
const image = {
  url: `${origin}/public-site/home-team-office.png`,
  width: 491,
  height: 204,
  alt: 'Illustration of a home-service team reviewing work together',
};

function publicMetadata(title: string, description: string, path: '/' | '/terms' | '/privacy' | '/login' | '/register', robots?: Metadata['robots']): Metadata {
  const url = `${origin}${path}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(robots ? { robots } : {}),
    openGraph: { type: 'website', siteName: 'SalesMora.ai', title, description, url, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [{ url: image.url, alt: image.alt }] },
  };
}

export const publicPageMetadata = {
  home: publicMetadata(
    'SalesMora.ai | Your AI Office Teammate',
    'Capture leads, track jobs, and keep your team moving with SalesMora, your AI office teammate for service businesses.',
    '/',
  ),
  terms: publicMetadata(
    'Terms of Service — SalesMora.ai',
    'Read the terms governing use of SalesMora, including accounts, subscriptions, customer data, and service responsibilities.',
    '/terms',
    { index: false, follow: true },
  ),
  privacy: publicMetadata(
    'Privacy Policy — SalesMora.ai',
    'Learn how SalesMora handles personal information, customer data, service providers, privacy requests, and retention.',
    '/privacy',
    { index: false, follow: true },
  ),
  login: publicMetadata(
    'Sign in — SalesMora.ai',
    'Sign in to your SalesMora account to manage your business and work with your AI office teammate.',
    '/login',
    { index: false, follow: false },
  ),
  register: publicMetadata(
    'Create your account — SalesMora.ai',
    'Create a SalesMora account to capture leads, track jobs, and coordinate your team with AI-assisted workflows.',
    '/register',
    { index: false, follow: false },
  ),
} satisfies Record<string, Metadata>;
