import { emailBrandData as brand } from "./email-brand.data";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
);

type DocumentEmail = {
  subject: string;
  logoSrc: string;
  heading: string;
  greeting: string;
  introduction: string;
  fields: readonly (readonly [string, string])[];
  url: string;
  action: string;
  reply: string;
  privacy: string;
  boundary?: string;
  fallback: string;
  attribution: string;
  learnMore: string;
  learnMoreURL: string;
  payment?: { url: string; action: string; link: string };
};

/** Shared email-client layout for customer estimates, change orders, and invoices. */
export function renderDocumentEmailHtml(input: DocumentEmail) {
  const { payment, fields } = input;
  const url = escapeHtml(input.url);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;background:${brand.canvas};color:${brand.ink};font-family:${brand.font};line-height:1.5">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:${brand.contentWidth}px;background:${brand.paper};border:1px solid ${brand.line};border-radius:16px"><tr><td style="padding:24px">
<img src="${escapeHtml(input.logoSrc)}" alt="SalesMora.ai" width="${brand.logoWidth}" height="${brand.logoHeight}" style="display:block;max-width:100%;height:auto;margin:0 0 24px">
<h1 style="margin:0 0 16px;font-size:28px">${escapeHtml(input.heading)}</h1><p>${escapeHtml(input.greeting)}</p><p>${escapeHtml(input.introduction)}</p>
${fields.map(([label, value]) => `<p style="margin:16px 0 4px;color:${brand.muted};font-size:14px">${escapeHtml(label)}</p><p style="margin:0;font-weight:bold;overflow-wrap:anywhere">${escapeHtml(value)}</p>`).join("")}
${payment ? `<div style="margin:24px 0;padding:16px;border:1px solid ${brand.line};border-radius:8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed"><tr><td width="116" style="vertical-align:middle;padding-right:16px;box-sizing:border-box"><a href="${escapeHtml(payment.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" style="display:inline-block;padding:12px 16px;background:${brand.primary};color:${brand.paper};border-radius:8px;text-decoration:none;font-weight:bold;white-space:nowrap">${escapeHtml(payment.action)}</a></td><td style="vertical-align:middle;font-size:14px;overflow-wrap:anywhere;word-break:break-all">${escapeHtml(payment.link)}: <a href="${escapeHtml(payment.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" style="color:${brand.primary}">${escapeHtml(payment.url)}</a></td></tr></table></div>` : ""}
<p style="margin:24px 0"><a href="${url}" style="display:inline-block;padding:12px 24px;background:${brand.primary};color:${brand.paper};border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(input.action)}</a></p>
<p>${escapeHtml(input.reply)}</p><p style="color:${brand.muted};font-size:14px">${escapeHtml(input.privacy)}</p>${input.boundary ? `<p style="color:${brand.muted};font-size:14px">${escapeHtml(input.boundary)}</p>` : ""}
<hr style="border:0;border-top:1px solid ${brand.line}"><p style="font-size:14px">${escapeHtml(input.fallback)}</p><p style="overflow-wrap:anywhere;word-break:break-all;font-size:14px"><a href="${url}" style="color:${brand.primary}">${url}</a></p>
<p style="margin:24px 0 0;border-top:1px solid ${brand.line};padding-top:16px;color:${brand.muted};font-size:12px">${escapeHtml(input.attribution)} <a href="${escapeHtml(input.learnMoreURL)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" style="color:${brand.primary}">${escapeHtml(input.learnMore)}</a></p>
</td></tr></table></td></tr></table></body></html>`;
}
