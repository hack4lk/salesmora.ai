import type { WorkspaceRole } from '@salesmora/contracts';
import type { WorkspaceNavigationAuthorizedPage } from '@salesmora/ui';
import Image from 'next/image';
import type { FeatureGuideSlide } from './feature-guide';
import screenshots from './feature-guide.screenshots.json';

interface Example {
  description: string;
  callout: readonly [string, string];
}

type ExampleSlide = Example & {
  title: keyof typeof screenshots;
  section: string;
  roles: 'all' | readonly WorkspaceRole[];
  variants?: Partial<Record<WorkspaceRole, Partial<Example>>>;
};

// Captures come from the implemented SalesMora UI with fictional demo records.
const examples: readonly ExampleSlide[] = [
  {
    title: "Home", section: "Getting oriented", roles: "all",
    description: "Start here to see what needs attention. Open an item to pick up an inquiry, follow-up, or job.",
    callout: ["Needs your attention","Open a priority to go straight to that record."],
    variants: {
      field: {
        description: "Start here to see your assigned work and the visits coming up today.",
        callout: ["Active jobs","Open an assigned job to review its details and progress."],
      },
    },
  },
  {
    title: "Lead Capture", section: "Bringing in work", roles: ["owner","admin","office"],
    description: "Create a website form you can embed or share. If your plan includes Gmail intake, use matching rules to send inquiries to Intake Review.",
    callout: ["Create capture source","Start with a website or shareable link, or select Gmail inbox if it is available."],
  },
  {
    title: "Intake Review", section: "Bringing in work", roles: ["owner","admin","office"],
    description: "Check the original submission and extracted details. Resolve missing or duplicate information, then approve or dismiss the item.",
    callout: ["Awaiting review","Use the Review status filter to find items that still need a decision."],
  },
  {
    title: "Leads", section: "Bringing in work", roles: "all",
    description: "Open a lead to see its stage, who owns it, and what to follow up on. Use Add lead to record a new inquiry.",
    callout: ["Pipeline view","Find the lead in its current stage and open its record for follow-up details."],
    variants: {
      field: {
        description: "Open a lead assigned to you to see the customer's request, the stage, and the next follow-up.",
        callout: ["Lead stage","Find a lead assigned to you in the pipeline and open it to check what to do next."],
      },
    },
  },
  {
    title: "Customers", section: "Bringing in work", roles: ["owner","admin","office"],
    description: "Open a customer record to find their contacts, service locations, and related jobs or estimates.",
    callout: ["Customer name","Select a customer to open their record and see related work."],
  },
  {
    title: "Estimates", section: "Quoting and billing", roles: "all",
    description: "Draft the scope and line items, confirm the totals, then preview the estimate before you send it.",
    callout: ["Estimate status","Use the status column to see which estimate to open and review."],
    variants: {
      field: {
        description: "Open the estimate tied to your assigned job to check the quoted work and scope.",
        callout: ["Estimate status","Open the estimate linked to your job to review what it includes."],
      },
    },
  },
  {
    title: "Jobs", section: "Scheduling and delivery", roles: "all",
    description: "Open a job to see the scope, assigned team, and status. Use the job record to share progress or attach a file when available.",
    callout: ["Job status","Check the current status before adding a progress update."],
    variants: {
      field: {
        description: "Open an assigned job to see the scope, location, and current status. Add a progress note to keep the office informed.",
      },
    },
  },
  {
    title: "Calendar", section: "Scheduling and delivery", roles: "all",
    description: "Open a visit to check the date, arrival window, and crew. Use scheduling controls to plan or move the visit.",
    callout: ["Scheduled visit","Open a visit to check its arrival window and crew."],
    variants: {
      field: {
        description: "Open an assigned visit to check the date, arrival window, and location before heading out.",
        callout: ["Scheduled visit","Open your assigned visit to check its address and arrival window."],
      },
    },
  },
  {
    title: "Work Orders", section: "Scheduling and delivery", roles: "all",
    description: "Review the job instructions and materials. Open a draft to confirm the details before issuing it when you have permission.",
    callout: ["Work order number","Open the work order to see the instructions and materials."],
    variants: {
      field: {
        description: "Open the work order for your assigned job to see what to do on site and which materials to bring.",
        callout: ["Work order number","Open the work order for your assigned job to check the scope and materials."],
      },
    },
  },
  {
    title: "Materials", section: "Scheduling and delivery", roles: ["owner","admin","office"],
    description: "Search the catalog to find a reusable material. Add an item or review a teammate's proposal to keep the catalog up to date.",
    callout: ["Catalog search","Search by material name to find an existing entry."],
    variants: {
      office: {
        description: "Search the catalog for a material. Propose a new item for review when the team needs something that isn't listed.",
        callout: ["Catalog search","Check for an existing item before proposing a new one."],
      },
    },
  },
  {
    title: "Invoices", section: "Quoting and billing", roles: ["owner","admin"],
    description: "Create and review a draft before issuing or sending it. Open an issued invoice to check the balance or record a payment.",
    callout: ["Payment status","Open an unpaid or overdue invoice to confirm what remains due."],
  },
  {
    title: "Workflows", section: "Operations", roles: ["owner","admin","office"],
    description: "Open a workflow to review when it runs, what it does, and whether it is active or paused.",
    callout: ["Workflow name","Open the service due reminder to review its trigger and who it notifies."],
  },
  {
    title: "Reports", section: "Operations", roles: "all",
    description: "Choose a report and set a date range to review activity across leads, jobs, or finances where available.",
    callout: ["Jobs and deadlines","Choose a report to review its templates or configure a new view."],
    variants: {
      field: {
        description: "Choose a report and date range to review activity for work assigned to you.",
      },
    },
  },
  {
    title: "Integrations", section: "Workspace management", roles: ["owner","admin"],
    description: "Open a setup card to send visits to Google Calendar, route alerts to Slack, or enable invoice CSV exports for QuickBooks Online.",
    callout: ["Google Calendar","Open an integration card to review what it does and how it is configured."],
  },
  {
    title: "Settings", section: "Workspace management", roles: ["owner","admin"],
    description: "Open Settings to find the business profile, services, lead and document defaults, and workspace notifications.",
    callout: ["Business profile","Review your workspace details here or open a settings card below."],
  },
  {
    title: "Team", section: "Workspace management", roles: ["owner","admin"],
    description: "Find teammates and their workspace roles. Use the invitation action to bring a teammate into the workspace.",
    callout: ["Workspace role","Check each teammate's role in the team list."],
    variants: {
      admin: {
        description: "Open Team to review teammates and their current workspace roles.",
      },
    },
  },
  {
    title: "Permissions", section: "Workspace management", roles: ["owner"],
    description: "Review what each role can access and adjust its grants and scopes to match how your team works.",
    callout: ["Role and scope","Select a role and check whether its access is workspace-wide or assigned only."],
  },
  {
    title: "Workspace Billing", section: "Workspace management", roles: ["owner","admin"],
    description: "Review the workspace subscription, payment summary, and billing history. Manage the plan and payment details from Billing.",
    callout: ["Current plan","Check your subscription before making a plan or payment change."],
    variants: {
      admin: {
        description: "Review the workspace subscription, payment summary, and billing history from Billing.",
        callout: ["Current plan","Check which subscription the workspace is using."],
      },
    },
  },
];

