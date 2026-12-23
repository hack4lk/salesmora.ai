import 'server-only';
import { randomUUID } from 'node:crypto';
import { safelyDeliverOwnerInvitations } from '../invitations/store';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { workspaceBillingEnabled } from '@salesmora/data';
import { createAuthPool } from '@salesmora/data';
import {
  adminEmailVerificationSignatureHeaders,
  verifyAdminEmailVerificationRequest,
} from '@salesmora/data/admin-email-verification-signature';
import { registrationSchema, registrationPolicy } from '@salesmora/contracts';
import { sendVerificationEmail } from '../email/send-verification';
import { sendPasswordResetEmail } from '../email/send-password-reset';
import { verifyEmailDelivery } from '../email/transport';

function requiredEnv(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`Missing ${key}. Run pnpm db:setup before starting the app.`);
  return value;
}

const databaseURL = requiredEnv('DATABASE_URL');
const secret = requiredEnv('BETTER_AUTH_SECRET');
if (secret.length < 32) throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters.');
const baseURL = requiredEnv('BETTER_AUTH_URL');
const termsVersion = requiredEnv('TERMS_VERSION');

// Keep the pool stable across Next.js development hot reloads.
const globalAuth = globalThis as typeof globalThis & { salesmoraAuthPool?: ReturnType<typeof createAuthPool> };
const pool = globalAuth.salesmoraAuthPool ?? createAuthPool(databaseURL);
if (process.env.NODE_ENV !== 'production') globalAuth.salesmoraAuthPool = pool;

export { pool as authPool };

