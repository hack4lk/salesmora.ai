# Managing and troubleshooting workflows

## How do I publish a workflow?

Open the assistant on Workflows and describe a supported automation, or start with an available example. Review the draft's rule, recipients, timing, channels, and any automatic assignment, booking, or customer-email effects. Adjust the settings and choose Publish workflow. A chat message saying "yes" does not replace the review button. Drafts expire; request a fresh draft if yours is no longer available. Publication rechecks permissions, setup, and plan capacity. The Help-page assistant can explain this process but cannot publish workflows.

## How do I edit a workflow or change notifications?

Open the workflow's actions menu and choose Edit. Review the available settings and save explicitly. Editing keeps the existing workflow type; not every setting is editable for every type. A paused workflow stays paused after saving. Supported staff reminders can use in-app notifications, email, or both; customer-email workflows have their own fixed channel rules. Staff email also depends on the recipient's notification preferences and verified email address. Changes do not recall messages already sent. If someone changed the workflow during review, reload its latest version before trying again.

## How do workflow times and delays work?

Review the timezone shown on the workflow; do not assume the browser's local timezone controls execution. Business-day delays, day-before-visit reminders, weekly briefings, annual reviews, and event-triggered actions use different timing rules. For example, weekly briefings run on Monday, lead routing acts on eligible new leads, and completion handoff acts on job completion; these are not interchangeable daily schedules. Booking uses its configured working windows and availability. If the business timezone changes, review affected workflows and any displayed setup warning rather than assuming saved rules changed automatically.

## What happens when I pause a workflow?

Choose Pause and confirm. Pausing stops new automatic runs and holds queued workflow work. It does not undo lead assignments, bookings, notifications, or emails already completed. Pausing also does not free a workflow slot: both Active and Paused workflows count toward the plan limit.

## What happens when I resume it?

Choose Resume and confirm. SalesMora rechecks the applicable setup and permissions and checks waiting work again before running it. Do not expect every missed action to replay: overdue held steps are generally skipped, and old booking or cancellation-opening attempts are not replayed. Future eligible work follows the resumed rule. If setup is no longer valid, resolve the reported issue before resuming.

## What does Run now do?

Run now is available only for supported active reminder and briefing workflows and authorized teammates, not every workflow type. Open its review to check the current matching count or briefing, then confirm. This performs real actions and, for matching-record reminders, skips the usual waiting period without changing the regular schedule. A review includes up to 100 matching records; no matches means nothing can be run. Records and permissions are checked again at confirmation, so changed or no-longer-eligible records may be skipped. Request a fresh review if the previous one expired or changed.

## How do I delete a workflow or free a slot?

Choose Delete, type confirm, and confirm deletion. The workflow is removed from the current list and its queued or held work is canceled. Deletion does not undo actions already performed. Review the workflow counter on the page for your current plan's capacity. Delete an unwanted workflow or change the plan when appropriate; simply pausing one does not reduce the count.

## Why did a workflow not run or send a notification?

Check whether it is Active, whether the event or record actually matches the rule, and whether its delay or send time has been reached. Review any issue shown on the workflow and check current publisher/recipient permissions, service or source setup, customer eligibility, and notification settings. A record becoming assigned, scheduled, closed, archived, or otherwise ineligible can make a particular workflow skip it. Customer messaging has additional contact, preference, and setup checks. An active rule does not guarantee every record qualifies, and an email being queued is not proof of receipt. After a conflict or setup change, refresh and review the current rule rather than creating duplicate workflows.
