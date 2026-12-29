import nodemailer from 'nodemailer';
import { estimateSharingAvailable, invoiceSharingAvailable } from '@salesmora/domain';

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer; contentType: string; cid: string; contentDisposition: 'inline' }[];
};

const localTransport = nodemailer.createTransport({
  host: '127.0.0.1', port: 11025, secure: false, ignoreTLS: true,
  connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
});

function emailConfiguration(baseURL: string) {
  const url = new URL(baseURL);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const provider = process.env.EMAIL_PROVIDER ?? 'mailpit';
  if (provider === 'mailpit' && local) return { provider: 'mailpit' as const, from: 'SalesMora.ai <no-reply@salesmora.test>' };
  if (provider !== 'resend' || local || url.protocol !== 'https:') throw new Error('Email transport is not configured for this app origin.');
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from || /[\r\n]/.test(from) || !/^[^<>]*<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>$/.test(from)) {
    throw new Error('Email provider credentials or sender are missing or invalid.');
  }
  return { provider: 'resend' as const, from, key };
}

/** Check configuration for every reset request, including unknown accounts. */
export async function verifyEmailDelivery(baseURL: string) {
  const config = emailConfiguration(baseURL);
  if (config.provider === 'mailpit') await localTransport.verify();
}

export async function sendEmail(message: EmailMessage, baseURL: string) {
  const config = emailConfiguration(baseURL);
  if (config.provider === 'mailpit') {
    const { idempotencyKey, ...payload } = message;
    const result = await localTransport.sendMail({ ...payload, ...(idempotencyKey ? { messageId: `<${idempotencyKey}@salesmora.test>` } : {}), from: config.from });
    if (typeof result.messageId !== 'string' || !result.messageId) throw new Error('Invalid SMTP delivery receipt.');
    return { providerMessageId: result.messageId };
  }
  // Durable assignment retries supply a stable provider idempotency key; ordinary mail callers do not retry here.
  // Never surface provider bodies, recipients, credentials or token-bearing links.
  try {
    const options = {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json', ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}) },
      body: JSON.stringify({ subject: message.subject, text: message.text, html: message.html, from: config.from, to: [message.to],
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        attachments: message.attachments?.map(attachment => ({
          filename: attachment.filename, content: attachment.content.toString('base64'),
          content_type: attachment.contentType, content_id: attachment.cid,
        })),
      }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store' as const,
    };
    const response = await fetch('https://api.resend.com/emails', options);
    if (!response.ok) throw new Error('Email provider rejected delivery.');
    const result: unknown = await response.json();
    if (!result || typeof result !== 'object' || !('id' in result) || typeof result.id !== 'string' || !result.id) throw new Error('Invalid email provider response.');
    return { providerMessageId: result.id };
  } catch {
    throw new Error('Email delivery is temporarily unavailable.');
  }
}

export function localEstimateEmailDeliveryAvailable(baseURL: string, provider = process.env.EMAIL_PROVIDER ?? 'mailpit') {
  if (!baseURL) return false;
  return provider === 'mailpit' && estimateSharingAvailable(baseURL);
}

export function estimateEmailDeliveryAvailable(baseURL: string) {
  if (!estimateSharingAvailable(baseURL, {
    environment: process.env.RAILWAY_ENVIRONMENT_NAME,
    enabled: process.env.ESTIMATE_EMAIL_ENABLED === 'true',
  })) return false;
  try { emailConfiguration(baseURL); return true; } catch { return false; }
}

export function localInvoiceEmailDeliveryAvailable(baseURL: string, provider = process.env.EMAIL_PROVIDER ?? 'mailpit') {
  if (!baseURL) return false;
  return provider === 'mailpit' && invoiceSharingAvailable(baseURL);
}

export function invoiceEmailDeliveryAvailable(baseURL: string) {
  if (!invoiceSharingAvailable(baseURL, {
    environment: process.env.RAILWAY_ENVIRONMENT_NAME,
    enabled: process.env.INVOICE_SHARING_ENABLED === 'true',
  }) || process.env.INVOICE_EMAIL_ENABLED !== 'true') return false;
  try { emailConfiguration(baseURL); return true; } catch { return false; }
}

async function sendLocalIdempotentEmail(
  message: EmailMessage,
  baseURL: string,
  available: (origin: string) => boolean,
  validKey: RegExp,
  label: string,
) {
  if (!available(baseURL) || !message.idempotencyKey || !validKey.test(message.idempotencyKey)) {
    throw new Error(`${label} email delivery requires local Mailpit and a stable delivery key.`);
  }
  const messageId = `${message.idempotencyKey}@salesmora.test`;
  const url = new URL('http://127.0.0.1:18025/api/v1/search');
  url.searchParams.set('query', `message-id:${messageId}`);
  try {
    const options = { cache: 'no-store' as const, signal: AbortSignal.timeout(5000) };
    const response = await fetch(url, options);
    if (!response.ok) throw new Error('Mailpit lookup failed.');
    const result: unknown = await response.json();
    if (!result || typeof result !== 'object' || !('messages' in result) || !Array.isArray(result.messages) ||
        !('messages_count' in result) || !Number.isSafeInteger(result.messages_count) ||
        result.messages_count !== result.messages.length) {
      throw new Error('Invalid Mailpit lookup.');
    }
    for (const item of result.messages) {
      if (!item || typeof item !== 'object' || !('MessageID' in item) || typeof item.MessageID !== 'string') {
        throw new Error('Invalid Mailpit message receipt.');
      }
      if (item.MessageID.replace(/^<|>$/g, '') === messageId) return { providerMessageId: `<${messageId}>` };
    }
    if (result.messages.length) throw new Error('Ambiguous Mailpit message lookup.');
    return await sendEmail(message, baseURL);
  } catch {
    throw new Error(`Local ${label.toLowerCase()} email delivery is temporarily unavailable.`);
  }
}

const estimateDeliveryKey = /^(?:estimate|change-order)-delivery-[0-9a-f-]{36}$/;

/** Recover SMTP success after a DB rollback/crash instead of duplicating the same local delivery. */
export function sendLocalEstimateEmail(message: EmailMessage, baseURL: string) {
  return sendLocalIdempotentEmail(
    message,
    baseURL,
    localEstimateEmailDeliveryAvailable,
    estimateDeliveryKey,
    'Estimate',
  );
}

export function sendLocalInvoiceEmail(message: EmailMessage, baseURL: string) {
  return sendLocalIdempotentEmail(
    message,
    baseURL,
    localInvoiceEmailDeliveryAvailable,
    /^invoice-delivery-[0-9a-f-]{36}$/,
    'Invoice',
  );
}

/** Keep retries inside Resend's 24-hour idempotency retention, including crash recovery. */
export async function sendEstimateEmail(message: EmailMessage, baseURL: string, queuedAt: string | Date) {
  if (!estimateEmailDeliveryAvailable(baseURL) || !message.idempotencyKey ||
      !estimateDeliveryKey.test(message.idempotencyKey)) {
    throw new Error('Estimate email delivery is not configured or has no stable delivery key.');
  }
  if (localEstimateEmailDeliveryAvailable(baseURL)) return sendLocalEstimateEmail(message, baseURL);
  const age = Date.now() - new Date(queuedAt).getTime();
  if (!Number.isFinite(age) || age < 0 || age >= 23 * 60 * 60 * 1000) {
    throw new Error('Estimate delivery window expired. Review and resend the estimate.');
  }
  return sendEmail(message, baseURL);
}

export async function sendInvoiceEmail(message: EmailMessage, baseURL: string, queuedAt: string | Date) {
  if (!invoiceEmailDeliveryAvailable(baseURL) || !message.idempotencyKey ||
      !/^invoice-delivery-[0-9a-f-]{36}$/.test(message.idempotencyKey)) {
    throw new Error('Invoice email delivery is not configured or has no stable delivery key.');
  }
  if (localInvoiceEmailDeliveryAvailable(baseURL)) return sendLocalInvoiceEmail(message, baseURL);
  const age = Date.now() - new Date(queuedAt).getTime();
  if (!Number.isFinite(age) || age < 0 || age >= 23 * 60 * 60 * 1000) {
    throw new Error('Invoice delivery window expired. Review and resend the invoice.');
  }
  return sendEmail(message, baseURL);
}

/** Legal notices require Resend's idempotency, not SMTP Message-ID deduplication. */
export function assertLegalNoticeDeliveryConfigured(baseURL: string) {
  const origin = new URL(baseURL);
  if (process.env.LEGAL_NOTICE_DELIVERY_ENABLED !== 'true' || process.env.EMAIL_PROVIDER !== 'resend' ||
      origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' ||
      origin.search || origin.hash) {
    throw new Error('Legal notice delivery requires an enabled Resend transport and a secure public origin.');
  }
  emailConfiguration(origin.origin);
  return origin.origin;
}

export async function sendLegalNoticeEmail(
  message: Pick<EmailMessage, 'to' | 'subject' | 'text' | 'html'> & { idempotencyKey: string; firstAttemptAt: Date },
  baseURL: string,
) {
  const origin = assertLegalNoticeDeliveryConfigured(baseURL);
  if (!/^legal-change-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(message.idempotencyKey)) {
    throw new Error('Legal notice delivery requires a stable delivery key.');
  }
  const age = Date.now() - message.firstAttemptAt.getTime();
  if (!Number.isFinite(age) || age < 0 || age >= 23 * 60 * 60 * 1000) {
    throw new Error('Legal notice delivery window expired. Staff review is required.');
  }
  return sendEmail({
    to: message.to, subject: message.subject, text: message.text, html: message.html,
    idempotencyKey: message.idempotencyKey,
  }, origin);
}
/** Public sender metadata only; provider credentials never leave this module. */
export function configuredEmailSender(baseURL:string){try{return emailConfiguration(baseURL).from;}catch{return null;}}