const screenshotDirectory = '/onboarding/guide/';

export interface GuideAccess {
  pages: readonly WorkspaceNavigationAuthorizedPage[];
  billing: boolean;
  permissions: boolean;
}

const pagesBySlide = {
  Home: 'home', 'Lead Capture': 'campaigns', 'Intake Review': 'intake', Leads: 'leads',
  Customers: 'customers', Estimates: 'estimates', Jobs: 'jobs', Calendar: 'calendar',
  'Work Orders': 'work-orders', Materials: 'materials', Invoices: 'invoices',
  Workflows: 'workflows', Reports: 'reports', Integrations: 'integrations',
  Settings: 'service-settings', Team: 'team-settings',
} as const satisfies Record<Exclude<keyof typeof screenshots, 'Permissions' | 'Workspace Billing'>, WorkspaceNavigationAuthorizedPage>;

export function featureGuideSlides(role: WorkspaceRole, access?: GuideAccess): readonly FeatureGuideSlide[] {
  const applicable = examples.filter(({ title, roles }) => {
    if (!access) return roles === 'all' || roles.includes(role);
    if (title === 'Permissions') return access.permissions;
    if (title === 'Workspace Billing') return access.billing;
    return access.pages.includes(pagesBySlide[title]);
  });

  return applicable.map(base => {
    const example = { ...base, ...base.variants?.[role] };
    const [title, description] = example.callout;

    return {
      id: base.title,
      section: base.section,
      title: base.title,
      description: example.description,
      callout: { title, description },
      caption: 'SalesMora demo workspace',
      screenshot: (
        <Image src={screenshotDirectory + screenshots[base.title]} alt={`${base.title} in the SalesMora demo workspace`}
          width={1040} height={610} loading="eager" unoptimized />
      ),
    };
  });
}
