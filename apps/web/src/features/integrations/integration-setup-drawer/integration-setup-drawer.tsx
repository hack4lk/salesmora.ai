'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { ConfirmDialog, SeafoamButton, SideDrawer, StatusBadge } from '@salesmora/ui';
import { defaultSlackAlerts, slackAlertKinds, type SlackAlertKind } from '@salesmora/contracts';
import { integrationCatalogData as catalogCopy, integrationDefinitions, isIntegrationAvailable, type IntegrationId } from '../integration-catalog/integration-catalog.data';
import { integrationMarketingTriggers, integrationSetupDrawerData as copy, integrationSetupGuides, slackAlertOptions } from './integration-setup-drawer.data';

type MarketingTrigger = (typeof integrationMarketingTriggers)[number]['id'];

export type IntegrationSetupValues = {
  destinationId?: string;
  trigger?: MarketingTrigger;
  invoiceImportConfirmed?: boolean;
  slackAlerts?: readonly SlackAlertKind[];
};

export type IntegrationSetupAction =
  | { type: 'connect' | 'reconnect' | 'disable' | 'disconnect' }
  | { type: 'connect-api-key'; apiKey: string }
  | { type: 'test' | 'enable' | 'save'; values: IntegrationSetupValues }
  | { type: 'retry'; deliveryId: string };

export type IntegrationSetupState = {
  status: Exclude<keyof typeof catalogCopy.statuses, 'paused-by-plan'>;
  hasConfiguration?: boolean;
  setupOnly?: boolean;
  squareCheckoutAvailable?: boolean;
  account?: { label: string };
  destinations?: readonly { id: string; label: string }[];
  values?: IntegrationSetupValues;
  setupError?: boolean;
  lastSuccessfulDelivery?: string;
  issues?: readonly { id: string; label: string; message: string; canRetry: boolean }[];
};

export type IntegrationSetupDrawerProps = {
  id: IntegrationId;
  open: boolean;
  state: IntegrationSetupState;
  paid: boolean;
  canManage: boolean;
  billingHref?: string;
  connectionResult?: 'cancelled' | 'failed';
  /** Caller reauthorizes every operation and publishes refreshed safe state after completion. */
  onAction?: (action: IntegrationSetupAction) => Promise<'complete' | 'cancelled' | 'failed'>;
  onClose: () => void;
};

type Confirmation = 'disable' | 'disconnect' | 'discard';

const control = 'min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:focus-ring disabled:opacity-60';
const secondary = 'min-h-11 max-w-full cursor-pointer rounded-xl border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink wrap-anywhere hover:bg-canvas focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-60';
const maintenanceCopy = {
  disable: { title: copy.disableTitle, label: copy.disable, success: copy.disabled },
  disconnect: { title: copy.disconnectTitle, label: copy.disconnect, success: copy.disconnected },
};

export function IntegrationSetupDrawer(props: IntegrationSetupDrawerProps) {
  return props.open ? <OpenIntegrationSetupDrawer key={props.id} {...props} /> : null;
}

