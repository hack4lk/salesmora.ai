import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { WorkspaceNavigation } from './workspace-navigation';
import { workspaceNavigationData as copy } from './workspace-navigation.data';

const meta = {
  title: 'Workspace/WorkspaceNavigation', component: WorkspaceNavigation,
  args: {authorizedPages:copy.items.filter(item=>item.id!=='invoices').map(item=>item.id),workspaceName:copy.stories.workspaceName,user:{name:copy.stories.name,email:copy.stories.email,role:'owner'},currentPage:'home',contentId:'workspace-preview-content',onNavigate:fn(),onAccountSettings:fn(),onSignOut:fn()},
  parameters: {layout:'fullscreen'}, globals:{viewport:{value:'desktop',isRotated:false}},
  decorators:[Story => <div className="min-h-screen md:flex"><Story /><main id="workspace-preview-content" tabIndex={-1} className="min-w-0 flex-1 p-6 focus-visible:focus-ring sm:p-10"><h1 className="m-0 text-heading font-semibold text-ink">{copy.stories.heading}</h1><p className="mt-4 max-w-reading text-sm leading-6 text-muted">{copy.stories.notice}</p><p className="mt-6 max-w-reading rounded-xl border border-line bg-paper p-6 leading-relaxed text-ink">{copy.stories.content}</p></main></div>],
} satisfies Meta<typeof WorkspaceNavigation>;
export default meta;
type Story = StoryObj<typeof meta>;
export const CustomDestinations: Story = {
  args: {
    authorizedPages: copy.items.map(item => item.id),
    homeHref: '/home?workspace=fixture',
    intakeHref: '/intake?workspace=fixture',
    leadsHref: '/leads?workspace=fixture',
    customersHref: '/customers?workspace=fixture',
    estimatesHref: '/estimates?workspace=fixture',
    invoicesHref: '/invoices?workspace=fixture',
    jobsHref: '/jobs?workspace=fixture',
    calendarHref: '/calendar?workspace=fixture',
    workOrdersHref: '/work-orders?workspace=fixture',
    materialsHref: '/materials?workspace=fixture',
    reportsHref: '/reports?workspace=fixture',
    workflowsHref: '/workflows?workspace=fixture',
    aiConnectionsHref: '/ai-connections?workspace=fixture',
    integrationsHref: '/integrations?workspace=fixture',
    leadCaptureHref: '/lead-capture?workspace=fixture',
    settingsHref: '/settings?workspace=fixture',
  },
  play: async ({ canvasElement }) => {
    const c = await openNavigationIfMobile(canvasElement);
    for (const item of copy.items) {
      await expect(c.getByRole('link', { name: item.label })).toHaveAttribute('href', `${item.href}?workspace=fixture`);
    }
  },
};
export const LeadSettings: Story = { args: { currentPage: 'settings', currentSettingsPage: 'leads', authorizedPages: ['settings', 'lead-settings'], leadSettingsHref: '/settings/leads?workspace=fictional-workspace' }, play: async ({ canvasElement }) => {
  const c = await openNavigationIfMobile(canvasElement); await expect(c.getByRole('link', { name: copy.leadSettings })).toHaveAttribute('aria-current', 'page');
} };
async function openNavigationIfMobile(canvasElement: HTMLElement) {
  const c=within(canvasElement); const button=c.getByLabelText(copy.open);
  if (getComputedStyle(button).display !== 'none') await userEvent.click(button);
  return c;
}
export const Owner: Story = {args: { permissionsHref: '/settings/permissions?workspace=fictional-workspace' }, play:async({canvasElement,args})=>{
  const c=await openNavigationIfMobile(canvasElement);
  await expect(c.getByRole('img',{name:copy.brandName})).toHaveAttribute('src',copy.logoSrc);
  await expect(c.getByRole('link',{name:copy.items.find(item=>item.id==='home')!.label})).toHaveAttribute('aria-current','page');
  await expect(c.getByRole('navigation',{name:copy.management})).toBeVisible();
  // Settings children stay collapsed while the user is outside Settings.
  await expect(c.queryByRole('link',{name:copy.permissions})).not.toBeInTheDocument();
  await userEvent.click(c.getByRole('link',{name:copy.items.find(item=>item.id==='jobs')!.label}));
  await expect(args.onNavigate).toHaveBeenCalledWith('jobs');
}};
export const Admin: Story = {args:{user:{name:copy.stories.name,email:copy.stories.email,role:'admin'},currentPage:'settings'},play:async({canvasElement})=>{
  const c=await openNavigationIfMobile(canvasElement);
  await expect(c.getByRole('link',{name:copy.items.find(item=>item.id==='settings')!.label})).toHaveAttribute('aria-current','page');
}};
export const Field: Story = {args:{authorizedPages:['home','leads','customers','jobs','calendar','estimates','ai-connections'],user:{name:copy.stories.memberName,email:copy.stories.memberEmail,role:'field'},currentPage:'jobs'},play:async({canvasElement})=>{
  const c=await openNavigationIfMobile(canvasElement);
  for (const id of ['calendar','estimates','ai-connections'] as const) {
    const item=copy.items.find(item=>item.id===id)!;
    await expect(c.getByRole('link',{name:item.label})).toHaveAttribute('href',item.href);
  }
  await expect(c.queryByRole('navigation',{name:copy.management})).not.toBeInTheDocument();
  for(const item of copy.items.filter(item=>item.management)) await expect(c.queryByRole('link',{name:item.label})).not.toBeInTheDocument();
}};
export const AccountOptions: Story = {play:async({canvasElement,args})=>{
  const c=await openNavigationIfMobile(canvasElement);
  await userEvent.click(c.getByRole('button',{name:new RegExp(copy.account)}));
  await expect(c.getByRole('button',{name:copy.accountSettings})).toBeVisible();
  await userEvent.click(c.getByRole('button',{name:copy.accountSettings}));
  await expect(args.onAccountSettings).toHaveBeenCalledTimes(1);
  await userEvent.click(c.getByRole('button',{name:new RegExp(copy.account)}));
  await userEvent.click(c.getByRole('button',{name:copy.signOut}));
  await expect(args.onSignOut).toHaveBeenCalledTimes(1);
}};
export const FeatureGuideAction: Story = {
  args: { onFeatureGuide: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = await openNavigationIfMobile(canvasElement);
    const account = canvas.getByRole('button', { name: new RegExp(copy.account) });
    await userEvent.click(account);
    await userEvent.click(canvas.getByRole('button', { name: copy.featureGuide }));
    await expect(args.onFeatureGuide).toHaveBeenCalledTimes(1);
    await expect(account).toHaveFocus();
  },
};
export const Keyboard: Story = {play:async({canvasElement})=>{
  const c=await openNavigationIfMobile(canvasElement); const account=c.getByRole('button',{name:new RegExp(copy.account)});
  account.focus(); await userEvent.keyboard('{Enter}');
  await expect(account).toHaveAttribute('aria-expanded','true');
  await userEvent.tab(); await expect(c.getByRole('button',{name:copy.accountSettings})).toHaveFocus();
  await userEvent.keyboard('{Escape}'); await expect(account).toHaveFocus();
  await expect(account).toHaveAttribute('aria-expanded','false');
}};
export const Mobile: Story = {globals:{viewport:{value:'phone',isRotated:false}}};
export const MobileExpanded: Story = {globals:{viewport:{value:'phone',isRotated:false}},play:async({canvasElement})=>{
  const c=await openNavigationIfMobile(canvasElement);
  await expect(c.getByRole('navigation',{name:copy.navigation})).toBeVisible();
}};
export const LongContent: Story = {args:{workspaceName:copy.stories.longWorkspace,user:{name:copy.stories.longName,email:copy.stories.longEmail,role:'admin'}}};
export const LongContentMobile: Story = {...LongContent,globals:{viewport:{value:'phone',isRotated:false}},play:MobileExpanded.play};

