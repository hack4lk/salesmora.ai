import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { WorkspaceShell } from './workspace-shell';
import { HelpRoute } from '../../help/help-page/help-route';
import { helpPageData } from '../../help/help-page/help-page.data';
import { workspaceShellData as copy } from './workspace-shell.data';
import { workspaceNavigationData as nav } from '../../../../../../packages/ui/src/layout/workspace-navigation/workspace-navigation.data';
const meta = {
  title:'Workspace/WorkspaceShell',component:WorkspaceShell,parameters:{layout:'fullscreen'},globals:{viewport:{value:'desktop',isRotated:false}},
  args:{authorizedPages:['home','leads'],assistantAvailable:true,workspaceId:'fictional-workspace',workspaceName:copy.stories.workspace,user:{name:copy.stories.name,email:copy.stories.email,role:'owner'},title:copy.stories.title,description:copy.stories.description,onSignOut:fn(async()=>{}),children:<section className="rounded-xl border border-line bg-paper p-6 text-ink">{copy.stories.content}</section>},
} satisfies Meta<typeof WorkspaceShell>;
export default meta;
type Story = StoryObj<typeof meta>;
async function openAccount(canvasElement:HTMLElement) {
  const c=within(canvasElement); const toggle=c.queryByRole('button',{name:nav.open});
  if(toggle)await userEvent.click(toggle);
  await userEvent.click(c.getByRole('button',{name:new RegExp(nav.account)}));
  return c;
}
export const Owner: Story = {play:async({canvasElement,args})=>{
  const c=await openAccount(canvasElement);
  await expect(c.getByRole('main')).toContainElement(c.getByRole('heading',{level:1}));
  await expect(c.getByRole('link',{name:nav.items[0].label})).toHaveAttribute('href','/home?workspace=fictional-workspace');
  await expect(c.getByRole('link',{name:'Leads'})).toHaveAttribute('href','/leads?workspace=fictional-workspace');
  for(const item of nav.items.filter(item=>!['home','leads'].includes(item.id)))await expect(c.queryByRole('button',{name:`${item.label} ${nav.unavailable}`})).not.toBeInTheDocument();
  await expect(c.getByRole('button',{name:nav.accountSettings})).toBeEnabled();
  await userEvent.click(c.getByRole('button',{name:nav.signOut}));
  await expect(args.onSignOut).toHaveBeenCalledTimes(1);
}};
export const Admin: Story = {args:{user:{...meta.args.user,role:'admin'}}};
export const FullWidth: Story = {args:{contentWidth:'full'}};
export const ReportsNavigation: Story = {
  args: { authorizedPages: ['home', 'reports'] },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement), toggle = c.queryByRole('button', { name: nav.open });
    if (toggle) await userEvent.click(toggle);
    await expect(c.getByRole('link', { name: 'Reports' })).toHaveAttribute('href', '/reports?workspace=fictional-workspace');
  },
};
export const InvoicesNavigation: Story = {
  tags: ['!dev'],
  args: { authorizedPages: ['home', 'invoices'], currentPage: 'invoices', assistantAvailable: false },
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = (input, init) => String(input).startsWith('/api/notifications?')
      ? Promise.resolve(Response.json({ items: [], unreadCount: 0, hasMore: false, page: 1 }))
      : original(input, init);
    return () => { globalThis.fetch = original; };
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement), toggle = c.queryByRole('button', { name: nav.open });
    if (toggle) await userEvent.click(toggle);
    const link = c.getByRole('link', { name: 'Invoices' });
    await expect(link).toHaveAttribute('href', '/invoices?workspace=fictional-workspace');
    await expect(link).toHaveAttribute('aria-current', 'page');
  },
};
export const InvoicesNavigationDenied: Story = {
  tags: ['!dev'],
  args: { authorizedPages: ['home'], assistantAvailable: false },
  beforeEach: InvoicesNavigation.beforeEach,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement), toggle = c.queryByRole('button', { name: nav.open });
    if (toggle) await userEvent.click(toggle);
    await expect(c.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument();
    await expect(c.queryByRole('button', { name: /Invoices/ })).not.toBeInTheDocument();
  },
};
export const Field: Story = {args:{user:{...meta.args.user,role:'field'}},play:async({canvasElement})=>{
  const c=within(canvasElement); const toggle=c.queryByRole('button',{name:nav.open}); if(toggle)await userEvent.click(toggle);
  await expect(c.getByRole('link',{name:'Settings'})).toHaveAttribute('href','/settings?workspace=fictional-workspace');
  for(const item of nav.items.filter(item=>['reports','campaigns'].includes(item.id)))await expect(c.queryByRole('button',{name:`${item.label} ${nav.unavailable}`})).not.toBeInTheDocument();
}};
export const Mobile: Story = {globals:{viewport:{value:'phone',isRotated:false}}};
export const Footer: Story = {beforeEach:()=>{
  const original=globalThis.fetch;
  globalThis.fetch=(input,init)=>String(input).startsWith('/api/notifications?')
    ? Promise.resolve(Response.json({items:[],unreadCount:0,hasMore:false,page:1}))
    : original(input,init);
  return ()=>{globalThis.fetch=original;};
},play:async({canvasElement})=>{
  const c=within(canvasElement), footer=within(c.getByRole('contentinfo'));
  await expect(footer.getByText(/SalesMora is a product of Karpuk Creative, LLC/)).toBeVisible();
  await expect(footer.getByRole('link',{name:'Terms of Service'})).toHaveAttribute('href','/terms');
  await expect(footer.getByRole('link',{name:'Privacy Policy'})).toHaveAttribute('href','/privacy');
  await expect(footer.getByRole('link',{name:'Contact & support'})).toHaveAttribute('href','mailto:info@karpukcreative.com');
}};
export const FooterMobile: Story = {globals:{viewport:{value:'phone',isRotated:false}},beforeEach:Footer.beforeEach,play:Footer.play};
export const HelpPage: Story = {
  args: { currentPage: null, assistantAvailable: false, title: undefined, description: undefined, featureGuideDisabled: true, children: <HelpRoute workspaceId="fictional-workspace" /> },
  beforeEach: Footer.beforeEach,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const help = c.getByRole('link', { name: copy.help });
    await expect(help).toHaveAttribute('href', '/help?workspace=fictional-workspace');
    const actions = help.parentElement;
    if (!actions) throw Error('Help link is missing its header actions');
    await expect(within(actions).getByRole('button', { name: /Open notifications/ })).toBeVisible();
    await expect(c.getByRole('heading', { level: 1, name: helpPageData.title })).toBeVisible();
    await expect(c.getByText(helpPageData.unavailable)).toBeVisible();
    await expect(c.getByRole('button', { name: 'Ask assistant' })).toBeDisabled();
    await expect(c.queryByRole('button', { name: 'SalesMora assistant How can I help?' })).not.toBeInTheDocument();
  },
};
export const HelpPageMobile: Story = { ...HelpPage, globals: { viewport: { value: 'phone', isRotated: false } } };
export const HelpInHomeHeader: Story = {
  args: {
    beforeAssistant: actions => <header className="mb-6 flex flex-wrap items-center justify-between gap-4"><h1 className="m-0 text-heading font-semibold text-ink">{copy.stories.title}</h1>{actions}</header>,
    title: undefined,
  },
  beforeEach: Footer.beforeEach,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const help = c.getByRole('link', { name: copy.help });
    await expect(help).toHaveAttribute('href', '/help?workspace=fictional-workspace');
    await expect(help.closest('header')).toContainElement(c.getByRole('heading', { level: 1 }));
  },
};
export const SignOutPending: Story = {args:{onSignOut:fn(()=>new Promise<void>(()=>{}))},play:async({canvasElement,args})=>{
  const c=await openAccount(canvasElement);
  await userEvent.click(c.getByRole('button',{name:nav.signOut}));
  await expect(c.getByRole('button',{name:nav.signingOut})).toBeDisabled();
  await expect(args.onSignOut).toHaveBeenCalledTimes(1);
}};
export const SignOutError: Story = {args:{onSignOut:fn(async()=>{throw Error('Preview failure');})},play:async({canvasElement})=>{
  const c=await openAccount(canvasElement);await userEvent.click(c.getByRole('button',{name:nav.signOut}));
  await expect(c.getByRole('alert')).toHaveAccessibleDescription(copy.signOutError);
  await expect(c.getByRole('button',{name:nav.signOut})).toBeEnabled();
}};
