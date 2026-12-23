# Set up integrations in SalesMora

## Where do I find integrations, and who can configure them?

Open Integrations in the main menu and select a card. Available connectors include Mailchimp, Constant Contact, QuickBooks Online, Google Calendar, Slack, and Square, subject to environment configuration and rollout. Standard and Premium can enable available integrations. Free users can review eligibility and upgrade options. Viewing an integration does not grant management access; ask someone with integration management permission to connect or change it. Gmail Lead Capture is configured separately under Lead Capture.

## What does each integration actually do?

- Mailchimp adds eligible opted-in customers to a selected audience at the configured customer-created or first-job-created trigger.
- Constant Contact adds eligible new email addresses to a selected list at the configured trigger when enrollment is available. Existing contacts and opt-outs are not overwritten.
- QuickBooks Online downloads an eligible invoice CSV for manual import, not automatic accounting sync. The supported flow requires an eligible U.S. company without sales tax configured. Check invoice eligibility and import the file in QuickBooks yourself.
- Google Calendar copies an individual scheduled visit to a writable calendar when you choose Add to Google Calendar. It is not continuous or two-way sync; later changes must be made separately in Google Calendar.
- Slack posts the selected supported alerts to an authorized channel, with links back to SalesMora. A Slack link does not grant access to a SalesMora record.
- Square offers hosted checkout for eligible invoices and estimate deposits when enabled for the environment. Confirm payments in Square. SalesMora does not automatically reconcile payments, refunds, or disputes, or credit an estimate deposit to an invoice. Sandbox and live payments are different environments.

## How do I connect and enable an integration?

Open its setup drawer and follow the connector-specific steps. Authorize the correct provider account, choose an eligible audience, list, writable calendar, Slack channel, or Square location as applicable, and complete any required trigger or eligibility settings. Use Test connection where offered, then Enable integration or Save settings, according to the drawer. QuickBooks uses a manual CSV eligibility setup rather than an account-sync connection. Mailchimp also supports entering an API key in its dedicated secure setup field, never in chat. Connecting an account or passing a test alone does not mean every feature is enabled.

## What do the status labels mean?

Coming soon or Not configured indicates an environment or rollout limitation. Not connected means authorization is still needed; Setup incomplete means required setup remains unfinished. Setup saved can mean configuration is retained while delivery or checkout is not yet available in that environment. Enabled means the available feature is configured, not that every delivery succeeded. Disabled stops the applicable integration activity. Needs reconnect requires provider authorization again. Paused by plan indicates a subscription restriction. Open the drawer to check the specific explanation rather than assuming a status proves delivery.

## Does testing a connection send anything or import old data?

Read the test label and connector instructions. Connection tests check access to the selected destination; they do not prove every later delivery will succeed. Slack's Send test message posts a real sample message to the selected channel without sharing a lead record. Enabling customer enrollment does not backfill earlier customer or first-job events. Marketing consent must be recorded before the configured trigger; changing an example or adding consent later does not replay an earlier event. A Square production checkout can take real money, so use the matching Sandbox environment for payment testing.

## Why is a contact, calendar event, alert, or payment missing?

Check the selected provider account and destination, current plan, feature availability, enabled status, and reconnect prompts. For marketing enrollment, verify the chosen trigger occurred after enablement with valid consent already recorded; check existing contacts, opt-outs, and pending confirmation in the provider. For Google Calendar, confirm you explicitly added an eligible scheduled visit to the chosen writable calendar. For Slack, verify the alert type is selected and inspect the channel. For Square, inspect checkout readiness on the document and confirm the outcome in the correct Square dashboard. Use delivery history or retry controls only where offered. If a send result is uncertain, check the provider before retrying to avoid duplicate effects. A downloaded QuickBooks CSV is not proof of a completed import.

## What happens if I disable or disconnect an integration?

Read the confirmation for that connector. Disabling stops its applicable future activity and generally retains its destination and trigger settings. Disconnecting removes the connection credentials held by SalesMora and stops the integration; review the provider's settings if you also need to revoke access there. Previously created contacts, calendar events, Slack messages, imported invoices, and files already downloaded are not automatically removed. Review outstanding Square payment links in Square before removing the connection; do not assume disconnecting cancels existing links or refunds payments.

## What should I share when asking for setup help?

Describe the integration, visible status or error, the action you took, and whether you are using Sandbox or production where relevant. Keep passwords, API keys, access tokens, and private customer details out of chat. The Help assistant explains documented setup and troubleshooting; it does not inspect private provider accounts, run connection tests, retry deliveries, or change settings. Complete those actions in the authorized SalesMora screens and verify provider-side outcomes in the provider's app.
