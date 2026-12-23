"use client";
import { ConnectedWorkflowDraft } from "../../workflows/connected-workflow-draft";
import { automationExamplesFor } from "../../workflows/workflow-automation-examples";
import { WorkflowAutomationGuide } from "../../workflows/workflow-automation-guide";
import { ApiQueryScopeBoundary, useApiQueryScope, useApiViewerId } from "../../api/api-query-provider";
import { ConnectedCaptureSource } from '../capture-result/connected-capture-source';
import { ConnectedCaptureSetup } from '../capture-result/connected-capture-setup';
import type { CaptureAssistantProposalTicket, WorkflowDefinition } from '@salesmora/contracts';
import { ConnectedCaptureRead } from '../capture-result/connected-capture-read';
import type { CaptureChatTicket } from '@salesmora/contracts';
import { ConnectedCalendarSchedule } from '../calendar-schedule-draft-card/connected-calendar-schedule';
import { ConnectedCalendarResult } from "../calendar-results-card/connected-calendar-result";
import { ConnectedReportResult } from '../report-result/connected-report-result';
import { ReportResult } from '../report-result/report-result';
import { ConnectedCustomerResult } from "../customer-result/customer-result";
import { ConnectedWorkOrderResult } from "../work-order-result/work-order-result";
import { ConnectedEstimateResult } from "../estimate-result/estimate-result";
import { ConnectedEstimateDraft } from "../estimate-result/estimate-draft-result";
import { ConnectedEstimateSharing } from "../estimate-result/estimate-sharing-result";
import { ConnectedEstimateDecision } from "../estimate-result/estimate-decision-result";
import { ConnectedEstimateDraftAction } from "../estimate-result/estimate-draft-action-result";
import { ConnectedEstimateVoid } from "../estimate-result/estimate-void-result";
import { ConnectedInvoiceVoid } from "../invoice-result/invoice-void-result";
import { ConnectedInvoicePayment } from "../invoice-result/invoice-payment-result";
import { ConnectedInvoiceIssue } from "../invoice-result/invoice-issue-result";
import { ConnectedInvoiceSend } from "../invoice-result/invoice-send-result";
import { ConnectedInvoiceConversion } from "../invoice-result/invoice-conversion-result";
import { ConnectedInvoiceDraft } from "../invoice-result/invoice-draft-result";
import { ConnectedEstimateArchive } from "../estimate-result/estimate-archive-result";
import { ConnectedEstimateDraftDelete } from "../estimate-result/estimate-draft-delete-result";
import { ConnectedEstimateConversion } from "../estimate-result/estimate-convert-result";
import type {
  CustomerChatResult,
  CalendarChatResult,
  CalendarProposalTicket,
  WorkOrderChatResult,
  EstimateChatResult,
  EstimateDraftChatView,
  EstimateShareChatTicket,
  EstimateDecisionChatTicket,
  EstimateDraftActionChatTicket,
  EstimateVoidChatTicket,
  InvoiceVoidChatTicket,
  InvoicePaymentChatTicket,
  InvoiceIssueChatTicket,
  InvoiceSendChatTicket,
  InvoiceConversionChatTicket,
  InvoiceDraftChatTicket,
  EstimateArchiveChatTicket,
  EstimateDraftDeleteChatTicket,
  EstimateConversionChatTicket,
  ReportAssistantTicket,
} from "@salesmora/contracts";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiQueryKeys, isApiAccessError, removeDeniedApiQueries } from "../../api/api-query";
import { ApiRequestError } from "../../api/api-request";
import { assistantCancelOptions, assistantHistoryOptions, assistantLeadActionOptions, assistantLeadNavigationOptions } from "../assistant-queries";
import { invalidateLeadQueries } from "../../leads/leads-page/lead-queries";
import { invalidateWorkspaceResources } from "../../api/api-read-options";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AssistantPanel,
  type AssistantMessage,
  type AssistantPanelProps,
} from "@salesmora/ui";
import {
  chatReplayResponseSchema,
  type ChatSurfaceKey,
  type ChatTurnRequest,
} from "@salesmora/contracts";
import { useWorkspaceAssistant } from "../workspace-assistant/workspace-assistant";
import { readChatStream } from "../chat-stream";
import { connectedAssistantData as copy } from "./connected-assistant.data";
const storageKey = (workspaceId: string) => `salesmora-chat:${workspaceId}`;
const rememberedThread = (workspaceId: string) => {
  try {
    return sessionStorage.getItem(storageKey(workspaceId)) ?? undefined;
  } catch {
    return undefined;
  }
};
const rememberThread = (workspaceId: string, id?: string) => {
  try {
    if (id) sessionStorage.setItem(storageKey(workspaceId), id);
    else sessionStorage.removeItem(storageKey(workspaceId));
  } catch {}
};
interface ConnectedAssistantProps {
  workspaceId: string;
  surfaceKey: ChatSurfaceKey;
  workflowRecipes?: readonly WorkflowDefinition["kind"][];
  renderPanel?: (props: AssistantPanelProps) => ReactNode;
}
export function ConnectedAssistant(props: ConnectedAssistantProps) {
  const viewerId = useApiViewerId();
  return <ApiQueryScopeBoundary scope={{ viewerId, workspaceId: props.workspaceId }}>
    <AssistantContent key={`${viewerId}:${props.workspaceId}:${props.surfaceKey === 'help' ? 'help' : 'general'}`} {...props}/>
  </ApiQueryScopeBoundary>;
}
function AssistantContent({
  workspaceId,
  surfaceKey,
  workflowRecipes = [],
  renderPanel,
}: ConnectedAssistantProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const scope = useApiQueryScope();
  const conversationKey = surfaceKey === 'help' ? `help:${scope.viewerId}:${workspaceId}` : workspaceId;
  const { mutateAsync: cancelTurn } = useMutation(assistantCancelOptions());
  const { mutateAsync: navigateLead } = useMutation(assistantLeadNavigationOptions());
  const { mutateAsync: decideLead } = useMutation(assistantLeadActionOptions(queryClient, scope));
  const sharedAssistant = useWorkspaceAssistant();
  const workspaceAssistant = surfaceKey === 'help' ? undefined : sharedAssistant;
  const captureSaved = useCallback(() => { router.refresh(); }, [router]);
  const setAssistantStatus = workspaceAssistant?.setStatus;
  const [pendingContextLabel, setPendingContextLabel] = useState<string>();
  const [messages, setMessages] = useState<
    (AssistantMessage & {
      customerResult?: CustomerChatResult;
      calendarResult?: CalendarChatResult;
      captureSource?: CaptureAssistantProposalTicket;
      captureSetup?: CaptureAssistantProposalTicket;
      captureResult?: CaptureChatTicket;
      workflowDraft?: import("@salesmora/contracts").WorkflowDraft;
      calendarProposal?: CalendarProposalTicket;
      calendarTurnId?: string;
      reportResult?: ReportAssistantTicket;
      reportTurnId?: string;
      reportStatus?: 'ready' | 'restricted';
      workOrderResult?: WorkOrderChatResult;
      estimateResult?: EstimateChatResult;
      estimateDraft?: EstimateDraftChatView;
      estimateSharing?: EstimateShareChatTicket;
      estimateDecision?: EstimateDecisionChatTicket;
      estimateDraftAction?: EstimateDraftActionChatTicket;
      estimateVoid?: EstimateVoidChatTicket;
      invoiceVoid?: InvoiceVoidChatTicket;
      invoicePayment?: InvoicePaymentChatTicket;
      invoiceIssue?: InvoiceIssueChatTicket;
      invoiceSend?: InvoiceSendChatTicket;
      invoiceConversion?: InvoiceConversionChatTicket;
      invoiceDraft?: InvoiceDraftChatTicket;
      estimateArchive?: EstimateArchiveChatTicket;
      estimateDraftDelete?: EstimateDraftDeleteChatTicket;
      estimateConversion?: EstimateConversionChatTicket;
    })[]
  >([]);
  const [runStatus, setRunStatus] =
    useState<AssistantPanelProps["runStatus"]>();
  const [loading, setLoading] = useState(true);
  const [canRetry, setCanRetry] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const thread = useRef<string | undefined>(undefined);
  const turn = useRef<string | undefined>(undefined);
  const abort = useRef<AbortController | undefined>(undefined);
  const pending = useRef(false);
  const stopRequested = useRef(false);
  const mounted = useRef(true);
  const lastRequest = useRef<ChatTurnRequest | undefined>(undefined);
  const recoveryRequired = useRef(false);
  const historyGeneration = useRef(0);
  const invalidateHistory = useCallback(() => { historyGeneration.current++; }, []);
  useEffect(() => {
    setAssistantStatus?.(
      blocked || recoveryRequired.current
        ? "unavailable"
        : loading || runStatus === "thinking" || runStatus === "streaming"
          ? "busy"
          : "ready",
    );
  }, [setAssistantStatus, blocked, loading, runStatus]);
  const restore = useCallback(
    async (id: string) => {
      const generation = historyGeneration.current;
      const history = await queryClient.fetchQuery(assistantHistoryOptions(scope, id, surfaceKey === 'help' ? 'help' : 'general')).catch(error => {
        if (mounted.current && generation === historyGeneration.current) {
          removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'), error);
          setMessages([{ id: "history-error", role: "assistant", text: isApiAccessError(error) ? copy.denied : copy.historyUnavailable }]);
          setBlocked(true);
          setRunStatus("failed");
        }
        throw error;
      });
      if (!mounted.current || generation !== historyGeneration.current) return history;
      thread.current = history.threadId;
      rememberThread(conversationKey, history.threadId);
      setMessages(
        history.messages.map((message) => {
          const state = history.turns.find(
            (turn) => turn.id === message.turnId,
          );
          return {
            id: message.id,
            role: message.role,
            text: message.text,
            workflowDraft: message.role === "assistant" ? state?.workflowDraft : undefined,
            calendarProposal: message.role === "assistant" ? state?.calendarProposal : undefined,
            captureSource: message.role === "assistant" ? state?.captureSource : undefined,
            captureSetup: message.role === "assistant" ? state?.captureSetup : undefined,
            captureResult: message.role === "assistant" ? state?.captureResult : undefined,
            calendarResult: message.role === "assistant" ? state?.calendarResult : undefined,
            calendarTurnId: message.role === "assistant" ? message.turnId : undefined,
            reportResult: message.role === 'assistant' ? state?.reportResult : undefined,
            reportTurnId: message.role === 'assistant' ? message.turnId : undefined,
            reportStatus: message.role === 'assistant' ? state?.reportStatus : undefined,
            customerResult:
              message.role === "assistant" ? state?.customerResult : undefined,
            workOrderResult:
              message.role === "assistant" ? state?.workOrderResult : undefined,
            estimateResult:
              message.role === "assistant" ? state?.estimateResult : undefined,
            estimateDraft:
              message.role === "assistant" ? state?.estimateDraft : undefined,
            estimateSharing:
              message.role === "assistant" ? state?.estimateSharing : undefined,
            estimateDecision:
              message.role === "assistant" ? state?.estimateDecision : undefined,
            estimateDraftAction:
              message.role === "assistant" ? state?.estimateDraftAction : undefined,
            estimateVoid:
              message.role === "assistant" ? state?.estimateVoid : undefined,
            invoiceVoid:
              message.role === "assistant" ? state?.invoiceVoid : undefined,
            invoicePayment:
              message.role === "assistant" ? state?.invoicePayment : undefined,
            invoiceIssue:
              message.role === "assistant" ? state?.invoiceIssue : undefined,
            invoiceSend:
              message.role === "assistant" ? state?.invoiceSend : undefined,
            invoiceConversion:
              message.role === "assistant" ? state?.invoiceConversion : undefined,
            invoiceDraft:
              message.role === "assistant" ? state?.invoiceDraft : undefined,
            estimateArchive:
              message.role === "assistant" ? state?.estimateArchive : undefined,
            estimateDraftDelete:
              message.role === "assistant" ? state?.estimateDraftDelete : undefined,
            estimateConversion:
              message.role === "assistant" ? state?.estimateConversion : undefined,
            action: message.role === "assistant" ? state?.action : undefined,
            detailsResult:
              message.role === "assistant" ? state?.detailsResult : undefined,
            historyResult:
              message.role === "assistant" ? state?.historyResult : undefined,
            searchResult:
              message.role === "assistant" ? state?.searchResult : undefined,
            sources: message.role === "assistant" ? state?.sources : undefined,
            interrupted:
              message.role === "assistant" &&
              !!state &&
              ["failed", "cancelled", "interrupted"].includes(state.state),
          };
        }),
      );
      const latest = history.turns.at(-1);
      if (
        latest &&
        ["failed", "cancelled", "interrupted"].includes(latest.state) &&
        !lastRequest.current
      ) {
        const message = history.messages
          .filter((message) => message.role === "user")
          .at(-1)?.text;
        if (message) {
          lastRequest.current = {
            workspaceId,
            threadId: history.threadId,
            surfaceKey: latest.surfaceKey ?? surfaceKey,
            ...latest.pageContext,
            clientTurnId: latest.clientTurnId,
            message,
          };
          setCanRetry(true);
        }
      }
      if (latest && ["accepted", "running"].includes(latest.state)) {
        turn.current = latest.id;
        setRunStatus("thinking");
      } else {
        turn.current = undefined;
        setRunStatus(
          latest?.state === "completed"
            ? "completed"
            : latest?.state === "cancelled"
              ? "cancelled"
              : latest
                ? "failed"
                : undefined,
        );
      }
      return history;
    },
    [workspaceId, surfaceKey, queryClient, scope, conversationKey],
  );
  useEffect(() => {
    mounted.current = true;
    const id = rememberedThread(conversationKey);
    thread.current = id;
    void Promise.resolve()
      .then(() => (id ? restore(id) : undefined))
      .catch(() => {})
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
    return () => {
      mounted.current = false;
      invalidateHistory();
      abort.current?.abort();
      void queryClient.cancelQueries({ queryKey: apiQueryKeys.resource(scope, 'assistant-history') });
    };
  }, [conversationKey, restore, queryClient, scope, invalidateHistory]);
  // Reopen/focus and bounded idle refresh reauthorize cached customer cards without model calls.
  useEffect(() => {
    if ((surfaceKey !== 'help' && !workspaceAssistant?.open) || loading) return;
    const refresh = () => {
      if (
        pending.current ||
        !thread.current ||
        document.visibilityState === "hidden"
      )
        return;
      void restore(thread.current).catch(() => {});
    };
    refresh();
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 15000);
    return () => {
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, [surfaceKey, workspaceAssistant?.open, loading, restore]);
  // A disconnected accepted run can still be settling on the server. Read only; never regenerate.
  useEffect(() => {
    if (
      pending.current ||
      !thread.current ||
      !["thinking", "streaming"].includes(runStatus ?? "")
    )
      return;
    const timer = setInterval(() => {
      if (thread.current)
        void restore(thread.current).catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [runStatus, restore]);
  async function send(message: string, reconciliation?: ChatTurnRequest) {
    if (pending.current || blocked)
      return { ok: false as const, message: copy.unavailable };
    if (recoveryRequired.current && !reconciliation)
      return { ok: false as const, message: copy.interrupted };
    pending.current = true;
    invalidateHistory();
    void queryClient.cancelQueries({ queryKey: apiQueryKeys.resource(scope, 'assistant-history') });
    stopRequested.current = false;
    const request: ChatTurnRequest = reconciliation ?? {
      workspaceId,
      threadId: thread.current,
      surfaceKey,
      clientTurnId: crypto.randomUUID(),
      ...(workspaceAssistant?.pageContext?.recordRefs
        ? { recordRefs: workspaceAssistant.pageContext.recordRefs }
        : {}),
      ...(workspaceAssistant?.pageContext?.uiState
        ? { uiState: workspaceAssistant.pageContext.uiState }
        : {}),
      ...(workspaceAssistant?.pageContext?.customerFilters
        ? { customerFilters: workspaceAssistant.pageContext.customerFilters }
        : {}),
      ...(workspaceAssistant?.readCaptureSetup() ? { captureSetup: workspaceAssistant.readCaptureSetup() } : {}),
      ...(workspaceAssistant?.pageContext?.captureContext ? { captureContext: workspaceAssistant.pageContext.captureContext } : {}),
      ...(workspaceAssistant?.pageContext?.calendarVisit ? { calendarVisit:workspaceAssistant.pageContext.calendarVisit } : {}),
      ...(workspaceAssistant?.pageContext?.calendarFilters ? { calendarFilters: workspaceAssistant.pageContext.calendarFilters } : {}),
      ...(workspaceAssistant?.pageContext?.reportContext ? { reportContext: workspaceAssistant.pageContext.reportContext } : {}),
      ...(workspaceAssistant?.pageContext?.estimateFilters
        ? { estimateFilters: workspaceAssistant.pageContext.estimateFilters }
        : {}),
      message,
    };
    if (new TextEncoder().encode(JSON.stringify(request)).byteLength > 16000) {
      pending.current = false;
      return { ok: false as const, message: 'This request and setup are too large. Shorten the message or pasted sample, or save other draft changes first.' };
    }
    const selected = workspaceAssistant?.pageContext;
    const sameContext =
      JSON.stringify({
        captureSetup: request.captureSetup,
        captureContext: request.captureContext,
        recordRefs: request.recordRefs,
        uiState: request.uiState,
        customerFilters: request.customerFilters,
        estimateFilters: request.estimateFilters,
        calendarFilters: request.calendarFilters,
        calendarVisit: request.calendarVisit,
        reportContext: request.reportContext,
      }) ===
      JSON.stringify({
        captureSetup: workspaceAssistant?.readCaptureSetup(),
        captureContext: selected?.captureContext,
        recordRefs: selected?.recordRefs,
        uiState: selected?.uiState,
        customerFilters: selected?.customerFilters,
        estimateFilters: selected?.estimateFilters,
        calendarFilters: selected?.calendarFilters,
        calendarVisit: selected?.calendarVisit,
        reportContext: selected?.reportContext,
      });
    setPendingContextLabel(
      sameContext
        ? selected?.label
        : request.recordRefs?.length ||
            request.uiState ||
            request.customerFilters ||
            request.estimateFilters || request.calendarFilters || request.calendarVisit || request.reportContext
          ? copy.previousContext
          : undefined,
    );
    lastRequest.current = request;
    setCanRetry(true);
    abort.current = new AbortController();
    const localUser = `user-${request.clientTurnId}`;
    const localAssistant = `assistant-${request.clientTurnId}`;
    setMessages((current) => [
      ...current.filter(
        (item) => item.id !== localUser && item.id !== localAssistant,
      ),
      { id: localUser, role: "user", text: message },
      { id: localAssistant, role: "assistant", text: "" },
    ]);
    setRunStatus("thinking");
    let terminal = false;
    let accessDenied = false;
    let result: { ok: true } | { ok: false; message: string } = {
      ok: false,
      message: copy.interrupted,
    };
    try {
      const response = await fetch("/api/chat/turns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: abort.current.signal,
      });
      if (!response.ok) {
        terminal = true; // Known rejection: no accepted run to reconcile.
        if (response.status === 409 && (await response.json().catch(() => null))?.error === 'calendar_context_changed') throw Error(copy.calendarContextChanged);
        if ([401, 403].includes(response.status)) {
          accessDenied = true;
          removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'),
            new ApiRequestError(copy.denied, response.status, undefined));
          setMessages([]);
          setBlocked(true);
          throw Error(copy.denied);
        }
        if (response.status === 429) throw Error(copy.limited);
        throw Error(copy.unavailable);
      }
      if (response.headers.get("content-type")?.includes("application/json")) {
        const replay = chatReplayResponseSchema.parse(await response.json());
        thread.current = replay.threadId;
        rememberThread(conversationKey, replay.threadId);
        await restore(replay.threadId);
        recoveryRequired.current = false;
        terminal = true;
        result =
          replay.state === "completed" ||
          ["accepted", "running"].includes(replay.state)
            ? { ok: true }
            : { ok: false, message: copy.interrupted };
        return result;
      }
      if (
        !response.headers.get("content-type")?.includes("text/event-stream") ||
        !response.body
      )
        throw Error(copy.interrupted);
      for await (const event of readChatStream(response.body)) {
        if (!mounted.current) break;
        switch (event.type) {
          case "turn.accepted":
            thread.current = event.threadId;
            turn.current = event.turnId;
            rememberThread(conversationKey, event.threadId);
            if (stopRequested.current) void stop();
            break;
          case "status":
            setRunStatus("thinking");
            break;
          case "message.delta":
            setRunStatus("streaming");
            setMessages((current) =>
              current.map((item) =>
                item.id === localAssistant
                  ? { ...item, text: item.text + event.text }
                  : item,
              ),
            );
            break;
          case 'report.result':
            setMessages(current => current.map(item => item.id === localAssistant
              ? { ...item, reportResult: event.result, reportTurnId: event.turnId, reportStatus: 'ready' } : item));
            break;
          case "sources":
            setMessages((current) =>
              current.map((item) =>
                item.id === localAssistant
                  ? { ...item, sources: event.sources }
                  : item,
              ),
            );
            break;
          case "customers.result":
            setMessages((items) =>
              items.map((item) =>
                item.id === localAssistant
                  ? { ...item, customerResult: event.result }
                  : item,
              ),
            );
            break;
          case "capture.source":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item, captureSource: event.result } : item));
            break;
          case "capture.setup":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item, captureSetup: event.result } : item));
            break;
          case "capture.result":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item, captureResult: event.result } : item));
            break;
          case "workflow.draft":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item, workflowDraft: event.result }
              : item.workflowDraft?.state === "pending" ? { ...item, workflowDraft: { ...item.workflowDraft, state: "superseded" as const } } : item));
            break;
          case "calendar.proposal":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item,calendarProposal:event.result } : item));
            break;
          case "calendar.result":
            setMessages(items => items.map(item => item.id === localAssistant ? { ...item, calendarResult: event.result, calendarTurnId: event.turnId } : item));
            break;
          case "work_orders.result":
            setMessages((items) =>
              items.map((item) =>
                item.id === localAssistant
                  ? { ...item, workOrderResult: event.result }
                  : item,
              ),
            );
            break;
          case "estimates.result":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateResult: event.result } : item,
            ));
            break;
          case "estimates.draft":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateDraft: event.result } : item,
            ));
            break;
          case "estimates.draft_action":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateDraftAction: event.result } : item,
            ));
            break;
          case "estimates.void":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateVoid: event.result } : item,
            ));
            break;
          case "invoices.void":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoiceVoid: event.result } : item,
            ));
            break;
          case "invoices.payment":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoicePayment: event.result } : item,
            ));
            break;
          case "invoices.issue":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoiceIssue: event.result } : item,
            ));
            break;
          case "invoices.send":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoiceSend: event.result } : item,
            ));
            break;
          case "invoices.convert":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoiceConversion: event.result } : item,
            ));
            break;
          case "invoices.draft":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, invoiceDraft: event.result } : item,
            ));
            break;
          case "estimates.archive":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateArchive: event.result } : item,
            ));
            break;
          case "estimates.draft_delete":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateDraftDelete: event.result } : item,
            ));
            break;
          case "estimates.convert":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateConversion: event.result } : item,
            ));
            break;
          case "estimates.decision":
            setMessages((items) => items.map(item =>
              item.id === localAssistant ? { ...item, estimateDecision: event.result } : item,
            ));
            break;
          case "estimates.sharing":
            setMessages(items => items.map(item =>
              item.id === localAssistant ? { ...item, estimateSharing: event.result } : item,
            ));
            break;
          case "lead.history":
            setMessages((items) =>
              items.map((item) =>
                item.id === localAssistant
                  ? { ...item, historyResult: event.result }
                  : item,
              ),
            );
            break;
          case "lead.details":
            setMessages((current) =>
              current.map((item) =>
                item.id === localAssistant
                  ? { ...item, detailsResult: event.result }
                  : item,
              ),
            );
            break;
          case "leads.results":
            setMessages((current) =>
              current.map((item) =>
                item.id === localAssistant
                  ? { ...item, searchResult: event.result }
                  : item,
              ),
            );
            break;
          case "action.proposed":
            setMessages((current) =>
              current.map((item) =>
                item.id === localAssistant
                  ? { ...item, action: event.action }
                  : item,
              ),
            );
            break;
          case "turn.completed":
            terminal = true;
            setRunStatus("completed");
            result = { ok: true };
            break;
          case "turn.cancelled":
            terminal = true;
            setRunStatus("cancelled");
            result = { ok: true };
            break;
          case "turn.failed":
            terminal = true;
            setRunStatus("failed");
            if (event.code === "access_denied") {
              accessDenied = true;
              removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'),
                new ApiRequestError(copy.denied, 403, undefined));
              setMessages([]);
              setBlocked(true);
            }
            result = {
              ok: false,
              message:
                event.code === "budget_exceeded"
                  ? copy.budgetExceeded
                  : event.code === "access_denied"
                    ? copy.denied
                    : copy.interrupted,
            };
            break;
        }
      }
    } catch (error) {
      if (mounted.current) {
        setRunStatus("failed");
        result = {
          ok: false,
          message:
            error instanceof Error &&
            [copy.denied, copy.limited, copy.unavailable, copy.calendarContextChanged].some(
              (message) => message === error.message,
            )
              ? error.message
              : copy.interrupted,
        };
      }
    } finally {
      pending.current = false;
      abort.current = undefined;
      if (mounted.current) {
        if (!terminal) recoveryRequired.current = true;
        setMessages((current) =>
          current.map((item) =>
            item.id === localAssistant
              ? { ...item, interrupted: !terminal || !result.ok }
              : item,
          ),
        );
      }
      turn.current = undefined;
      if (terminal && thread.current && mounted.current && !blocked && !accessDenied)
        await restore(thread.current).catch(() => {});
    }
    return result;
  }
  async function stop() {
    stopRequested.current = true;
    if (!turn.current) return; // Cancel immediately once acceptance supplies the durable run ID.
    try {
      await cancelTurn({ workspaceId, turnId: turn.current });
    } catch (error) {
      if (mounted.current && isApiAccessError(error)) {
        removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'), error);
        setMessages([{ id: "access-error", role: "assistant", text: copy.denied }]);
        setBlocked(true);
      }
      abort.current?.abort();
    }
  }
  async function retry() {
    if (!lastRequest.current)
      return { ok: false as const, message: copy.interrupted };
    if (thread.current) {
      try {
        const history = await restore(thread.current);
        if (
          history.turns.some((turn) =>
            ["accepted", "running"].includes(turn.state),
          )
        )
          return { ok: false as const, message: copy.interrupted };
        if (history.turns.at(-1)?.state === "completed") {
          recoveryRequired.current = false;
          return { ok: true as const };
        }
      } catch {
        return { ok: false as const, message: copy.denied };
      }
    } else if (recoveryRequired.current)
      return send(lastRequest.current.message, lastRequest.current);
    recoveryRequired.current = false;
    return send(lastRequest.current.message, {
      ...lastRequest.current,
      threadId: thread.current,
      clientTurnId: crypto.randomUUID(),
    });
  }
  function newConversation() {
    if (pending.current) return;
    invalidateHistory();
    queryClient.removeQueries({ queryKey: apiQueryKeys.resource(scope, 'assistant-history') });
    thread.current = undefined;
    turn.current = undefined;
    lastRequest.current = undefined;
    recoveryRequired.current = false;
    rememberThread(conversationKey);
    setCanRetry(false);
    setMessages([]);
    setRunStatus(undefined);
    setBlocked(false);
  }
  async function openLeadResult(
    resultId: string,
    leadId: string | undefined,
    changedMessage: string,
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    if (pending.current || blocked)
      return { ok: false, message: copy.unavailable };
    try {
      const body = await navigateLead({
          workspaceId,
          resultId,
          ...(leadId ? { leadId } : {}),
      });
      if (!mounted.current) return { ok: false, message: copy.unavailable };
      workspaceAssistant?.setOpen(false);
      workspaceAssistant?.clearPageContext();
      router.push(body.href);
      return { ok: true };
    } catch (error) {
      if (!mounted.current) return { ok: false, message: copy.unavailable };
      if (error instanceof ApiRequestError) {
        if (isApiAccessError(error)) {
          removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'), error);
          setMessages([{ id: "access-error", role: "assistant", text: copy.denied }]);
          setBlocked(true);
        } else {
          setMessages([]);
          if (thread.current) await restore(thread.current).catch(() => {});
        }
        return { ok: false, message: changedMessage };
      }
      return { ok: false, message: copy.unavailable };
    }
  }
  async function refreshEstimates() {
    await invalidateWorkspaceResources(queryClient, workspaceId, ["estimates", "home", "reports"], { refetchType: "none" });
    if (thread.current) await restore(thread.current);
    router.refresh();
  }

  if (renderPanel) return renderPanel({
    messages,
    disabled: loading,
    sendDisabled: blocked,
    runStatus,
    onSend: send,
    onStop: () => void stop(),
    onRetry: canRetry && !blocked ? retry : undefined,
    onNewConversation: newConversation,
  });

  return (
    <AssistantPanel
      {...(surfaceKey === "workflows.list" ? {
        title: "What would you like to automate?",
        description: "Create lead routing, team reminders and Monday briefings.",
        composerPlaceholder: "Describe a workflow…",
      } : {})}
      renderBody={surfaceKey === "workflows.list" ? body => (
        <WorkflowAutomationGuide examples={automationExamplesFor(workflowRecipes)}>
          {body}
        </WorkflowAutomationGuide>
      ) : undefined}
      open={workspaceAssistant?.open}
      onOpenChange={workspaceAssistant?.setOpen}
      draft={workspaceAssistant?.draft}
      onDraftChange={workspaceAssistant?.setDraft}
      returnFocusRef={workspaceAssistant?.returnFocusRef}
      contextLabel={
        runStatus === "thinking" || runStatus === "streaming"
          ? pendingContextLabel
          : workspaceAssistant?.pageContext?.label
      }
      onClearContext={workspaceAssistant?.clearPageContext}
      messages={messages}
      renderMessageSupplement={(message) => {
        const calendar = messages.find(item => item.id === message.id);
        const report = calendar;
        const customer = messages.find(
          (item) => item.id === message.id,
        )?.customerResult;
        const workOrder = messages.find(
          (item) => item.id === message.id,
        )?.workOrderResult;
        const captureSource = messages.find(item => item.id === message.id)?.captureSource;
        const captureSetup = messages.find(item => item.id === message.id)?.captureSetup;
        const capture = messages.find(item => item.id === message.id)?.captureResult;
        const estimate = messages.find(item => item.id === message.id)?.estimateResult;
        const estimateDraft = messages.find(item => item.id === message.id)?.estimateDraft;
        const estimateSharing = messages.find(item => item.id === message.id)?.estimateSharing;
        const estimateDecision = messages.find(item => item.id === message.id)?.estimateDecision;
        const estimateDraftAction = messages.find(item => item.id === message.id)?.estimateDraftAction;
        const estimateVoid = messages.find(item => item.id === message.id)?.estimateVoid;
        const invoiceVoid = messages.find(item => item.id === message.id)?.invoiceVoid;
        const invoicePayment = messages.find(item => item.id === message.id)?.invoicePayment;
        const invoiceIssue = messages.find(item => item.id === message.id)?.invoiceIssue;
        const invoiceSend = messages.find(item => item.id === message.id)?.invoiceSend;
        const invoiceConversion = messages.find(item => item.id === message.id)?.invoiceConversion;
        const invoiceDraft = messages.find(item => item.id === message.id)?.invoiceDraft;
        const estimateArchive = messages.find(item => item.id === message.id)?.estimateArchive;
        const estimateDraftDelete = messages.find(item => item.id === message.id)?.estimateDraftDelete;
        const estimateConversion = messages.find(item => item.id === message.id)?.estimateConversion;
        if (!calendar?.workflowDraft && !report?.reportResult && !report?.reportStatus && !captureSource && !captureSetup && !capture && !calendar?.calendarProposal && !calendar?.calendarResult && !customer && !workOrder && !estimate && !estimateDraft && !estimateSharing && !estimateDecision && !estimateDraftAction && !estimateVoid && !invoiceVoid && !invoicePayment && !invoiceIssue && !invoiceSend && !invoiceConversion && !invoiceDraft && !estimateArchive && !estimateDraftDelete && !estimateConversion) return null;
        return <div className="grid min-w-0 gap-4">
          {calendar?.workflowDraft && <ConnectedWorkflowDraft key={`${calendar.workflowDraft.id}:${calendar.workflowDraft.state}`} ticket={calendar.workflowDraft} onSaved={saved => setMessages(items => items.map(item => item.id === message.id ? { ...item, workflowDraft: saved } : item))} disabled={blocked || runStatus === "thinking" || runStatus === "streaming"} />}
          {captureSource && <ConnectedCaptureSource ticket={captureSource} disabled={blocked || runStatus === "thinking" || runStatus === "streaming"} onSaved={captureSaved} />}
          {captureSetup && <ConnectedCaptureSetup ticket={captureSetup} disabled={blocked || runStatus === "thinking" || runStatus === "streaming"} apply={workspaceAssistant?.applyCaptureSetup} onSaved={captureSaved} />}
          {capture && <ConnectedCaptureRead ticket={capture} disabled={blocked || runStatus === "thinking" || runStatus === "streaming"} onNavigate={href => { workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href); }} />}
          {calendar?.calendarProposal && <ConnectedCalendarSchedule ticket={calendar.calendarProposal} workspaceId={workspaceId} disabled={blocked || runStatus === "thinking" || runStatus === "streaming"} onRefresh={async () => { await invalidateWorkspaceResources(queryClient, workspaceId, ["calendar", "jobs", "work-orders", "home", "reports"]); if (thread.current) await restore(thread.current);router.refresh(); }}/>}
          {calendar?.calendarResult && calendar.calendarTurnId && <ConnectedCalendarResult key={`${workspaceId}:${calendar.calendarTurnId}:${calendar.calendarResult.id}`} result={calendar.calendarResult} workspaceId={workspaceId} turnId={calendar.calendarTurnId} disabled={blocked || runStatus === 'thinking' || runStatus === 'streaming'} onNavigate={href => { workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href); }}/>}
          {report?.reportResult && report.reportTurnId ? <ConnectedReportResult
            key={`${workspaceId}:${report.reportTurnId}:${report.reportResult.id}`}
            ticket={report.reportResult} workspaceId={workspaceId} turnId={report.reportTurnId}
            disabled={blocked || runStatus === 'thinking' || runStatus === 'streaming'}
            onInvalidated={() => {
              setMessages(current => current.map(item => item.reportStatus
                ? { ...item, text: copy.reportChanged, reportStatus: 'restricted' } : item));
            }}
            onNavigate={href => { workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href); }} />
            : report?.reportStatus === 'restricted' ? <ReportResult state="stale" /> : null}

          {workOrder && (
            <ConnectedWorkOrderResult
              result={workOrder}
              workspaceId={workspaceId}
              disabled={
                blocked || runStatus === "thinking" || runStatus === "streaming"
              }
              onRefresh={async () => {
                await invalidateWorkspaceResources(queryClient, workspaceId, ["work-orders", "materials", "estimates", "jobs", "calendar", "home", "reports"]);
                if (thread.current) await restore(thread.current);
                router.refresh();
              }}
              onNavigate={(href) => {
                workspaceAssistant?.setOpen(false);
                workspaceAssistant?.clearPageContext();
                router.push(href);
              }}
            />
          )}
        {customer && (
          <ConnectedCustomerResult
            result={customer}
            workspaceId={workspaceId}
            disabled={
              blocked || runStatus === "thinking" || runStatus === "streaming"
            }
            onRefresh={async (deleted) => {
              await invalidateWorkspaceResources(queryClient, workspaceId, ["customers", "leads", "jobs", "calendar", "home", "reports"], { refetchType: deleted ? "none" : "active" });
              if (deleted) {
                const customerQueries = { predicate: (query: { queryKey: readonly unknown[] }) =>
                  query.queryKey[0] === "api" && query.queryKey[2] === "workspace" && query.queryKey[3] === workspaceId &&
                  ["customers", "customer-detail", "customer-candidates"].includes(String(query.queryKey[4])) };
                await queryClient.cancelQueries(customerQueries);
                queryClient.removeQueries(customerQueries);
                setMessages([]);
                lastRequest.current = undefined;
                setCanRetry(false);
                workspaceAssistant?.clearPageContext();
                if (window.location.pathname.startsWith("/customers/")) {
                  workspaceAssistant?.setOpen(false);
                  router.replace(`/customers?workspace=${workspaceId}`);
                  return;
                }
              }
              try {
                if (thread.current) await restore(thread.current);
              } catch (error) {
                if (!deleted) throw error;
              }
              router.refresh();
            }}
            onNavigate={(href) => {
              workspaceAssistant?.setOpen(false);
              workspaceAssistant?.clearPageContext();
              router.push(href);
            }}
          />
        )}
        {estimate && <ConnectedEstimateResult
          key={estimate.turnId}
          result={estimate}
          workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateLeadQueries(queryClient, workspaceId);
            await invalidateWorkspaceResources(queryClient, workspaceId, ["estimates", "customers", "jobs", "work-orders", "calendar", "home", "reports"], { refetchType: "none" });
            if (thread.current) await restore(thread.current);
          }}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false);
            workspaceAssistant?.clearPageContext();
            router.push(href);
          }}
        />}
        {estimateDraft && <ConnectedEstimateDraft
          key={estimateDraft.draft.id} view={estimateDraft} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {estimateSharing && <ConnectedEstimateSharing
          key={estimateSharing.id} ticket={estimateSharing} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {estimateVoid && <ConnectedEstimateVoid
          key={estimateVoid.id} ticket={estimateVoid} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {invoiceVoid && <ConnectedInvoiceVoid
          key={invoiceVoid.id} ticket={invoiceVoid} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {invoicePayment && <ConnectedInvoicePayment
          key={invoicePayment.id} ticket={invoicePayment} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {invoiceIssue && <ConnectedInvoiceIssue
          key={invoiceIssue.id} ticket={invoiceIssue} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {invoiceSend && <ConnectedInvoiceSend
          key={invoiceSend.id} ticket={invoiceSend} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {invoiceDraft && <ConnectedInvoiceDraft
          key={invoiceDraft.id} ticket={invoiceDraft} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {invoiceConversion && <ConnectedInvoiceConversion
          key={invoiceConversion.id} ticket={invoiceConversion} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => {
            await invalidateWorkspaceResources(queryClient, workspaceId, ["invoices", "reports", "home"]);
            if (thread.current) await restore(thread.current);
            router.refresh();
          }}
        />}
        {estimateDraftAction && <ConnectedEstimateDraftAction
          key={estimateDraftAction.id} ticket={estimateDraftAction} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {estimateDecision && <ConnectedEstimateDecision
          key={estimateDecision.id} ticket={estimateDecision} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {estimateArchive && <ConnectedEstimateArchive
          key={estimateArchive.id} ticket={estimateArchive} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false); workspaceAssistant?.clearPageContext(); router.push(href);
          }}
        />}
        {estimateDraftDelete && <ConnectedEstimateDraftDelete
          key={estimateDraftDelete.id} ticket={estimateDraftDelete} workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={refreshEstimates}
        />}
        {estimateConversion && <ConnectedEstimateConversion
          key={estimateConversion.id}
          ticket={estimateConversion}
          workspaceId={workspaceId}
          disabled={blocked || runStatus === "thinking" || runStatus === "streaming"}
          onRefresh={async () => { await invalidateLeadQueries(queryClient, workspaceId); await invalidateWorkspaceResources(queryClient, workspaceId, ["estimates", "customers", "jobs", "work-orders", "calendar", "home", "reports"], { refetchType: "none" }); if (thread.current) await restore(thread.current); }}
          onOpenReview={() => workspaceAssistant?.setOpen(false)}
          onNavigate={href => {
            workspaceAssistant?.setOpen(false);
            workspaceAssistant?.clearPageContext();
            router.push(href);
          }}
        />}
        </div>;
      }}
      runStatus={runStatus}
      disabled={loading}
      sendDisabled={blocked}
      badge={loading ? copy.loading : undefined}
      onOpenSearchResult={(resultId, leadId) =>
        openLeadResult(resultId, leadId, copy.searchChanged)
      }
      onOpenHistoryResult={(resultId, leadId) =>
        openLeadResult(resultId, leadId, copy.historyChanged)
      }
      onOpenDetailsResult={(resultId, leadId) =>
        openLeadResult(resultId, leadId, copy.detailsChanged)
      }
      onAction={async (draft, decision, typedConfirmation) => {
        if (pending.current || blocked)
          return { ok: false, message: copy.unavailable };
        pending.current = true;
        invalidateHistory();
        try {
          await queryClient.cancelQueries({ queryKey: apiQueryKeys.resource(scope, 'assistant-history') });
          if (!mounted.current) return { ok: false, message: copy.decisionInterrupted };
          const isDelete =
            "actionType" in draft && draft.actionType === "lead.delete";
          const isExport =
            "actionType" in draft &&
            draft.actionType === "lead.export" &&
            decision === "confirm";
          const body = {
            workspaceId,
            draftId: draft.id,
            inputHash: draft.inputHash,
            decision,
            ...(isDelete ? { typedConfirmation: typedConfirmation ?? "" } : {}),
          };
          if (isExport) {
            const response = await fetch("/api/chat/exports", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
            if (!response.ok) throw new ApiRequestError(copy.interrupted, response.status, await response.json().catch(() => undefined));
            // Await the complete body: never download a partial CSV after a stream failure.
            const blob = await response.blob();
            if (!mounted.current) return { ok: false, message: copy.interrupted };
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `salesmora-leads-${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            setMessages((current) =>
              current.map((item) =>
                item.action?.id === draft.id
                  ? { ...item, action: { ...draft, state: "confirmed" } }
                  : item,
              ),
            );
            return { ok: true };
          }
          const { action } = await decideLead({ path: isDelete ? "/api/chat/deletions" : "/api/chat/actions", body });
          if (!mounted.current) return { ok: false, message: copy.decisionInterrupted };
          if (
            "actionType" in action &&
            action.actionType === "lead.delete" &&
            action.state === "confirmed"
          ) {
            // Remove cached lead-derived cards/text immediately, even if the protected history refresh fails.
            setMessages([
              {
                id: action.id,
                role: "assistant",
                text: copy.leadDeleted,
                action,
              },
            ]);
            lastRequest.current = undefined;
            setCanRetry(false);
            workspaceAssistant?.clearPageContext();
            try {
              if (thread.current) await restore(thread.current);
            } catch {
              /* Keep only the non-content receipt. */
            }
          } else
            setMessages((current) =>
              current.map((item) =>
                item.action?.id === action.id ? { ...item, action } : item,
              ),
            );
          if (decision === "confirm" && action.state === "confirmed") {
            try {
              await invalidateLeadQueries(queryClient, workspaceId,
                "actionType" in action && action.actionType === "lead.delete" ? action.lead.id : undefined);
            } catch {
              setMessages(current => [...current, { id: crypto.randomUUID(), role: "assistant", text: copy.leadSavedReload }]);
            }
            if (
              "actionType" in action &&
              action.actionType === "lead.delete" &&
              window.location.pathname.toLowerCase() ===
                `/leads/${action.lead.id.toLowerCase()}`
            ) {
              workspaceAssistant?.clearPageContext();
              router.replace(
                `/leads?workspace=${encodeURIComponent(workspaceId)}`,
              );
            } else router.refresh();
          }
          return { ok: true };
        } catch (error) {
          if (mounted.current && error instanceof ApiRequestError) {
            const denied = isApiAccessError(error);
            const status = error.status;
            if (denied) {
              removeDeniedApiQueries(queryClient, apiQueryKeys.resource(scope, 'assistant-history'), error);
              setMessages([{ id: "access-error", role: "assistant", text: copy.denied }]);
              setBlocked(true);
            } else if (thread.current) await restore(thread.current).catch(() => {});
            return {
              ok: false,
              message: error.details && typeof error.details === "object" && "error" in error.details && error.details.error === "plan_limit"
                ? copy.leadLimit
                : denied ? copy.denied : status === 409 ? copy.draftChanged : copy.interrupted,
            };
          }
          return { ok: false, message: copy.decisionInterrupted };
        } finally {
          pending.current = false;
        }
      }}
      onSend={send}
      onStop={() => void stop()}
      onRetry={canRetry && !blocked ? retry : undefined}
      onNewConversation={newConversation}
    />
  );
}
