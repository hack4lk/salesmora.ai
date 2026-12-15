# Connect Square

## Connect a Square location

On Standard or Premium, someone with integration management access can open **Integrations → Square → Connect Square** and authorize SalesMora. A Free workspace can see plan eligibility in the Square drawer.

Use the Square account for the environment you are connecting. Production uses live Square; a Sandbox deployment uses a separate test seller account. For Sandbox authorization, open that seller dashboard in another tab in the same browser before connecting. Square asks for location access and the checkout permissions needed for hosted links.

Choose an active Square location that accepts card payments in U.S. dollars. **Test connection** checks access to the selected location. Choose **Save settings** to keep the location. **Setup saved** can mean only connection setup is available in that environment. **Enabled** means the connection is configured for the available checkout feature.

## Use Square checkout

Choose **Pay with Square** when reviewing an eligible invoice for issue. For an estimate with a positive deposit, use **Pay deposit with Square** when the option is available. Publish the document and open the secure customer link. The Square button appears once the hosted link is ready. An invoice requests the full eligible amount. An estimate requests the specified deposit.

Check the outcome in the matching Square dashboard. Production links can take real payments; Sandbox links are for testing. SalesMora does not automatically reconcile Square payments, refunds or disputes, or credit an estimate deposit to an invoice.

## Troubleshoot Square authorization or checkout

If the card shows **Not configured**, Square credentials or the checkout feature are unavailable in this environment. Ask the application administrator to check the environment; do not paste credentials into chat.

If the location is missing, check the connected seller account and the location's status, currency, and card processing capability in Square. If the drawer shows **Needs reconnect**, authorize the Square account again through **Integrations**.

If the Square authorization screen is blank, open the Sandbox seller dashboard and restart **Connect Square** from SalesMora. If the customer payment button is pending, check the issued document for its checkout status. Confirm the result in Square before taking payment another way.
