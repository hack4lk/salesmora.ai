import { settingsOverviewData as copy } from './settings-overview.data';
import { BusinessProfileCard, type BusinessProfile, type SaveBusinessProfile } from './business-profile-card';

export interface SettingsOverviewProps {
  workspaceName: string;
  profile: BusinessProfile | null;
  saveBusinessProfileAction?: SaveBusinessProfile;
  permissionsHref?: string;
  aiUsageHref?: string;
  workOrdersHref?: string;
  estimatesHref?: string;
  leadsSettingsHref?: string;
  jobNotificationsHref?: string;
  billingHref?: string;
  accountHref?: string;
  servicesSettingsHref?: string;
  teamSettingsHref?: string;
}

export function SettingsOverview({ workspaceName, profile, saveBusinessProfileAction, servicesSettingsHref, teamSettingsHref, jobNotificationsHref, workOrdersHref, estimatesHref, leadsSettingsHref, permissionsHref, aiUsageHref, billingHref, accountHref }: SettingsOverviewProps) {
  const cards = [
    { id: 'team', href: teamSettingsHref, title: 'Team', description: 'Manage workspace access, member availability, and work ZIP codes.', link: 'View team' },
    { id: 'services', href: servicesSettingsHref, title: copy.servicesTitle, description: copy.servicesDescription, link: copy.viewServices },
    { id: 'account', href: accountHref, title: copy.accountTitle, description: copy.accountDescription, link: copy.viewAccount },
    { id: 'billing', href: billingHref, title: copy.billingTitle, description: copy.billingDescription, link: copy.viewBilling },
    { id: 'ai-usage', href: aiUsageHref, title: copy.aiUsageTitle, description: copy.aiUsageDescription, link: copy.viewAIUsage, ownerOnly: true },
    { id: 'job-notifications', href: jobNotificationsHref, title: copy.jobNotificationsTitle, description: copy.jobNotificationsDescription, link: copy.viewJobNotifications },
    { id: 'leads', href: leadsSettingsHref, title: copy.leadsTitle, description: copy.leadsDescription, link: copy.viewLeads },
    { id: 'estimates', href: estimatesHref, title: copy.estimatesTitle, description: copy.estimatesDescription, link: copy.viewEstimates },
    { id: 'work-orders', href: workOrdersHref, title: copy.workOrdersTitle, description: copy.workOrdersDescription, link: copy.viewWorkOrders },
    { id: 'permissions', href: permissionsHref, title: copy.permissionsTitle, description: copy.permissionsDescription, link: copy.managePermissions, ownerOnly: true },
  ].filter(card => card.href);
  return <div className="grid min-w-0 gap-6">
    <header><p className="m-0 text-xs font-bold tracking-widest text-muted uppercase">{copy.eyebrow}</p><h1 className="mb-0 mt-3 text-heading font-semibold text-ink sm:text-heading-lg">{copy.title}</h1><p className="mb-0 mt-2 text-sm font-semibold text-muted wrap-anywhere">{workspaceName}</p><p className="mb-0 mt-4 text-base leading-relaxed text-muted">{copy.description}</p></header>
    {profile && <BusinessProfileCard profile={profile} saveAction={saveBusinessProfileAction} />}
    {cards.length > 0 && <div className="grid min-w-0 gap-4 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
      {cards.map(card => <section key={card.id} aria-labelledby={`${card.id}-settings-title`} className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-line bg-paper p-5 md:flex-row md:items-center md:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`${card.id}-settings-title`} className="m-0 text-lg font-semibold text-ink">{card.title}</h2>
            {card.ownerOnly && <span className="shrink-0 rounded-full bg-canvas px-3 py-1 text-xs font-semibold text-primary">{copy.ownerOnly}</span>}
          </div>
          <p className="mb-0 mt-2 text-sm leading-6 text-muted">{card.description}</p>
        </div>
        <a href={card.href} className="seafoam-action inline-flex min-h-11 max-w-full items-center justify-center self-start rounded-xl px-4 py-3 text-center text-sm font-semibold wrap-anywhere hover:bg-none hover:bg-seafoam-dark focus-visible:focus-ring md:max-w-[45%] md:shrink-0 md:self-center">{card.link}</a>
      </section>)}
    </div>}
  </div>;
}
