import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RegistrationPlanScreen } from './registration-plan-screen';
import { registrationPlanScreenData as copy } from './registration-plan-screen.data';
import { registrationFormData as form } from '../registration-form/registration-form.data';
import { registrationScreenData as legal } from '../registration-screen/registration-screen.data';
const meta = {
  title: 'Auth/RegistrationPlanScreen', component: RegistrationPlanScreen, parameters: { layout: 'fullscreen' },
  args: { notice: copy.preview, onSubmit: fn(async () => ({ ok: true as const })) },
} satisfies Meta<typeof RegistrationPlanScreen>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Standard: Story = { args: { initialPlan: 'standard' } };
export const Premium: Story = { args: { initialPlan: 'premium' } };
export const Production: Story = {
  args: { notice: legal.liveNotice },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(legal.liveNotice)).toBeVisible();
    await expect(canvas.queryByText(/Test payments only/)).not.toBeInTheDocument();
  },
};
export const CurrentArchivedDocuments: Story = {
  args: { initialStage: 'account', documents: { termsDocumentId: '00000000-0000-4000-8000-000000000001', privacyDocumentId: '00000000-0000-4000-8000-000000000002' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(legal.legal.currentNotice)).toBeVisible();
    await expect(canvas.getByRole('link', { name: /Terms of Service.*opens in a new tab/ })).toHaveAttribute('href', `/legal-documents/${args.documents?.termsDocumentId}`);
    await expect(canvas.getByRole('link', { name: /Privacy Policy.*opens in a new tab/ })).toHaveAttribute('href', `/legal-documents/${args.documents?.privacyDocumentId}`);
  },
};
export const UpcomingDocuments: Story = {
  args: { initialStage: 'account', upcomingDocuments: { effectiveDate: 'January 15, 2027, 12:00 PM UTC', privacyHref: '#published-privacy' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region', { name: form.upcoming.title })).toBeVisible();
    await expect(canvas.getByRole('link', { name: /Preview upcoming Privacy Policy/ })).toHaveAttribute('href', '#published-privacy');
  },
};
export const PlanSelection: Story = { play: async ({ canvasElement }) => {
  const c = within(canvasElement);
  const starter = c.getByRole('radio', { name: 'Starter' });
  await expect(starter).toBeChecked();
  await expect(starter).toHaveAccessibleDescription(/\$4\.99 \/ month.*1 user/s);
  await expect(starter).not.toHaveAccessibleDescription(/AI Connections/);
  for (const name of ['Standard', 'Premium']) {
    await expect(c.getByRole('radio', { name })).toHaveAccessibleDescription(/\/ month AI Connections/);
  }
  for (const price of ['$4.99', '$29', '$49']) await expect(c.getByText(price, { exact: true })).toBeVisible();
  await expect(c.getAllByText('(planned)')).toHaveLength(3);
  await expect(c.queryByText(/Draft monthly prices in USD; final pricing is not yet approved/)).not.toBeInTheDocument();
  for (const [name, count] of [['Starter', 2], ['Standard', 10], ['Premium', 25]] as const) {
    await expect(c.getByRole('radio', { name })).toHaveAccessibleDescription(new RegExp(`${count} AI-assisted workflows`));
  }
  await expect(c.queryByText('(limit planned)')).not.toBeInTheDocument();
  await userEvent.click(starter);
  await userEvent.keyboard('{ArrowRight}');
  await expect(c.getByRole('radio', { name: 'Standard' })).toBeChecked();
  await userEvent.click(c.getByRole('button', { name: copy.continue('Standard') }));
  await expect(c.getByText('Standard · $29 / month')).toBeVisible();
  await userEvent.click(c.getByRole('button', { name: copy.change }));
  await expect(c.getByRole('radio', { name: 'Standard' })).toBeChecked();
  await userEvent.click(c.getByRole('radio', { name: 'Premium' }));
  await expect(c.getByRole('button', { name: copy.continue('Premium') })).toBeVisible();
} };
export const PaidRegistration: Story = { play: async ({ canvasElement, args }) => {
  const c = within(canvasElement);
  await userEvent.click(c.getByRole('radio', { name: copy.names.standard }));
  await userEvent.click(c.getByRole('button', { name: copy.continue(copy.names.standard) }));
  await expect(c.getByRole('heading', { name: copy.accountTitle })).toHaveFocus();
  await expect(c.getByText(legal.legal.notice)).toBeVisible();
  await expect(c.getByRole('link', { name: /Terms of Service.*opens in a new tab/ })).toHaveAttribute('href', legal.termsHref);
  await expect(c.getByRole('link', { name: /Privacy Policy.*opens in a new tab/ })).toHaveAttribute('href', legal.privacyHref);
  await userEvent.type(c.getByRole('textbox', { name: /Your name/ }), form.stories.name);
  await userEvent.type(c.getByRole('textbox', { name: /Work email/ }), form.stories.email);
  await userEvent.type(c.getByLabelText(form.labels.password, { exact: false, selector: 'input' }), form.stories.password);
  await userEvent.type(c.getByLabelText(form.labels.confirmPassword, { exact: false, selector: 'input' }), form.stories.password);
  await userEvent.click(c.getByRole('checkbox'));
  await userEvent.click(c.getByRole('button', { name: copy.createAccount }));
  await expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ email: form.stories.email }), 'standard');
} };
