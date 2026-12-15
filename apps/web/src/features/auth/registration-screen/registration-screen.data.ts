import { publicSiteLinks } from '../../public-site/public-site-links';

export const registrationScreenData = {
  documentTitle: 'Create your account — SalesMora.ai',
  title: 'Create your account',
  description: 'Start a workspace for your business. You’ll add your business details next.',
  previewNotice: 'Storybook preview: submissions are mocked. No accounts are created.',
  sandboxNotice: 'Sandbox registration · Draft monthly prices in USD · Test payments only',
  liveNotice: 'Monthly workspace plans in USD. Review your payment details before purchase.',
  accountNotice: 'Create your account, then set up a workspace for your business.',
  successTitle: 'Account created',
  successMessage: 'Your account is ready. Opening account setup…',
  errors: {
    unavailable: 'We could not create your account. Check your details or try signing in if you already registered.',
    unavailableCurrentDocuments: 'We could not create your account. Check your details, sign in if you already registered, or refresh this page to review the current documents.',
    rateLimited: 'Too many registration attempts. Wait a minute and try again.',
  },
  accountPrompt: 'Already have an account?',
  signIn: 'Sign in',
  loginHref: '/login',
  footer: 'No payment details required to create your account.',
  termsHref: publicSiteLinks.terms,
  privacyHref: publicSiteLinks.privacy,
  legal: {
    notice: 'The Terms of Service and Privacy Policy take effect December 8, 2026.',
    currentNotice: 'Review the current Terms of Service and Privacy Policy before creating an account.',
  },
  stories: { serverError: 'Registration is temporarily unavailable. Please try again.' },
} as const;
