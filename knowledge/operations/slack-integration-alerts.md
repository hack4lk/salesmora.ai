# Send SalesMora alerts to Slack

## Connect Slack

In a Standard or Premium workspace, an admin with integration management access opens **Integrations → Slack → Connect Slack**. Choose a channel on the Slack authorization screen. SalesMora shows the selected Slack workspace and channel. Select **Send test message** to post a sample, then **Enable integration** when you’re ready for automatic alerts. **Not configured** means that the environment needs Slack OAuth configuration.

## Know what triggers an alert

In **Integrations → Slack → Slack alerts**, choose which events post to the selected channel. Select **Save settings** to apply changes on an enabled connection.

- **New captured lead** posts when a validated capture or an Intake Review approval creates a lead.
- **Google Calendar delivery issue** posts when a scheduled visit could not be added to Google Calendar.
- **Last-minute visit change** posts when a visit scheduled within the next 24 hours is canceled or rescheduled.
- **Captured lead still unassigned** posts once if a new captured lead remains unassigned after 30 minutes.
- **Intake item needs review** groups new submissions that are still awaiting review after at least an hour.
- **Invoice email delivery failed** posts after the final unsuccessful send attempt.

The two existing alerts are on by default. The four additional alerts are opt-in. Alerts link back to SalesMora, where your permissions determine which records you can open.

## Change a channel or check a delivery

Choose **Change channel in Slack** to authorize a different channel, then enable the new connection. **Disable integration** stops future alerts. If SalesMora reports that Slack may have posted an alert, check the channel before selecting **Retry delivery**. If Slack removed access to the channel, reconnect the integration.
