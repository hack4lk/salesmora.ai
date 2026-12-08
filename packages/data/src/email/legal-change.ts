import { z } from 'zod';
import { emailBrandData as brand } from './email-brand.data';

const noticeSchema = z.strictObject({
  changeId: z.uuid(),
  termsDocumentId: z.uuid().optional(),
  privacyDocumentId: z.uuid().optional(),
  effectiveAt: z.date(),
  mode: z.enum(['normal', 'urgent']),
}).refine(value => value.termsDocumentId || value.privacyDocumentId, 'A notice must include a changed document');

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

export function renderLegalChangeEmail(input: z.input<typeof noticeSchema>, baseURL: string, logoSrc?: string) {
  const notice = noticeSchema.parse(input);
  const origin = new URL(baseURL);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  if (origin.username || origin.password || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && local))) {
    throw Error('Legal notice links require a secure app origin.');
  }
  const logo = logoSrc ?? new URL('/branding/salesmora-email-logo.png', origin.origin).href;
  const path = `/legal-changes/${notice.changeId}/documents/`;
  const links = [
    ...(notice.termsDocumentId ? [['Updated Terms of Service', new URL(path + notice.termsDocumentId, origin.origin).href]] : []),
    ...(notice.privacyDocumentId ? [['Updated Privacy Policy', new URL(path + notice.privacyDocumentId, origin.origin).href]] : []),
  ];
  const date = `${new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(notice.effectiveAt)} UTC`;
  const subject = 'SalesMora.ai: Legal document changes';
  const introduction = notice.mode === 'urgent'
    ? 'We are notifying you of an urgent legal or security update to our documents.'
    : 'We are notifying you of a published change to our legal documents.';
  const timing = `The change was scheduled to take effect no earlier than ${date}. Its timing or status may change.`;
  const next = 'Use the links below to review the published documents and their current status.';
  const text = ['SalesMora.ai', introduction, timing, next,
    ...links.map(([label, url]) => `${label}: ${url}`)].join('\n\n');
  const htmlLinks = links.map(([label, url]) => `<p><a href="${escapeHtml(url)}" style="color:${brand.primary};overflow-wrap:anywhere">${escapeHtml(label)}</a></p>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:${brand.canvas};color:${brand.ink};font-family:${brand.font};line-height:1.5">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:${brand.contentWidth}px;background:${brand.paper};border:1px solid ${brand.line};border-radius:16px"><tr><td style="padding:24px">
<img src="${escapeHtml(logo)}" alt="SalesMora.ai" width="${brand.logoWidth}" height="${brand.logoHeight}" style="display:block;width:${brand.logoWidth}px;max-width:100%;height:auto;margin:0 0 24px">
<h1 style="font-size:28px;line-height:1.2">${subject}</h1>
<p>${escapeHtml(introduction)}</p><p>${escapeHtml(timing)}</p><p>${escapeHtml(next)}</p>${htmlLinks}
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
