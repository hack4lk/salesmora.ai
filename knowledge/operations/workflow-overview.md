# How workflows work and available types

## How do workflows work?

A workflow is a saved automation rule that checks for eligible events or records and performs the configured action. Some notify teammates, some email customers, and others assign leads or schedule work. Open Workflows to review each rule, status, pending work, and available controls. Preparing a draft does not activate it: review its settings and explicitly publish it. Once active, an automatic workflow can perform its approved actions without asking for confirmation on every occurrence. Execution still checks current permissions, setup, and record eligibility.

## Which lead workflows are available?

- Unassigned lead reminders: notify a teammate when an open lead remains unassigned after the configured business-day delay.
- Assigned leads going cold: notify the lead owner or a selected teammate when an assigned lead has no recorded activity for the configured business-day period.
- Lead routing: assign new, unassigned leads from a selected Lead Capture source to one teammate or a configured team. Supported strategies include taking turns and balancing open-lead workload, with optional saved work-ZIP matching. Existing owners are retained.

## Which estimate workflows are available?

- Unscheduled accepted estimates: remind a teammate when an eligible Accepted estimate still needs a scheduled visit after the configured business-day delay. This reminder does not create a job or schedule the work.
- Estimate follow-up: remind a teammate about an eligible Sent estimate awaiting a decision. Its clock starts from the first successful email-provider acceptance, not when the email is queued, and resending does not reset that clock. This is a staff reminder, not an automatic customer follow-up email.

## Which scheduling and operations workflows are available?

- Unassigned visit reminders: flag upcoming visits without an assignee the day before.
- Visit materials reminders: flag upcoming visits with materials still Needed or Ordered the day before.
- Routine booking: automatically schedule eligible new jobs for a selected service within configured working windows, duration, gaps, and booking horizon. It can use assigned people or, when explicitly configured, select a qualified worker for unassigned jobs.
- Cancellation opening suggestions: suggest eligible unscheduled jobs for an opening; a teammate reviews before booking.
- Completion handoff: notify a teammate when a job is completed while linked work orders remain open.
- Weekly briefing: send a Monday summary of inactive leads, estimates awaiting decisions, unscheduled jobs, and jobs due soon.

## Which customer and repeat-service workflows are available?

- Customer visit reminders: automatically email eligible customers the day before a visit at the configured time.
- Customer schedule-change notices: automatically email eligible customers about visit-date or arrival-window changes, or a visit becoming unscheduled. Briefly delayed sending combines quick corrections rather than emailing every intermediate edit.
- Post-job thank-you: automatically email eligible customers after the job and linked work are finished, using the reviewed delay and message. An external review link is optional.
- Service-due reminders: notify your team when a selected service is due again, using a 3-, 6-, or 12-month interval after the latest job completion. Review whether existing completion history should be included.
- Annual service review: remind your team to review past customers for a selected service on a chosen date each year.

Service-due and annual-review reminders do not automatically email customers; customer outreach requires a separate review and Send action.

## Can I ask for any custom automation?

Describe your goal in the assistant on Workflows, or start with an available example. The assistant prepares only supported workflow types; free-form wording does not create arbitrary triggers or actions. Review the actual rule, recipients, service or source, timing, channels, and any automatic assignment, booking, or customer-email effects before publishing. Available types depend on your permissions and required setup. The Help-page assistant explains workflows but cannot create or change them.
