# Working with invoices

## How do I create an invoice?

Choose Create invoice, then start with a customer, an existing Job or Lead, or an Accepted estimate. For a Job or Lead, check its linked customer. Enter the invoice details, scope, line items, pricing, and terms, then save the Draft. Review the customer-facing invoice and complete any missing required details before issuing it. Internal notes are not included on the customer-facing paper. Available actions depend on your permissions.

## Can I create an invoice from an estimate?

Choose an eligible, unarchived Accepted estimate and review its customer, source record, revision, and amount. Confirm **Convert to invoice Draft**. The draft starts with the current agreed line items and pricing, including accepted change orders. Complete the invoice dates before issuing. The draft's payment link starts blank. Each estimate number, including its revisions, can have one linked invoice at a time. Deleting an unissued draft lets you create a replacement from the estimate.

If the estimate has already been converted, use **Open invoice Draft** or **Open issued invoice** to return to the linked invoice.

On the draft, **Accepted change orders** sits below **Line items** and shows the calculated invoice total. If the saved draft still matches an earlier agreement, the editor loads the updated items for you to save. If you changed the invoice pricing, use **Apply accepted change orders** to review replacing it with the current agreement. Confirm which orders the invoice covers on **Review** before issuing.

## What is the difference between issuing and sending?

Issuing assigns the invoice number and freezes its customer-facing content. Publish without emailing issues it without sending an email. Send invoice issues a Draft and also requests email delivery; an already issued invoice can be emailed separately. Issued content cannot be edited like a Draft. Check email status: Queued is not yet confirmed sent, and Sent means the email provider accepted it, not that the customer received or read it. Sending never records payment.

If invoice review flags missing business details, follow **Open Business Identity settings** beside the message to edit the business name, address, phone, and reply-to email.

## How do I delete an invoice draft?

Open the draft, open the three-dot menu, choose **Delete draft**, and confirm. Owners and Admins with invoice editing access can delete drafts.

## How do I record a payment?

After receiving the full amount outside SalesMora, open the issued invoice and choose **Record payment** in the **Payment** section. Select **Record full payment**, enter the date received, and confirm. The invoice then shows **Paid**. This records the payment without charging the customer or moving money. Manual recording supports the full invoice amount. Zero-total invoices show **No payment required**. The payment link is an option for collecting payment. Square payment setup can restrict manual recording, so review the invoice's current payment options before taking or recording another payment.

## How do I correct a payment record?

An authorized teammate can choose Reverse payment record, enter a reason, and confirm. The original payment and correction remain in history. This corrects the SalesMora record only; it does not refund or move money. If appropriate, record the correct full payment afterward. Payment actions may be unavailable because of the invoice's status, permissions, or Square payment setup.

## How do I void an invoice?

For an eligible issued invoice, choose Void invoice, enter a reason, and select Confirm void. Voiding is permanent: the customer link stops working and queued emails are stopped; emails already sent cannot be recalled. An active recorded payment must be reversed before voiding is allowed. Square payment setup may also block voiding. Neither reversing a payment record nor voiding an invoice refunds the customer. A customer declining an invoice is separate from voiding and does not remove its outstanding balance.
