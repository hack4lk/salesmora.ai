import { randomBytes } from 'node:crypto';
import { analyticsTemplates } from '../../features/analytics/analytics-paths';
import { analyticsMeasurementId, analyticsOrigin } from '../../features/analytics/analytics-config';

export const dynamic = 'force-dynamic';

export function GET() {
  const nonce = randomBytes(18).toString('base64');
  const html = `<!doctype html><meta name="referrer" content="no-referrer">
<script nonce="${nonce}">
const paths = new Set(${JSON.stringify(analyticsTemplates)});
const measurementId = ${JSON.stringify(analyticsMeasurementId)};
const analyticsOrigin = ${JSON.stringify(analyticsOrigin)};
const events = new Set(['page_view', 'create_account_click', 'sign_up', 'login']);
let started = false;
window.dataLayer = [];
function gtag() { window.dataLayer.push(arguments); }
window.addEventListener('message', function (event) {
  if (event.source !== window.parent || event.origin !== location.origin || !event.data || typeof event.data !== 'object') return;
  const data = event.data;
  if (data.type === 'init' && data.measurementId === measurementId && !started) {
    started = true;
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('set', { send_page_view: false, page_location: analyticsOrigin + '/analytics', page_referrer: '', page_title: 'SalesMora', allow_google_signals: false, allow_ad_personalization_signals: false });
    gtag('js', new Date());
    gtag('config', data.measurementId, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    const script = document.createElement('script');
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + data.measurementId;
    script.referrerPolicy = 'no-referrer';
    script.onload = function () { window.parent.postMessage({ type: 'analytics-ready' }, location.origin); };
    script.onerror = function () { console.warn('Google Analytics could not be loaded.'); };
    document.head.appendChild(script);
  } else if (started && data.type === 'event' && events.has(data.name) && paths.has(data.path)) {
    const parameters = { page_location: analyticsOrigin + data.path, page_referrer: '', page_title: 'SalesMora' };
    if (data.name === 'sign_up' || data.name === 'login') parameters.method = 'email';
    gtag('event', data.name, parameters);
  }
});
</script>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' https://www.googletagmanager.com; connect-src https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; img-src https://*.google-analytics.com; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`,
    },
  });
}
