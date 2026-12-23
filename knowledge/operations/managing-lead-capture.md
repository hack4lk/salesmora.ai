# Setting up and managing Lead Capture

## Which capture source should I choose?

Choose Website or shareable link to collect requests through an embedded form or hosted link. Website capture is included on every plan and needs no external account. Choose Gmail inbox to check incoming messages in an authorized account; Gmail capture requires Standard or Premium and must be enabled in your environment. Gmail matches always enter Intake Review before a lead is created. Source setup, launch, lifecycle actions, and review decisions each require the relevant permissions.

## How do I set up a website form?

Create a named capture source, configure the form's content and fields, and choose its lead workflow: business-default assignment or an eligible teammate, starting stage, tags, and assigned-teammate notification. Notifications follow the teammate's existing preferences. Review the preview and required fields. Saving a draft does not publish a form. Valid submissions can create leads automatically; possible duplicates, missing information, uncertain assignment, or exhausted new-lead capacity can send requests to Intake Review instead.

## How do I launch, install, and test the form?

Complete the launch-readiness checks and approve Launch now or a future launch in the displayed business timezone. Resolve setup, permission, delivery, plan, or published-source-capacity blockers first. Use the actual publication details to copy the hosted link or iframe/JavaScript embed; do not construct a link yourself. The link and embed use the same published form. Paste the code into your site's HTML/embed block and check the published page on desktop and mobile. If scripts are stripped, use the iframe option or ask your website administrator. Testing the live form sends a real request and may create a real lead; a preview or readiness check does not prove end-to-end delivery.

## How do I configure Gmail matching and field mapping?

Connect an authorized Gmail account, configure the offered monitoring scope, and choose literal matching phrases in the subject, body, or either. Choose whether all phrases or any phrase must match; capitalization is ignored, but punctuation and internal spaces matter. Check a representative email and review its extracted fields. Correct example values, define future-extraction instructions, and approve the mapping. Correcting an example alone does not teach future extraction. Missing required fields must be supplied before a future lead can be approved; optional fields may remain blank. Connecting an account, approving a sample, or saving a draft does not launch intake. Gmail intake is read-only: it does not send, delete, or change email.

## What happens in Intake Review, especially with duplicates?

Inspect the source evidence, proposed lead details, validation issues, and possible existing-lead matches. Complete required fields before approval. You can create a lead, create a separate lead despite a possible match, update/link an existing lead with only the changes you select, or dismiss the item without creating or updating a lead. Nothing is merged automatically. Linking with no selected field changes preserves the existing values. Permissions and capacity are checked again at confirmation; if the item or matched lead changes, reload and review it again. Exhausted new-lead capacity can leave an item queued rather than creating a lead.

## How do I change an already published source?

Use Edit setup to prepare a draft revision. Saved draft changes do not replace the approved live configuration. Review and publish the revised setup when ready; the hosted link and embed then use the newly published form. Resuming a source does not publish its unsaved or unpublished changes.

## What do Pause, Archive, Restore, and Resume do?

Pause stops new intake while retaining leads, pending review items, and history. Website forms show their configured paused message; Gmail processing stops without deleting mailbox messages. Archive also stops intake and cancels a scheduled launch. Restore returns a source to a paused state; it does not restart intake or restore the canceled schedule. Resume explicitly after the applicable checks pass, using the approved configuration. Eligible Gmail messages received during a pause may be processed after resume; do not assume every old mailbox message will be imported. Authorized teammates can continue reviewing retained pending items while the source is paused or archived.

## Why is a source not accepting requests or finding emails?

Check the current source status, scheduled launch time, approved configuration, plan access, capacity, and displayed readiness or delivery issue. For website forms, try the actual hosted link to distinguish source availability from an embedding problem. For Gmail, check connection/reconnect status, monitoring scope, phrase matching, and sync status. Follow the displayed recovery guidance if recovery is required; that may start a new window for future messages rather than recover all missed messages. Reload stale setup or review screens before retrying. Keep passwords, tokens, and private customer information out of support chat.