function OpenIntegrationSetupDrawer({ id, state, paid, canManage, billingHref, connectionResult, onAction, onClose }: IntegrationSetupDrawerProps) {
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const guide = integrationSetupGuides[id];
  const integration = integrationDefinitions[id];
  const quickbooks = id === 'quickbooks';
  const slack = id === 'slack';
  const square = id === 'square';
  const destinationTest = id === 'mailchimp' || id === 'constant-contact' || square;
  const steps = square && state.setupOnly ? copy.squareSetupSteps : guide.steps;
  const locationHelp = state.setupError
    ? square ? copy.squareLocationLoadFailed : copy.destinationLoadFailed
    : square ? copy.squareNoLocations : copy.noDestinations;
  const [draft, setDraft] = useState<IntegrationSetupValues>();
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [feedback, setFeedback] = useState<{ text: string; error?: true } | undefined>(() =>
    connectionResult === 'cancelled' ? { text: copy.oauthCancelled } : connectionResult === 'failed' ? { text: copy.failed, error: true } : undefined);

  const savedValues = state.values ?? {};
  const values = draft ?? savedValues;
  const selectedAlerts = values.slackAlerts ?? defaultSlackAlerts;
  const savedAlerts = savedValues.slackAlerts ?? defaultSlackAlerts;
  const released = isIntegrationAvailable(state.status);
  const canChange = released && canManage && !!onAction;
  const editable = paid && canChange;
  const needsAccount = !quickbooks && (!state.account || state.status === 'reconnect');
  const canDisable = canChange && !state.setupOnly && (state.status === 'enabled' || (state.status === 'reconnect' && !!state.hasConfiguration));
  const canDisconnect = canChange && !quickbooks && !!state.account;
  const paused = !paid && !!state.hasConfiguration;
  const status = paid || !released ? catalogCopy.statuses[state.status] : paused ? catalogCopy.statuses['paused-by-plan'] : catalogCopy.paidAvailability;
  const dirty = values.destinationId !== savedValues.destinationId || values.trigger !== savedValues.trigger
    || !!values.invoiceImportConfirmed !== !!savedValues.invoiceImportConfirmed || !!apiKey
    || (slack && slackAlertKinds.some(kind => selectedAlerts.includes(kind) !== savedAlerts.includes(kind)));
  const destinations = state.destinations ?? [];
  const chosenDestination = destinations.find(option => option.id === values.destinationId)?.id ?? '';
  const savedDestination = destinations.find(option => option.id === savedValues.destinationId)?.label;
  const destinationMissing = !!guide.destination && (slack ? !savedDestination : !destinations.length);
  const savedTrigger = integrationMarketingTriggers.find(option => option.id === savedValues.trigger)?.label;
  const hasHealth = released && paid && (!!state.lastSuccessfulDelivery || !!state.issues?.length);

  function requestClose() {
    if (inFlight.current) return;
    if (editable && dirty) setConfirmation('discard');
    else onClose();
  }

  async function perform(action: IntegrationSetupAction, success?: string) {
    if (inFlight.current) return;
    const allowed = action.type === 'disable' ? canDisable : action.type === 'disconnect' ? canDisconnect : editable;
    if (!allowed || !onAction) return;
    inFlight.current = true;
    setPending(true);
    setFeedback(undefined);
    try {
      const result = await onAction(action);
      if (result === 'cancelled') {
        setFeedback({ text: copy.oauthCancelled });
        return;
      }
      if (result === 'failed') {
        setFeedback({ text: slack && action.type === 'test' ? copy.slackTestFailed : copy.failed, error: true });
        return;
      }
      if (action.type === 'enable' || action.type === 'save' || action.type === 'disconnect') setDraft(undefined);
      if (action.type === 'connect-api-key' || action.type === 'connect' || action.type === 'reconnect' || action.type === 'disconnect') {
        setApiKey('');
        setShowApiKey(false);
      }
      setConfirmation(undefined);
      if (success) setFeedback({ text: success });
    } catch {
      setFeedback({ text: copy.failed, error: true });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (needsAccount) {
      if (showApiKey && apiKey.trim()) void perform({ type: 'connect-api-key', apiKey: apiKey.trim() });
      return;
    }
    const enabling = !state.setupOnly && state.status !== 'enabled';
    if (slack && (destinationMissing || (!enabling && !dirty))) return;
    void perform({ type: enabling ? 'enable' : 'save', values }, enabling ? copy.enabled : copy.saved);
  }

  const maintenance = confirmation === 'disable' || confirmation === 'disconnect' ? maintenanceCopy[confirmation] : undefined;

  const slackAlertSettings = slack && <fieldset className="m-0 grid min-w-0 gap-3 rounded-xl border border-line p-4" disabled={pending || !editable || needsAccount || destinationMissing}>
    <legend className="px-1 text-sm font-semibold">Slack alerts</legend>
    {!released && <p className="m-0 text-sm text-muted">{copy.slackNotConfigured}</p>}
    {released && editable && needsAccount && <p className="m-0 text-sm text-muted">{copy.slackConnectForAlerts}</p>}
    {slackAlertKinds.map(kind => {
      const checked = selectedAlerts.includes(kind);
      return <div key={kind} className="flex min-w-0 items-start justify-between gap-3 border-b border-line pb-3 last:border-none last:pb-0">
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold" id={`${formId}-${kind}`}>{slackAlertOptions[kind].label}</p>
          <p className="m-0 text-sm leading-5 text-muted" id={`${formId}-${kind}-detail`}>{slackAlertOptions[kind].detail}</p>
        </div>
        <button type="button" role="switch" aria-checked={checked} aria-labelledby={`${formId}-${kind}`}
          aria-describedby={`${formId}-${kind}-detail`} className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-lg px-1 focus-visible:focus-ring disabled:opacity-60"
          onClick={() => setDraft({ ...values, slackAlerts: checked
            ? selectedAlerts.filter(alert => alert !== kind) : [...selectedAlerts, kind] })}>
          <span aria-hidden="true" className={`inline-flex h-6 w-11 items-center rounded-full border p-0.5 ${checked
            ? 'justify-end border-primary bg-primary' : 'justify-start border-muted bg-muted'}`}><span className="size-4 rounded-full bg-paper" /></span>
        </button>
      </div>;
    })}
  </fieldset>;

  return <>
    <SideDrawer open title={integration.name} description={integration.description} busy={pending} onClose={requestClose}>
      <div className="grid min-w-0 gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge label={status} tone={paused || state.status === 'reconnect' ? 'warning' : paid && state.status === 'enabled' ? 'success' : 'neutral'} />
        </div>
        {square && state.status === 'unavailable' && <p className="m-0 text-sm text-muted">{copy.squareUnavailable}</p>}
        <section className="grid gap-2">
          <h3 className="m-0 text-base font-semibold">{copy.howItWorks}</h3>
          <ol className="m-0 grid list-decimal gap-2 pl-5 text-sm leading-6 text-muted">
            {steps.map(step => <li key={step}>{step}</li>)}
            {id === 'constant-contact' && released && !state.setupOnly &&
              copy.constantContactEnrollment.map(step => <li key={step}>{step}</li>)}
          </ol>
        </section>
        {released && !paid && <div className="grid rounded-xl bg-seafoam-pale p-4">
          {billingHref
            ? <a className="seafoam-action inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl px-4 py-2 text-sm font-semibold focus-visible:focus-ring" href={billingHref}>{copy.upgrade}</a>
            : <p className="m-0 text-sm text-muted">{catalogCopy.billingContact}</p>}
        </div>}
        {released && paid && !canChange && <p className="m-0 rounded-xl bg-canvas p-4 text-sm leading-6 text-muted">{copy.readOnly}</p>}
        {released && paid && state.account && <dl className="m-0 rounded-xl border border-line bg-canvas p-4">
          <dt className="text-sm text-muted">{copy.connection}</dt>
          <dd className="m-0 mt-1 text-sm font-semibold wrap-anywhere">{state.account.label}</dd>
        </dl>}
        {released && paid && !canChange && (savedDestination || savedTrigger || savedValues.invoiceImportConfirmed) && <section className="grid gap-3">
          <h3 className="m-0 text-base font-semibold">{copy.savedSettings}</h3>
          <dl className="m-0 grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
            {savedDestination && <div><dt className="text-muted">{guide.destination}</dt><dd className="m-0 mt-1 font-semibold">{savedDestination}</dd></div>}
            {savedTrigger && <div><dt className="text-muted">{copy.trigger}</dt><dd className="m-0 mt-1 font-semibold">{savedTrigger}</dd></div>}
            {savedValues.invoiceImportConfirmed && <div><dt className="font-semibold">{copy.quickbooksEligibility}</dt><dd className="sr-only">{copy.confirmed}</dd></div>}
          </dl>
        </section>}
        {!editable && slackAlertSettings}
        {editable && <section className="grid gap-3">
          <h3 className="m-0 text-base font-semibold">{copy.setup}</h3>
          <form ref={form} className="grid gap-4" onSubmit={submitSetup}>
            {state.setupOnly && <p className="m-0 text-sm text-muted">{square ? state.squareCheckoutAvailable ? copy.squareCheckoutPilot : copy.squareSetupOnly : copy.setupOnly}</p>}
            {needsAccount && guide.account && <div className="flex flex-wrap gap-3">
              <SeafoamButton disabled={pending} size={14}
                label={state.status === 'reconnect' ? copy.reconnect(guide.account) : copy.connect(guide.account)}
                onClick={() => void perform({ type: state.status === 'reconnect' ? 'reconnect' : 'connect' })} />
              {id === 'mailchimp' && <button type="button" className={secondary} disabled={pending} aria-expanded={showApiKey}
                onClick={() => { setShowApiKey(!showApiKey); setApiKey(''); }}>{copy.useApiKey}</button>}
            </div>}
            {needsAccount && showApiKey && <div className="grid gap-2">
              <label className="grid gap-1 text-sm font-semibold">
                {copy.apiKey}
                <input className={control} type="password" autoComplete="off" spellCheck={false} required disabled={pending} value={apiKey}
                  aria-describedby={formId + '-api-key-help'} onChange={event => setApiKey(event.target.value)} />
              </label>
              <p id={formId + '-api-key-help'} className="m-0 text-sm text-muted">{copy.apiKeyHelp}</p>
              <SeafoamButton className="justify-self-start" label={copy.saveApiKey} size={14} type="submit" disabled={pending || !apiKey.trim()} />
            </div>}
            {needsAccount && slackAlertSettings}
            {!needsAccount && <>
              {slack && <div className="grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
                {savedDestination && <dl className="m-0">
                  <dt className="text-muted">{guide.destination}</dt>
                  <dd className="m-0 mt-1 font-semibold wrap-anywhere">{savedDestination}</dd>
                </dl>}
                <button type="button" className={`${secondary} justify-self-start`} disabled={pending}
                  onClick={() => void perform({ type: 'reconnect' })}>{copy.slackChangeChannel}</button>
              </div>}
              {slackAlertSettings}
              {guide.destination && !slack && <label className="grid gap-1 text-sm font-semibold">
                {guide.destination}
                <select className={control} required disabled={pending || !destinations.length} value={chosenDestination}
                  onChange={event => setDraft({ ...values, destinationId: event.target.value })}>
                  <option value="">{copy.choose}</option>
                  {destinations.map(destination => <option key={destination.id} value={destination.id}>{destination.label}</option>)}
                </select>
              </label>}
              {destinationMissing && <p className="m-0 text-sm text-muted">{locationHelp}</p>}
              {guide.marketing && <label className="grid gap-1 text-sm font-semibold">
                {copy.trigger}
                <select className={control} required disabled={pending} value={values.trigger ?? ''}
                  onChange={event => {
                    const trigger = integrationMarketingTriggers.find(option => option.id === event.target.value)?.id;
                    setDraft({ ...values, trigger });
                  }}>
                  <option value="">{copy.choose}</option>
                  {integrationMarketingTriggers.map(trigger => <option key={trigger.id} value={trigger.id}>{trigger.label}</option>)}
                </select>
              </label>}
              {quickbooks && <label className="flex items-start gap-2 text-sm leading-6">
                <input type="checkbox" required disabled={pending} checked={!!values.invoiceImportConfirmed}
                  onChange={event => setDraft({ invoiceImportConfirmed: event.target.checked })} className="mt-1 size-5 shrink-0 focus-visible:focus-ring" />
                {copy.quickbooksEligibility}
              </label>}
              <div className="flex flex-wrap gap-3">
                <SeafoamButton label={state.setupOnly || state.status === 'enabled' ? copy.save : copy.enable} size={14} type="submit"
                  disabled={pending || destinationMissing || (slack && state.status === 'enabled' && !dirty)} />
                {!quickbooks && <button type="button" className={secondary} disabled={pending || destinationMissing || !destinations.length || (destinationTest && !chosenDestination)}
                  aria-describedby={slack && savedDestination ? formId + '-slack-test' : undefined}
                  onClick={() => { if (destinationTest || form.current?.reportValidity()) void perform({ type: 'test', values: slack || square || id === 'constant-contact' ? { destinationId: values.destinationId } : values }, slack ? copy.slackTested : copy.tested); }}>{slack ? copy.slackTest : copy.test}</button>}
              </div>
              {slack && savedDestination && <p id={formId + '-slack-test'} className="m-0 text-sm text-muted">{copy.slackTestHelp}</p>}
            </>}
          </form>
        </section>}
        {feedback && <p role={feedback.error ? 'alert' : 'status'} className={`m-0 text-sm ${feedback.error ? 'text-error' : 'text-ink'}`}>{feedback.text}</p>}
        {hasHealth && <section className="grid gap-3">
          <h3 className="m-0 text-base font-semibold">{copy.history}</h3>
          {state.lastSuccessfulDelivery && <dl className="m-0 text-sm">
            <dt className="font-semibold">{copy.lastSuccess}</dt>
            <dd className="m-0 mt-1 text-muted">{state.lastSuccessfulDelivery}</dd>
          </dl>}
          {!!state.issues?.length && <ul role="list" className="m-0 grid list-none gap-2 p-0">
            {state.issues.map(issue => <li key={issue.id} className="grid gap-2 rounded-xl border border-line p-3">
              <p className="m-0 text-sm font-semibold">{issue.label}</p>
              <p className="m-0 text-sm leading-6 text-muted">{issue.message}</p>
              {editable && state.status === 'enabled' && issue.canRetry && <button type="button" className={`${secondary} justify-self-start`}
                aria-label={copy.retryLabel(issue.label)} disabled={pending} onClick={() => void perform({ type: 'retry', deliveryId: issue.id }, copy.retried)}>{copy.retry}</button>}
            </li>)}
          </ul>}
        </section>}
        {(canDisable || canDisconnect) && <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          {canDisable && <button type="button" className={secondary} disabled={pending} onClick={() => { setFeedback(undefined); setConfirmation('disable'); }}>{copy.disable}</button>}
          {canDisconnect && <button type="button" className={secondary} disabled={pending} onClick={() => { setFeedback(undefined); setConfirmation('disconnect'); }}>{copy.disconnect}</button>}
        </div>}
      </div>
    </SideDrawer>
    {maintenance && (confirmation === 'disable' || confirmation === 'disconnect') && <ConfirmDialog open title={maintenance.title}
      description={confirmation === 'disable' ? guide.disableImpact : copy.disconnectDescription}
      confirmLabel={maintenance.label} cancelLabel={copy.cancel} pending={pending} error={feedback?.error ? feedback.text : undefined}
      confirmDisabled={confirmation === 'disable' ? !canDisable : !canDisconnect}
      onClose={() => { setConfirmation(undefined); setFeedback(undefined); }}
      onConfirm={() => perform({ type: confirmation }, maintenance.success)} />}
    {confirmation === 'discard' && <ConfirmDialog open title={copy.discardTitle} description={copy.discardDescription}
      confirmLabel={copy.discard} cancelLabel={copy.keepEditing} onClose={() => setConfirmation(undefined)} onConfirm={onClose} />}
  </>;
}
