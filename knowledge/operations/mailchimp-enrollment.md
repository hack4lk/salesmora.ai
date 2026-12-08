# Add opted-in customers to Mailchimp

## Connect a Mailchimp account and pick an audience

In a Standard or Premium workspace, a member with integration management access can open **Integrations → Mailchimp**. Select **Connect Mailchimp** to authorize the account, or **Use an API key** to enter a key in the Mailchimp setup drawer. Enter keys only in that drawer. Select the **Mailchimp audience** that should receive new contacts. **Test connection** checks that SalesMora can access the audience. Select **Enable integration** when enrollment is available.

## Choose when to add contacts

Under **Add customers when**, select one trigger.

- **When the customer record is created** checks for marketing consent when a new customer is saved. Record the consent in the customer form before saving.
- **When their first job is created** checks for consent when the customer's first job is saved. Record it on the customer's profile before creating that job.

SalesMora sends the email address and supported first- and last-name fields. It leaves existing Mailchimp audience members and their subscription status as they are. Earlier events are excluded.

## Troubleshoot a missing Mailchimp contact

Check the selected Mailchimp audience and search by email. A double opt-in audience can show the contact as pending until they confirm. If the address is already present, check the existing member's status. Then check that the integration was enabled, the chosen trigger occurred, and consent was recorded beforehand. If name fields are missing, check whether that audience has text merge fields for first and last name. Use **Reconnect Mailchimp** if the drawer asks for authorization again. **Disable integration** stops new additions and keeps the settings.
