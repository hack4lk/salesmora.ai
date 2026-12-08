const slides = [
  {
    title: "Home", section: "Getting oriented", roles: "all",
    description: "Start here to see what needs attention. Open an item to pick up an inquiry, follow-up, or job.",
    callout: ["Needs attention", "Open a priority to go straight to that record."],
    sample: ["Workspace overview", "Needs attention", "Today"],
    rows: [["New inquiries", "3 to review"], ["Overdue follow-ups", "2 to review"], ["Upcoming visits", "4 scheduled"]],
    field: {
      description: "Start here to see your assigned work and the visits coming up today.",
      callout: ["Your work today", "Open the next assigned job to check the arrival details."],
      sample: ["Assigned to you", "Your work today", "Today"],
      rows: [["Jobs today", "3 assigned"], ["Next visit", "9:30 AM · Carter"], ["Updates needed", "1 job"]],
    },
  },
  {
    title: "Lead Capture", section: "Bringing in work", roles: "owner admin office",
    description: "Create a website form you can embed or share. If your plan includes Gmail intake, use matching rules to send inquiries to Intake Review.",
    callout: ["Review before launch", "Check how the source will collect inquiries before activating it."],
    sample: ["Capture source", "Kitchen project inquiries", "Draft"],
    rows: [["Source type", "Website or shareable link"], ["Review and launch", "Check form and routing"], ["Form preview", "Name, email, service"]],
  },
  {
    title: "Intake Review", section: "Bringing in work", roles: "owner admin office",
    description: "Check the original submission and extracted details. Resolve missing or duplicate information, then approve or dismiss the item.",
    callout: ["Review details", "Compare the extracted fields with the source before approving."],
    sample: ["Review item", "Kitchen remodel request", "Needs review"],
    rows: [["Original source", "Website submission"], ["Extracted details", "Check name and service"], ["Possible duplicate", "1 record to compare"]],
  },
  {
    title: "Leads", section: "Bringing in work", roles: "all",
    description: "Open a lead to see its stage, who owns it, and what to follow up on. Use Add lead to record a new inquiry.",
    callout: ["Next follow-up", "Check the due date before reaching out."],
    sample: ["Lead record", "Jordan Lee", "Contacted"],
    rows: [["Assigned to", "Sam Rivera"], ["Next follow-up", "Call on Thursday"], ["Service", "Kitchen remodel"]],
    field: {
      description: "Open a lead assigned to you to see the customer's request, the stage, and the next follow-up.",
      sample: ["Assigned lead", "Jordan Lee", "Contacted"],
    },
  },
  {
    title: "Customers", section: "Bringing in work", roles: "owner admin office",
    description: "Open a customer record to find their contacts, service locations, and related jobs or estimates.",
    callout: ["Related work", "Open a job or estimate directly from the customer record."],
    sample: ["Customer record", "Morgan Carter", "Residential"],
    rows: [["Primary contact", "Morgan Carter"], ["Related work", "2 jobs · 1 estimate"], ["Service location", "18 Willow Street"]],
  },
  {
    title: "Estimates", section: "Quoting and billing", roles: "all",
    description: "Draft the scope and line items, confirm the totals, then preview the estimate before you send it.",
    callout: ["Line items", "Check the scope, quantities, and pricing before previewing."],
    sample: ["Estimate #EST-104", "Water heater replacement", "Draft"],
    rows: [["Customer", "Morgan Carter"], ["Line items", "Heater, fittings, labor"], ["Estimated total", "$1,480.00"]],
    field: {
      description: "Open the estimate tied to your assigned job to check the quoted work and scope.",
      callout: ["Quoted work", "Use the line items to check what the estimate includes."],
      sample: ["Estimate for assigned job", "Water heater replacement", "Opened"],
    },
  },
  {
    title: "Jobs", section: "Scheduling and delivery", roles: "all",
    description: "Open a job to see the scope, assigned team, and status. Use the job record to share progress or attach a file when available.",
    callout: ["Job status", "Check the current status before adding a progress update."],
    sample: ["Job #JOB-208", "Carter · Water heater repair", "Assigned"],
    rows: [["Primary owner", "Sam Rivera"], ["Job status", "In progress"], ["Progress notes", "Replacement part arrived"]],
    field: {
      description: "Open an assigned job to see the scope, location, and current status. Add a progress note to keep the office informed.",
      sample: ["Assigned job", "Carter · Water heater repair", "Your job"],
    },
  },
  {
    title: "Calendar", section: "Scheduling and delivery", roles: "all",
    description: "Open a visit to check the date, arrival window, and crew. Use scheduling controls to plan or move the visit.",
    callout: ["Arrival window", "Check the window and crew before committing to a time."],
    sample: ["Visit details", "Carter · Water heater repair", "Scheduled"],
    rows: [["Visit date", "Thursday"], ["Arrival window", "9:30–11:00 AM"], ["Crew", "Sam Rivera, Alex Chen"]],
    field: {
      description: "Open an assigned visit to check the date, arrival window, and location before heading out.",
      callout: ["Arrival window", "Review the address and arrival window before your next stop."],
      rows: [["Visit date", "Thursday"], ["Arrival window", "9:30–11:00 AM"], ["Location", "18 Willow Street"]],
    },
  },
  {
    title: "Work Orders", section: "Scheduling and delivery", roles: "all",
    description: "Review the job instructions and materials. Open a draft to confirm the details before issuing it when you have permission.",
    callout: ["Work instructions", "Confirm exactly what the crew will do on site."],
    sample: ["Work order #WO-208", "Carter · Water heater repair", "Draft"],
    rows: [["Assigned job", "JOB-208"], ["Work instructions", "Replace and test unit"], ["Materials", "Heater and fittings"]],
    field: {
      description: "Open the work order for your assigned job to see what to do on site and which materials to bring.",
      callout: ["Work instructions", "Read the scope and check the materials listed below it."],
      sample: ["Assigned work order", "Carter · Water heater repair", "Issued"],
    },
  },
  {
    title: "Materials", section: "Scheduling and delivery", roles: "owner admin office",
    description: "Search the catalog to find a reusable material. Add an item or review a teammate's proposal to keep the catalog up to date.",
    callout: ["Catalog search", "Search by material name to find an existing entry."],
    sample: ["Material catalog", "Materials", "Catalog"],
    rows: [["Status", "Active"], ["Search materials", "Copper fitting"], ["Matching item", "¾-inch copper elbow"]],
    office: {
      description: "Search the catalog for a material. Propose a new item for review when the team needs something that isn't listed.",
      callout: ["Catalog search", "Check for an existing item before proposing a new one."],
    },
  },
  {
    title: "Invoices", section: "Quoting and billing", roles: "owner admin",
    description: "Create and review a draft before issuing or sending it. Open an issued invoice to check the balance or record a payment.",
    callout: ["Outstanding balance", "Open the invoice to confirm what remains due."],
    sample: ["Invoice #INV-104", "Water heater replacement", "Issued"],
    rows: [["Invoice total", "$1,480.00"], ["Outstanding balance", "$480.00"], ["Payments recorded", "$1,000.00"]],
  },
  {
    title: "Workflows", section: "Operations", roles: "owner admin office",
    description: "Open a workflow to review how routine work is handled. For example, find a canceled visit and review the opening before filling it.",
    callout: ["Openings", "Review an available slot before choosing a replacement visit."],
    sample: ["Workflow overview", "Scheduling workflows", "Calendar"],
    rows: [["Routine booking", "Service duration and gaps"], ["Cancellation openings", "1 slot available"], ["Team briefings", "Upcoming work"]],
  },
  {
    title: "Reports", section: "Operations", roles: "all",
    description: "Choose a report and set a date range to review activity across leads, jobs, or finances where available.",
    callout: ["Date range", "Choose the period you want the report to cover."],
    sample: ["Reports", "Jobs overview", "Summary"],
    rows: [["Report", "Jobs"], ["Date range", "Last 30 days"], ["Completed jobs", "18"]],
    field: {
      description: "Choose a report and date range to review activity for work assigned to you.",
      sample: ["Assigned-work reports", "My jobs", "Summary"],
      rows: [["Report", "Assigned jobs"], ["Date range", "Last 7 days"], ["Completed jobs", "4"]],
    },
  },
  {
    title: "Integrations", section: "Workspace management", roles: "owner admin",
    description: "Open a setup card to send visits to Google Calendar, route alerts to Slack, or enable invoice CSV exports for QuickBooks Online.",
    callout: ["Setup card", "Open the integration to choose its destination and review its options."],
    sample: ["Workspace connections", "Integrations", "Setup"],
    rows: [["Google Calendar", "Scheduled visits"], ["Slack", "Set up alerts"], ["QuickBooks Online", "Invoice CSV export"]],
  },
  {
    title: "Settings", section: "Workspace management", roles: "owner admin",
    description: "Open Settings to find the business profile, services, lead and document defaults, and workspace notifications.",
    callout: ["Settings navigation", "Choose the area you want to review."],
    sample: ["Workspace settings", "Business settings", ""],
    rows: [["Business profile", "Company details"], ["Services and defaults", "Lead and document setup"], ["Notifications", "Deadlines and alerts"]],
  },
  {
    title: "Team", section: "Workspace management", roles: "owner admin",
    description: "Find teammates and their workspace roles. Use the invitation action to bring a teammate into the workspace.",
    callout: ["Workspace role", "Check each teammate's role in the team list."],
    sample: ["Settings / Team", "Your teammates", "3 members"],
    rows: [["Sam Rivera", "Owner"], ["Morgan Lee", "Office"], ["Alex Chen", "Field"]],
    admin: {
      description: "Open Team to review teammates and their current workspace roles.",
    },
  },
  {
    title: "Permissions", section: "Workspace management", roles: "owner",
    description: "Review what each role can access and adjust its grants and scopes to match how your team works.",
    callout: ["Role and scope", "Select a role and check whether its access is workspace-wide or assigned only."],
    sample: ["Settings / Permissions", "Role permissions", "Field"],
    rows: [["Role", "Field"], ["Jobs access", "Assigned jobs"], ["Calendar access", "Own and assigned visits"]],
  },
  {
    title: "Workspace Billing", section: "Workspace management", roles: "owner admin",
    description: "Review the workspace subscription, payment summary, and billing history. Manage the plan and payment details from Billing.",
    callout: ["Current plan", "Check your subscription before making a plan or payment change."],
    sample: ["Settings / Billing", "Workspace subscription", "Active"],
    rows: [["Payment summary", "Monthly billing"], ["Current plan", "Standard"], ["Billing history", "View invoices"]],
    admin: {
      description: "Review the workspace subscription, payment summary, and billing history from Billing.",
      callout: ["Current plan", "Check which subscription the workspace is using."],
    },
  },
];

