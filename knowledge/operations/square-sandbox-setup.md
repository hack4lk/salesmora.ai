# Connect a Square Sandbox location

## Connect Square Sandbox

On Standard or Premium, someone with integration management access can open **Integrations → Square → Connect Square** and authorize SalesMora in Square Sandbox. A Free workspace can see plan eligibility in the Square drawer.

Open the Square Sandbox seller dashboard for the intended test account in a separate tab in the same browser before connecting. Square asks for location access and, in a checkout pilot, permission to create customers, orders, and invoices for hosted checkout.

Choose an active Square location that accepts card payments in U.S. dollars. **Test connection** checks access to the selected location. Choose **Save settings** to keep the location. **Setup saved** means the location is stored for connection testing. In a checkout pilot workspace, **Enabled** means Square has granted checkout permissions and the location is saved.

## Use Square checkout in a pilot workspace

Choose **Pay with Square** when reviewing an eligible invoice for issue. For an estimate with a positive deposit, use **Pay deposit with Square** when the option is available. Publish the document and open the secure customer link. The Square button appears once the hosted link is ready. An invoice requests the full eligible amount. An estimate requests the specified deposit.

Check the outcome in the Square Sandbox dashboard. SalesMora's pilot does not automatically record an invoice payment or credit an estimate deposit.

## Troubleshoot Square authorization or checkout

If the card shows **Not configured**, Square Sandbox credentials are unavailable in this environment. Use an environment where Square Sandbox has been configured.

If the location is missing, check the connected seller account and the location's status, currency, and card processing capability in Square. If the drawer shows **Needs reconnect**, authorize the Square account again through **Integrations**.

If the Square authorization screen is blank, open the Sandbox seller dashboard and restart **Connect Square** from SalesMora. If the customer payment button is pending, check the issued document for its checkout status. Confirm the result in Square before taking payment another way.
