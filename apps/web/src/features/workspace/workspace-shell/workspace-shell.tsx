"use client";
import { useRouter } from "next/navigation";
import {
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { removeOtherWorkspaceQueries } from "../../api/api-query";
import {
  AssistantPanel,
  FormFeedback,
  HelpOutlineOutlined,
  WorkspaceNavigation,
  type WorkspaceNavigationAuthorizedPage,
  type WorkspaceNavigationProps,
} from "@salesmora/ui";
import { ConnectedNotificationMenu } from "../../notifications/notification-menu/connected-notification-menu";
import { ConnectedAssistant } from "../../assistant/connected-assistant/connected-assistant";
import {
  WorkspaceAssistantProvider,
  type AssistantPageContext,
} from "../../assistant/workspace-assistant/workspace-assistant";
import type { ChatSurfaceKey, WorkflowDefinition } from "@salesmora/contracts";
import { workspaceShellData as copy } from "./workspace-shell.data";
import { ProtectedFooter } from "../../public-site/site-footer/protected-footer";
import { FeatureGuide } from "../../onboarding/feature-guide/feature-guide";
import { useWorkspaceFeatureGuide } from "../../onboarding/feature-guide/workspace-feature-guide";
export interface WorkspaceShellProps {
  currentPage?: WorkspaceNavigationProps["currentPage"];
  currentSettingsPage?: WorkspaceNavigationProps["currentSettingsPage"];
  currentCalendarPage?: WorkspaceNavigationProps["currentCalendarPage"];
  ganttAvailable?: boolean;
  jobNotificationsAvailable?: boolean;
  permissionsAvailable?: boolean;
  billingAvailable?: boolean;
  workspaceId: string;
  workspaceName: string;
  user: WorkspaceNavigationProps["user"];
  title?: string;
  description?: string;
  contentWidth?: "standard" | "full";
  authorizedPages?: readonly WorkspaceNavigationAuthorizedPage[];
  assistantAvailable?: boolean;
  chatEnabled?: boolean;
  chatSurface?: ChatSurfaceKey;
  workflowRecipes?: readonly WorkflowDefinition["kind"][];
  chatContext?: AssistantPageContext;
  printChromeHidden?: boolean;
  featureGuideDisabled?: boolean;
  onSignOut: () => Promise<void>;
  children: ReactNode;
  /** Home can place its welcome beside the canonical notifications, above the assistant. */
  beforeAssistant?: (notifications: ReactNode) => ReactNode;
}
export function WorkspaceShell({
  currentPage = "home",
  currentSettingsPage,
  currentCalendarPage,
  ganttAvailable = false,
  jobNotificationsAvailable = false,
  permissionsAvailable = false,
  billingAvailable = false,
  workspaceId,
  workspaceName,
  user,
  title,
  description,
  contentWidth = "standard",
  onSignOut,
  children,
  authorizedPages = [],
  assistantAvailable = false,
  chatEnabled = false,
  chatSurface = "home",
  workflowRecipes = [],
  chatContext,
  printChromeHidden = false,
  featureGuideDisabled = false,
  beforeAssistant,
}: WorkspaceShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const content = useRef<HTMLElement>(null);
  const featureGuide = useWorkspaceFeatureGuide(
    user.role,
    {
      pages: authorizedPages,
      billing: billingAvailable,
      permissions: permissionsAvailable,
    },
    featureGuideDisabled || printChromeHidden,
  );
  useLayoutEffect(() => {
    removeOtherWorkspaceQueries(queryClient, workspaceId);
  }, [queryClient, workspaceId]);
  // Every active teammate can open personal settings; business settings still authorize independently.
  const accountHref = `/settings/account?workspace=${encodeURIComponent(workspaceId)}`;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  function signOut() {
    if (pending) return;
    setError(false);
    queryClient.clear();
    startTransition(async () => {
      try {
        await onSignOut();
      } catch {
        setError(true);
      }
    });
  }
  const headerActions = (
    <div className="flex items-center gap-3">
      <ConnectedNotificationMenu
        key={workspaceId}
        workspaceId={workspaceId}
        workspaceName={workspaceName}
      />
      <a
        href={`/help?workspace=${encodeURIComponent(workspaceId)}`}
        aria-label={copy.help}
        title={copy.help}
        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-paper px-3 py-2 text-primary hover:bg-canvas focus-visible:focus-ring"
      >
        <HelpOutlineOutlined aria-hidden="true" />
      </a>
    </div>
  );
  return (
    <WorkspaceAssistantProvider
      key={workspaceId}
      enabled={assistantAvailable && chatEnabled}
      initialPageContext={chatContext}
    >
      <div
        className={`min-h-screen md:flex ${printChromeHidden ? "print:min-h-0" : ""}`}
      >
        <div
          className={printChromeHidden ? "contents print:hidden" : "contents"}
        >
          <WorkspaceNavigation
            jobNotificationsHref={
              jobNotificationsAvailable
                ? `/settings/job-notifications?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            ganttHref={
              ganttAvailable
                ? `/calendar/gantt?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            currentCalendarPage={currentCalendarPage}
            notificationsHref={`/settings/notifications?workspace=${encodeURIComponent(workspaceId)}`}
            accountHref={accountHref}
            billingHref={
              billingAvailable
                ? `/settings/billing?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            aiUsageHref={
              user.role === "owner"
                ? `/settings/ai-usage?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            workspaceName={workspaceName}
            user={user}
            currentPage={currentPage}
            currentSettingsPage={currentSettingsPage}
            permissionsHref={
              permissionsAvailable
                ? `/settings/permissions?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            contentId={copy.contentId}
            homeHref={`/home?workspace=${encodeURIComponent(workspaceId)}`}
            calendarHref={`/calendar?workspace=${encodeURIComponent(workspaceId)}`}
            estimatesHref={`/estimates?workspace=${encodeURIComponent(workspaceId)}`}
            invoicesHref={`/invoices?workspace=${encodeURIComponent(workspaceId)}`}
            aiConnectionsHref={`/ai-connections?workspace=${encodeURIComponent(workspaceId)}`}
            integrationsHref={`/integrations?workspace=${encodeURIComponent(workspaceId)}`}
            workflowsHref={`/workflows?workspace=${encodeURIComponent(workspaceId)}`}
            reportsHref={`/reports?workspace=${encodeURIComponent(workspaceId)}`}
            servicesSettingsHref={
              authorizedPages.includes("service-settings")
                ? `/settings/services?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            teamSettingsHref={
              authorizedPages.includes("team-settings")
                ? `/settings/team?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            leadSettingsHref={
              authorizedPages.includes("lead-settings")
                ? `/settings/leads?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            estimateSettingsHref={
              authorizedPages.includes("estimate-settings")
                ? `/settings/estimates?workspace=${encodeURIComponent(workspaceId)}`
                : undefined
            }
            jobsHref={`/jobs?workspace=${encodeURIComponent(workspaceId)}`}
            workOrdersHref={`/work-orders?workspace=${encodeURIComponent(workspaceId)}`}
            materialsHref={`/materials?workspace=${encodeURIComponent(workspaceId)}`}
            customersHref={`/customers?workspace=${encodeURIComponent(workspaceId)}`}
            leadCaptureHref={`/lead-capture?workspace=${encodeURIComponent(workspaceId)}`}
            leadsHref={`/leads?workspace=${encodeURIComponent(workspaceId)}`}
            settingsHref={`/settings?workspace=${encodeURIComponent(workspaceId)}`}
            intakeHref={`/intake?workspace=${encodeURIComponent(workspaceId)}`}
            availablePages={[
              "intake",
              "campaigns",
              "home",
              "leads",
              "customers",
              "jobs",
              "work-orders",
              "materials",
              "workflows",
              "calendar",
              "estimates",
              "invoices",
              "reports",
              "ai-connections",
              "integrations",
              "settings",
            ]}
            authorizedPages={[
              ...authorizedPages.filter((page) => page !== "settings"),
              "settings",
            ]}
            accountSettingsAvailable
            signingOut={pending}
            onAccountSettings={() => router.push(accountHref)}
            onFeatureGuide={
              featureGuide.available ? featureGuide.replay : undefined
            }
            onSignOut={signOut}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <main
            ref={content}
            id={copy.contentId}
            tabIndex={-1}
            className={`min-w-0 flex-1 px-6 py-8 pb-28 focus-visible:focus-ring sm:px-10 md:py-10 md:pb-28 ${printChromeHidden ? "print:p-0 print:pb-0" : ""}`}
          >
            <div
              className={`mx-auto w-full ${contentWidth === "standard" ? "max-w-4xl" : ""}`}
            >
              {beforeAssistant ? (
                beforeAssistant(headerActions)
              ) : (
                <div
                  className={`mb-6 flex justify-end ${printChromeHidden ? "print:hidden" : ""}`}
                >
                  {headerActions}
                </div>
              )}
              {assistantAvailable &&
                (chatEnabled ? (
                  <ConnectedAssistant
                    key={workspaceId}
                    workspaceId={workspaceId}
                    surfaceKey={chatSurface}
                    workflowRecipes={workflowRecipes}
                  />
                ) : (
                  <AssistantPanel
                    sendDisabled
                    badge={copy.assistant.badge}
                    onSend={async () => ({
                      ok: false,
                      message: copy.assistant.unavailable,
                    })}
                  />
                ))}
              {title && (
                <header
                  className={`mb-8 ${printChromeHidden ? "print:hidden" : ""}`}
                >
                  <h1 className="m-0 text-heading font-semibold text-ink sm:text-heading-lg">
                    {title}
                  </h1>
                  {description && (
                    <p className="mb-0 mt-3 text-base leading-relaxed text-muted">
                      {description}
                    </p>
                  )}
                </header>
              )}
              {error && (
                <div className="mb-6">
                  <FormFeedback
                    kind="error"
                    title={copy.signOutErrorTitle}
                    message={copy.signOutError}
                  />
                </div>
              )}
              {children}
            </div>
          </main>
          <ProtectedFooter context="workspace" />
        </div>
      </div>
      <FeatureGuide
        slides={featureGuide.slides}
        open={featureGuide.open}
        onClose={() => {
          featureGuide.close();
          if (document.activeElement === document.body)
            content.current?.focus({ preventScroll: true });
        }}
      />
    </WorkspaceAssistantProvider>
  );
}