export const Calendar: Story = {args:{currentPage:'calendar'},play:async({canvasElement,args})=>{
  const c=await openNavigationIfMobile(canvasElement); const item=copy.items.find(item=>item.id==='calendar')!;
  await expect(c.getByRole('link',{name:item.label})).toHaveAttribute('aria-current','page');
  await userEvent.click(c.getByRole('link',{name:item.label}));
  await expect(args.onNavigate).toHaveBeenCalledWith('calendar');
}};
export const Estimates: Story = {args:{currentPage:'estimates',estimatesHref:'/estimates?workspace=fictional-workspace'},play:async({canvasElement,args})=>{
  const c=await openNavigationIfMobile(canvasElement); const item=copy.items.find(item=>item.id==='estimates')!;
  const links = c.getAllByRole('link').map(link => link.textContent?.trim());
  await expect(links.indexOf(item.label)).toBeLessThan(links.indexOf('Jobs'));
  await expect(c.getByRole('link',{name:item.label})).toHaveAttribute('aria-current','page');
  await expect(c.getByRole('link',{name:item.label})).toHaveAttribute('href',args.estimatesHref);
  await userEvent.click(c.getByRole('link',{name:item.label}));
  await expect(args.onNavigate).toHaveBeenCalledWith('estimates');
}};
export const Invoices: Story = {
  args: { currentPage: 'invoices', authorizedPages: ['home', 'estimates', 'invoices', 'jobs'], invoicesHref: '/invoices' },
  play: async ({ canvasElement, args }) => {
    const c = await openNavigationIfMobile(canvasElement);
    const links = c.getAllByRole('link').map(link => link.textContent?.trim());
    const invoice = c.getByRole('link', { name: 'Invoices' });
    await expect(links.indexOf('Estimates')).toBeLessThan(links.indexOf('Invoices'));
    await expect(links.indexOf('Invoices')).toBeLessThan(links.indexOf('Jobs'));
    await expect(invoice).toHaveAttribute('href', '/invoices');
    await expect(invoice).toHaveAttribute('aria-current', 'page');
    invoice.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledWith('invoices');
    await expect(c.getByLabelText(copy.open)).toHaveAttribute('aria-expanded', 'false');
  },
};
export const InvoicesDenied: Story = {
  tags: ['!dev'],
  args: { authorizedPages: ['home'], availablePages: ['home', 'invoices'] },
  play: async ({ canvasElement }) => {
    const c = await openNavigationIfMobile(canvasElement);
    await expect(c.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument();
    await expect(c.queryByRole('button', { name: /Invoices/ })).not.toBeInTheDocument();
  },
};
export const InvoicesUnavailable: Story = {
  tags: ['!dev'],
  args: { authorizedPages: ['home', 'invoices'], availablePages: ['home'] },
  play: async ({ canvasElement }) => {
    const c = await openNavigationIfMobile(canvasElement);
    await expect(c.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument();
    await expect(c.getByRole('button', { name: `Invoices ${copy.unavailable}` })).toBeDisabled();
  },
};
export const EstimateSettings: Story = {args:{
  currentPage:'settings',
  currentSettingsPage:'estimates',
  authorizedPages:['home','settings','estimate-settings'],
  estimateSettingsHref:'/settings/estimates?workspace=fictional-workspace',
},play:async({canvasElement,args})=>{
  const c=await openNavigationIfMobile(canvasElement);
  const link=c.getByRole('link',{name:copy.estimateSettings});
  await expect(link).toHaveAttribute('aria-current','page');
  await expect(link).toHaveAttribute('href',args.estimateSettingsHref);
}};
export const EstimateSettingsDenied: Story = {args:{
  currentPage:'settings',
  authorizedPages:['home','settings'],
  estimateSettingsHref:undefined,
},play:async({canvasElement})=>{
  const c=await openNavigationIfMobile(canvasElement);
  await expect(c.queryByRole('link',{name:copy.estimateSettings})).not.toBeInTheDocument();
}};
export const Office:Story={args:{user:{name:copy.stories.name,email:copy.stories.email,role:'office'},authorizedPages:['home','leads','jobs','calendar','estimates','reports','campaigns']}};
export const DeniedCapabilities:Story={args:{authorizedPages:['home']},play:async({canvasElement})=>{const c=await openNavigationIfMobile(canvasElement);await expect(c.queryByRole('link',{name:copy.items.find(item=>item.id==='campaigns')!.label})).not.toBeInTheDocument();await expect(c.queryByRole('navigation',{name:copy.management})).not.toBeInTheDocument();}};

export const LeadCapture: Story = {
  args: { currentPage: 'campaigns' },
  play: async ({ canvasElement, args }) => {
    const c = await openNavigationIfMobile(canvasElement);
    const item = copy.items.find(item => item.id === 'campaigns')!;
    const link = c.getByRole('link', { name: item.label });
    await expect(link).toHaveAttribute('href', item.href);
    await expect(link).toHaveAttribute('aria-current', 'page');
    link.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledWith(item.id);
    await expect(c.getByLabelText(copy.open)).toHaveAttribute('aria-expanded', 'false');
  },
};
export const LeadCaptureMobile: Story = { ...LeadCapture, globals: { viewport: { value: 'phone', isRotated: false } } };
export const LeadCaptureComingSoon: Story = {
  args: { availablePages: ['home'], authorizedPages: ['home', 'campaigns'] },
  play: async ({ canvasElement }) => {
    const c = await openNavigationIfMobile(canvasElement);
    const item = copy.items.find(item => item.id === 'campaigns')!;
    await expect(c.getByRole('button', { name: `${item.label} ${copy.unavailable}` })).toBeDisabled();
    await expect(c.queryByRole('link', { name: item.label })).not.toBeInTheDocument();
  },
};

export const WorkspaceSettings: Story = {
  args: { currentPage: 'settings', authorizedPages: ['home', 'settings'], availablePages: ['home', 'settings'], settingsHref: '/settings?workspace=fictional-workspace', permissionsHref: '/settings/permissions?workspace=fictional-workspace' },
  play: async ({ canvasElement, args }) => {
    const c = await openNavigationIfMobile(canvasElement);
    await expect(c.getByRole('link', { name: copy.items.find(item => item.id === 'settings')!.label })).toHaveAttribute('href', args.settingsHref);
    await expect(c.getByRole('link', { name: copy.items.find(item => item.id === 'settings')!.label })).toHaveAttribute('aria-current', 'page');
  },
};

export const SettingsPermissions: Story = {
  args: { ...WorkspaceSettings.args, permissionsHref: '/settings/permissions?workspace=fictional-workspace', currentSettingsPage: 'permissions' },
  play: async ({ canvasElement, args }) => {
    const c = await openNavigationIfMobile(canvasElement);
    const settings = c.getByRole('link', { name: copy.items.find(item => item.id === 'settings')!.label });
    await expect(settings).not.toHaveAttribute('aria-current');
    const permissions = c.getByRole('link', { name: copy.permissions });
    await expect(permissions).toHaveAttribute('href', args.permissionsHref);
    await expect(permissions).toHaveAttribute('aria-current', 'page');
    settings.focus();
    await userEvent.tab();
    await expect(permissions).toHaveFocus();
  },
};
export const SettingsWithoutPermissions: Story = {
  args: { ...WorkspaceSettings.args, permissionsHref: undefined, user: { name: copy.stories.name, email: copy.stories.email, role: 'admin' } },
  play: async ({ canvasElement }) => {
    const c = await openNavigationIfMobile(canvasElement);
    await expect(c.queryByRole('link', { name: copy.permissions })).not.toBeInTheDocument();
  },
};

export const AIUsageSettings: Story = {
  args: { ...WorkspaceSettings.args, aiUsageHref: '/settings/ai-usage?workspace=fictional-workspace', currentSettingsPage: 'ai-usage' },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await openNavigationIfMobile(canvasElement);
    const usage = c.getByRole('link', { name: copy.aiUsage });
    await expect(usage).toHaveAttribute('href', args.aiUsageHref);
    await expect(usage).toHaveAttribute('aria-current', 'page');
    await expect(c.getByRole('link', { name: copy.permissions })).not.toHaveAttribute('aria-current');
  },
};

export const AccountSettings: Story = {
  args: { ...WorkspaceSettings.args, accountHref: '/settings/account?workspace=fictional-workspace', currentSettingsPage: 'account' },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await openNavigationIfMobile(canvasElement);
    const account = c.getByRole('link', { name: copy.accountPage });
    await expect(account).toHaveAttribute('href', args.accountHref);
    await expect(account).toHaveAttribute('aria-current', 'page');
    await expect(c.getByRole('link', { name: copy.items.find(item => item.id === 'settings')!.label })).not.toHaveAttribute('aria-current');
  },
};

