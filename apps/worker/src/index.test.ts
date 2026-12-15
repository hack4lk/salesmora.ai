import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: { raw: vi.fn(), schema: { hasTable: vi.fn() }, destroy: vi.fn() },
  embedder: vi.fn(),
  deliverSlack: vi.fn(),
  stopService: vi.fn(),
}));
vi.mock('@salesmora/data', () => ({
  createDatabase: () => mocks.db,
  assertRuntimeDatabaseRole: vi.fn(),
  initializeProposalStorage: vi.fn(),
  createOpenAIEmbedder: mocks.embedder,
  createAIUsageRecorder: vi.fn(),
  embeddingSpace: {},
  ingestArticle: vi.fn(),
}));
vi.mock('@salesmora/data/knowledge-ingestion', () => ({ loadCorpus: vi.fn() }));
vi.mock('@salesmora/data/email/transport', () => ({
  invoiceEmailDeliveryAvailable: vi.fn(),
  localInvoiceEmailDeliveryAvailable: vi.fn(),
}));
vi.mock('@salesmora/data/integrations/slack-deliveries', () => ({
  slackConnections: 'workspaceSlackConnections',
  slackDeliveries: 'slackIntegrationDeliveries',
  processSlackDelivery: mocks.deliverSlack,
}));
vi.mock('./config.js', () => ({
  workerConfiguration: () => ({ databaseURL: 'fixture', tasks: 'retention', queueName: 'fixture-help', connection: {} }),
}));

const services = {
  'gmail-runtime': 'startConfiguredGmailCapture',
  'capture-publication': 'startCapturePublications',
  'job-emails': 'startJobEmails',
  'workflow-reminders': 'startWorkflowReminders',
  'deadline-reminders': 'startDeadlineReminders',
  'visit-emails': 'startVisitEmails',
  'estimate-emails': 'startEstimateEmails',
  'invoice-emails': 'startInvoiceEmails',
  'estimate-expiry': 'startEstimateExpiry',
  'estimate-notification-emails': 'startEstimateNotificationEmails',
  'assignment-emails': 'startAssignmentEmails',
  'suspension-notices': 'startSuspensionNotices',
  'ownership-notices': 'startOwnershipNotices',
  'plan-override-expiry': 'startPlanOverrideExpiry',
  'account-deletion': 'startAccountDeletion',
  billing: 'startBillingReconciliation',
  'file-processing-queue': 'startFileProcessing',
  'admin-workspace-exports': 'startAdminWorkspaceExports',
  retention: 'startChatRetention',
  'square-invoice-checkout': 'startSquareInvoiceCheckout',
  'constant-contact-enrollments': 'startConstantContactEnrollments',
  'mailchimp-enrollments': 'startMailchimpEnrollments',
  'legal-notice-emails': 'startLegalNoticeEmails',
  'legal-change-activation': 'startLegalChangeActivation',
};
let signals: Record<'SIGINT' | 'SIGTERM', NodeJS.SignalsListener[]>;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  mocks.db.raw.mockResolvedValue({});
  mocks.db.schema.hasTable.mockResolvedValue(true);
  mocks.db.destroy.mockResolvedValue(undefined);
  mocks.deliverSlack.mockResolvedValue(undefined);
  mocks.stopService.mockResolvedValue(undefined);
  signals = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') };
  for (const [file, name] of Object.entries(services)) {
    vi.doMock(`./${file}.js`, () => ({ [name]: vi.fn().mockResolvedValue(mocks.stopService) }));
  }
  vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.test');
  vi.stubEnv('SLACK_INTEGRATION_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
});

afterEach(() => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    for (const listener of process.listeners(signal)) {
      if (!signals[signal].includes(listener)) process.removeListener(signal, listener);
    }
  }
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('retention worker Slack lifecycle', () => {
  it.each([true, false])('honors Slack enablement without starting AI tasks: enabled=%s', async enabled => {
    vi.stubEnv('SLACK_INTEGRATION_ENABLED', String(enabled));
    await import('./index');
    await vi.waitFor(() => expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"event":"worker.ready"')));
    expect(mocks.deliverSlack).toHaveBeenCalledTimes(enabled ? 1 : 0);
    const started = expect(console.log);
    if (enabled) started.toHaveBeenCalledWith('{"event":"worker.slack_delivery_started"}');
    else started.not.toHaveBeenCalledWith('{"event":"worker.slack_delivery_started"}');
    expect(mocks.embedder).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.deliverSlack).toHaveBeenCalledTimes(enabled ? 2 : 0);
    const shutdown = process.listeners('SIGTERM').find(listener => !signals.SIGTERM.includes(listener));
    expect(shutdown).toBeDefined();
    shutdown!('SIGTERM');
    await vi.waitFor(() => expect(mocks.db.destroy).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.deliverSlack).toHaveBeenCalledTimes(enabled ? 2 : 0);
  });
});