const elements = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((element) => [element.id, element]),
);
const roleLabels = { owner: "Owner", admin: "Admin", office: "Office", field: "Field" };
const requestedRole = new URLSearchParams(location.search).get("role");
let role = Object.hasOwn(roleLabels, requestedRole) ? requestedRole : "owner";
let activeSlides;
let slideIndex = 0;
let opener;
const seenInPage = new Set();

function storageKey() {
  return `salesmora-prototype:first-login-guide:${role}`;
}

function seenGuide() {
  try {
    return seenInPage.has(role) || localStorage.getItem(storageKey()) === "seen";
  } catch {
    return seenInPage.has(role);
  }
}

function saveGuideSeen(seen) {
  if (seen) seenInPage.add(role);
  else seenInPage.delete(role);
  try {
    if (seen) localStorage.setItem(storageKey(), "seen");
    else localStorage.removeItem(storageKey());
  } catch {
    // The current page still tracks the demo state if storage is unavailable.
  }
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function syncWorkspace() {
  activeSlides = slides.filter((slide) => slide.roles === "all" || slide.roles.split(" ").includes(role));
  for (const select of document.querySelectorAll("[data-role-select]")) select.value = role;
  elements["account-role"].textContent = roleLabels[role];
  elements["workspace-nav"].replaceChildren(...activeSlides.map((slide, index) =>
    node("span", index === 0 ? "nav-item active" : "nav-item", slide.title),
  ));

  const home = { ...slides[0], ...slides[0][role] };
  elements["home-description"].textContent = home.description;
  elements["home-card-title"].textContent = home.sample[1];
  const metrics = role === "field"
    ? [["Jobs today", "3"], ["Next visit", "9:30 AM"], ["Updates needed", "1"]]
    : [["New leads", "8"], ["Open jobs", "12"], ["Visits today", "4"]];
  elements.metrics.replaceChildren(...metrics.map(([label, value]) => {
    const metric = node("div", "metric", "");
    metric.append(node("span", "", label), node("strong", "", value));
    return metric;
  }));
  elements["home-rows"].replaceChildren(...home.rows.map(([label, value]) =>
    node("p", "home-row", `${label} · ${value}`),
  ));
}

function showSlide(index, focusTitle = true) {
  slideIndex = index;
  const base = activeSlides[index];
  const slide = { ...base, ...base[role] };
  const [calloutTitle, calloutDescription] = slide.callout;
  const [context, sampleTitle, tag] = slide.sample;
  const atEnd = index === activeSlides.length - 1;

  elements["slide-section"].textContent = slide.section;
  elements["slide-title"].textContent = slide.title;
  elements["slide-description"].textContent = slide.description;
  elements["callout-title"].textContent = calloutTitle;
  elements["callout-description"].textContent = calloutDescription;
  elements["sample-section"].textContent = slide.title;
  elements["sample-context"].textContent = context;
  elements["sample-title"].textContent = sampleTitle;
  elements["sample-tag"].textContent = tag;
  elements["sample-tag"].hidden = !tag;
  const firstNavIndex = Math.min(Math.max(index - 3, 0), Math.max(activeSlides.length - 7, 0));
  elements["sample-nav"].replaceChildren(...activeSlides.slice(firstNavIndex, firstNavIndex + 7).map((item) =>
    node("span", item === base ? "active" : "", item.title),
  ));
  elements["sample-rows"].replaceChildren(...slide.rows.map(([label, value], rowIndex) => {
    const row = node("div", rowIndex === 1 ? "sample-row highlight" : "sample-row", "");
    row.append(node("strong", "", label), node("span", "", value));
    return row;
  }));

  elements.counter.textContent = `Slide ${index + 1} of ${activeSlides.length}`;
  elements["progress-bar"].style.width = `${(index + 1) / activeSlides.length * 100}%`;
  elements.back.disabled = index === 0;
  elements["next-label"].textContent = atEnd ? "Finish" : "Next";
  elements["next-arrow"].textContent = atEnd ? "✓" : "→";
  if (focusTitle) elements["slide-title"].focus({ preventScroll: true });
  elements["guide-content"].scrollTop = 0;
}

function openGuide(trigger) {
  opener = trigger;
  showSlide(0, false);
  elements.guide.showModal();
  elements["slide-title"].focus({ preventScroll: true });
}

function closeGuide() {
  saveGuideSeen(true);
  elements.guide.close();
  (opener ?? elements["home-heading"]).focus({ preventScroll: true });
}

for (const select of document.querySelectorAll("[data-role-select]")) {
  select.addEventListener("change", () => {
    role = select.value;
    syncWorkspace();
    if (elements.guide.open) showSlide(0, false);
    else openGuide(select);
  });
}

elements["open-guide"].addEventListener("click", () => {
  elements.account.open = false;
  openGuide(elements["account-trigger"]);
});
elements["reset-guide"].addEventListener("click", () => {
  saveGuideSeen(false);
  openGuide(elements["reset-guide"]);
});
elements["close-guide"].addEventListener("click", closeGuide);
elements["dismiss-guide"].addEventListener("click", closeGuide);
elements.guide.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeGuide();
});
elements.back.addEventListener("click", () => showSlide(slideIndex - 1));
elements.next.addEventListener("click", () => {
  if (slideIndex === activeSlides.length - 1) closeGuide();
  else showSlide(slideIndex + 1);
});

syncWorkspace();
if (!seenGuide()) openGuide();