const calendarLabel = copy.items.find(item => item.id === 'calendar')!.label;
export const CalendarGantt: Story = {
  args: { currentPage: 'calendar', currentCalendarPage: 'gantt', calendarHref: '/calendar?workspace=fictional-workspace', ganttHref: '/calendar/gantt?workspace=fictional-workspace' },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const gantt = c.getByRole('link', { name: copy.ganttChart });
    await expect(gantt).toHaveAttribute('href', args.ganttHref);
    await expect(gantt).toHaveAttribute('aria-current', 'page');
    await expect(c.getByRole('link', { name: calendarLabel })).not.toHaveAttribute('aria-current');
  },
};
export const CalendarWithoutGantt: Story = {
  args: { currentPage: 'calendar', ganttHref: undefined },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.queryByRole('link', { name: copy.ganttChart })).not.toBeInTheDocument();
    await expect(c.getByRole('link', { name: calendarLabel })).toHaveAttribute('aria-current', 'page');
  },
};
export const JobNotifications: Story = { args: { currentPage: 'settings', currentSettingsPage: 'job-notifications', jobNotificationsHref: '/settings/job-notifications?workspace=fictional-workspace' }, play: async ({ canvasElement }) => { const c = await openNavigationIfMobile(canvasElement); await expect(c.getByRole('link', { name: copy.jobNotifications })).toHaveAttribute('aria-current', 'page'); } };
export const NoJobNotifications: Story = { args: { currentPage: 'settings', notificationsHref: '/settings/notifications?workspace=fictional-workspace' }, play: async ({ canvasElement }) => { const c = await openNavigationIfMobile(canvasElement); await expect(c.queryByRole('link', { name: copy.jobNotifications })).not.toBeInTheDocument(); } };

export const Integrations: Story = {
  args: { currentPage: 'integrations', authorizedPages: ['home', 'integrations', 'settings'], integrationsHref: '/integrations?workspace=fixture' },
  play: async ({ canvasElement, args }) => {
    const canvas = await openNavigationIfMobile(canvasElement);
    const management = within(canvas.getByRole('navigation', { name: copy.management }));
    const link = management.getByRole('link', { name: 'Integrations' });
    await expect(link).toHaveAttribute('href', args.integrationsHref);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await userEvent.click(link);
    await expect(args.onNavigate).toHaveBeenCalledWith('integrations');
  },
};