export const auth = betterAuth({
  appName: 'SalesMora.ai',
  baseURL,
  secret,
  database: pool,
  trustedOrigins: [new URL(baseURL).origin],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: registrationPolicy.passwordMinimum,
    maxPasswordLength: registrationPolicy.passwordMaximum,
    resetPasswordTokenExpiresIn: 30 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => sendPasswordResetEmail(user.email, url, baseURL),
  },
  emailVerification: {
    sendOnSignUp: true,
    afterEmailVerification: async (user) => { await safelyDeliverOwnerInvitations(user.id); },
    sendOnSignIn: false,
    expiresIn: 60 * 60,
    autoSignInAfterVerification: false,
    sendVerificationEmail: async ({ user, url }, request) => {
      try { await sendVerificationEmail(user.email, url, baseURL); }
      catch {
        // Registration must retain a usable session even if email is unavailable.
        // An explicit resend must report failure instead of claiming delivery.
        if (new URL(request?.url ?? baseURL).pathname.endsWith('/send-verification-email')) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'Email delivery is temporarily unavailable.' });
        }
        console.error('Verification email delivery failed. Check the configured email service.');
      }
    },
  },
  user: {
    modelName: 'users',
    additionalFields: {
      registrationPlan: { type: 'string', required: true, input: true, defaultValue: 'free' },
      termsVersion: { type: 'string', required: true, input: false, defaultValue: termsVersion },
      termsAcceptedAt: { type: 'date', required: true, input: false, defaultValue: () => new Date() },
      signupTermsDocumentId: { type: 'string', required: false, input: false, returned: false },
      signupPrivacyDocumentId: { type: 'string', required: false, input: false, returned: false },
      onboardingStatus: { type: 'string', required: true, input: false, defaultValue: 'pending' },
    },
  },
  session: { modelName: 'sessions', expiresIn: 60 * 60 * 24 * 7, cookieCache: { enabled: false } },
  account: { modelName: 'accounts' },
  verification: { modelName: 'verifications', storeIdentifier: 'hashed' },
  rateLimit: {
    enabled: true,
    storage: 'database',
    modelName: 'rateLimits',
    customRules: {
      '/sign-up/email': { window: 60, max: 5 },
      '/request-password-reset': { window: 60, max: 3 },
      '/reset-password': { window: 60, max: 5 },
      '/send-verification-email': { window: 60, max: 1 },
      '/verify-email': { window: 60, max: 20 },
    },
  },
  // Local requests share a bucket. Do not trust caller-supplied proxy headers.
  // Configure a verified deployment proxy before public hosting.
  advanced: { ipAddress: { ipAddressHeaders: [] }, crossSubDomainCookies: { enabled: false } },
  logger: { level: 'error' },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === '/send-verification-email') {
        if (ctx.request?.headers.get('origin') !== new URL(baseURL).origin) throw new APIError('FORBIDDEN', { message: 'Invalid origin.' });
        const email = typeof ctx.body?.email === 'string' ? ctx.body.email.trim().toLowerCase() : undefined;
        const callbackURL = new URL('/verify-email', baseURL).href;
        const adminRequest = email && ctx.body?.callbackURL === callbackURL &&
          verifyAdminEmailVerificationRequest(
            process.env.ADMIN_EMAIL_VERIFICATION_SECRET,
            ctx.request.headers,
            email,
            callbackURL,
          );
        if (adminRequest) {
          const nonce = ctx.request?.headers.get(adminEmailVerificationSignatureHeaders.nonce);
          if (!nonce) throw new APIError('UNAUTHORIZED', { message: 'Invalid admin verification-email request.' });
          const now = Date.now();
          await pool.query('DELETE FROM "rateLimits" WHERE "key" LIKE $1 AND "lastRequest" < $2',
            ['admin-email-verification:%', now - 120_000]);
          const consumed = await pool.query(
            'INSERT INTO "rateLimits" ("id", "key", "count", "lastRequest") VALUES ($1, $2, 1, $3) ON CONFLICT ("key") DO NOTHING RETURNING "key"',
            [randomUUID(), `admin-email-verification:${nonce}`, now],
          );
          if (consumed.rowCount !== 1) {
            throw new APIError('UNAUTHORIZED', { message: 'This admin verification-email request was already used.' });
          }
          return { context: { ...ctx, body: { email, callbackURL } } };
        }
        const session = await getSessionFromCtx(ctx);
        if (!session) throw new APIError('UNAUTHORIZED', { message: 'Sign in to resend verification.' });
        if (email && email !== session.user.email.trim().toLowerCase()) {
          throw new APIError('FORBIDDEN', { message: 'Invalid recipient.' });
        }
        return { context: { ...ctx, body: { email: session.user.email, callbackURL } } };
      }
      if (ctx.path === '/request-password-reset' || ctx.path === '/reset-password') {
        const origin = ctx.request?.headers.get('origin');
        if (origin && origin !== new URL(baseURL).origin) throw new APIError('FORBIDDEN', { message: 'Invalid origin.' });
      }
      if (ctx.path === '/request-password-reset') {
        // Check delivery availability equally for known and unknown accounts.
        try { await verifyEmailDelivery(baseURL); }
        catch { throw new APIError('SERVICE_UNAVAILABLE', { message: 'Email delivery is temporarily unavailable.' }); }
        return { context: { ...ctx, body: {
          email: typeof ctx.body?.email === 'string' ? ctx.body.email.trim().toLowerCase() : ctx.body?.email,
          redirectTo: new URL('/reset-password', baseURL).href,
        } } };
      }
      if (ctx.path !== '/sign-up/email') return;
      const result = registrationSchema.safeParse(ctx.body);
      if (!result.success) throw new APIError('BAD_REQUEST', { message: 'Check your registration details and accept the terms.' });
      const { name, email, password, plan: requestedPlan, documents } = result.data;
      const billingEnabled = workspaceBillingEnabled();
      if (requestedPlan && requestedPlan !== 'free' && !billingEnabled) throw new APIError('BAD_REQUEST', { message: 'Paid registration is unavailable.' });
      const paidPlan = requestedPlan && requestedPlan !== 'free' ? requestedPlan : 'starter';
      const plan = billingEnabled ? paidPlan : 'free';
      return { context: { ...ctx, body: { name, email, password, registrationPlan: plan, documents } } };
    }),
  },
  databaseHooks: {
    session: { create: { before: async (session) => {
      const result = await pool.query('SELECT "deletionRequestedAt", "suspendedAt" FROM users WHERE id = $1', [session.userId]);
      const user = result.rows[0];
      if (user?.deletionRequestedAt) return false;
      // Runs only after the password is verified, so the 423 does not reveal which emails exist.
      if (user?.suspendedAt) throw new APIError('LOCKED', { message: 'This account is unavailable. Contact support.' });
      return { data: session };
    } } },
    user: { create: { before: async (user, ctx) => {
      const documents = ctx?.path === '/sign-up/email'
        ? registrationSchema.shape.documents.parse(ctx.body?.documents)
        : undefined;
      return { data: {
        ...user, termsVersion, termsAcceptedAt: new Date(), onboardingStatus: 'pending',
        ...(documents ? { signupTermsDocumentId: documents.termsDocumentId, signupPrivacyDocumentId: documents.privacyDocumentId } : {}),
      } };
    } } },
  },
  plugins: [nextCookies()],
});
