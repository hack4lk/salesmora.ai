import type { LegalDocumentProps } from '../legal-document/legal-document';

export const privacyDocumentData = {
  title: 'Privacy Policy',
  contentsLabel: 'Privacy Policy contents',
  documentLabel: 'Privacy Policy',
  metadata: 'Effective date: December 8, 2026 · Version: 2026-12-08',
  notice: null,
  sections: [
    { id: 'scope', title: 'Who we are and scope', paragraphs: [
      'SalesMora is a product of Karpuk Creative, LLC (“we,” “us,” or “our”). This policy describes how we may handle personal information when people visit the SalesMora website, create an account, contact us, or use SalesMora’s business software.',
      'A business using SalesMora may enter information about its own customers and leads or collect it through its own forms. That business determines how it uses those records and is responsible for its own privacy notices and practices. Our role and obligations depend on the circumstances, applicable law, and any agreement with the business.',
      'SalesMora accounts are intended for adults aged 18 or older. We do not knowingly collect personal information directly from children under 18; if we discover such collection, we will take reasonable steps to delete the information.',
    ] },
    { id: 'collection', title: 'Information we collect', paragraphs: [
      'Depending on how you use the service, we may receive account and workspace information such as your name, email address, sign-in and session information, team membership, subscription details, and communications with us.',
      'Workspace users may provide information about their businesses, customers, and leads, including contact details, service requests, estimates, jobs, schedules, and related records. Depending on the features enabled, information may also come from a customer’s forms or connected email account.',
      'If you use the assistant, we may process prompts, conversation history, and the authorized workspace information needed to respond. Payment providers may process payment information; SalesMora application code is designed not to receive raw card numbers. We may also receive technical and security information associated with use of the service.',
    ] },
    { id: 'uses', title: 'How information is used', paragraphs: [
      'We use information to provide and secure the service, administer accounts and workspaces, support users, process transactions, communicate about the service, and perform workflows requested by the customer. We may also use information to meet documented legal obligations and respond to security or operational issues.',
      'We may use account holders’ names, contact details, and account-level usage information to market SalesMora, subject to applicable law and required choices. We do not share this information with advertising platforms for targeted advertising. Customers may separately authorize their own marketing workflows.',
      'Our product baseline limits use of customer content to providing and securing the service, carrying out customer-requested workflows, and documented legal obligations. We do not sell personal information or use it for targeted advertising, and we do not use customer content to train general-purpose models.',
    ] },
    { id: 'ai', title: 'AI and automated workflows', paragraphs: [
      'When you use an AI-assisted feature, relevant prompts and authorized workspace context may be sent to a service provider to generate a response or draft. SalesMora is designed to provide the minimum authorized context needed for the request. AI output may be incomplete or incorrect and should be reviewed before use.',
      'OpenAI is an AI service provider for SalesMora features. Relevant information may be shared with OpenAI to provide those features.',
      'Supported workflows may run according to their approved configuration without a new AI generation for each execution. The business is responsible for reviewing its workflows and determining whether its use of personal information is appropriate.',
    ] },
    { id: 'sharing', title: 'Service providers and sharing', paragraphs: [
      'We may use service providers for hosting and infrastructure, email delivery, payment processing, and AI-assisted features. Providers may receive information needed to perform their services. Optional integrations may exchange information needed for enabled features, including ongoing synchronization configured by the business.',
      'Providers may process information in locations where they operate, subject to applicable law and agreements.',
      'We may disclose information when required by law or to respond to legal and security matters, subject to applicable law and agreements.',
    ] },
    { id: 'cookies', title: 'Cookies and analytics', paragraphs: [
      'SalesMora uses account-session mechanisms to support sign-in and may use cookies or similar browser storage for session and security functions. Browser settings may offer controls for some of these technologies; disabling necessary storage may prevent sign-in or other functions.',
      'We use Google Analytics on the SalesMora website and application to understand page usage and account creation and sign-in activity. Google Analytics uses cookies and may process technical information such as your device, browser, and IP address. We configure analytics to avoid sending customer record identifiers and sensitive links, and do not use Google Analytics advertising features.',
      <>You can manage analytics cookies through your browser settings or use the <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer">Google Analytics opt-out browser add-on</a>.</>,
    ] },
    { id: 'rights', title: 'Privacy choices and requests', paragraphs: [
      'Depending on applicable law and your relationship with us, you may have rights to access, correct, or delete personal information, or other choices concerning its use. Contact us using the details below to make a request. We may need to verify your identity or authority before responding, and applicable exceptions may apply.',
      'If a service business using SalesMora holds your information in its workspace, contact that business about its records and privacy practices. We may direct requests about customer-controlled data to the business where appropriate, and will address them according to applicable law and our agreements.',
      <>You may opt out of marketing emails using the unsubscribe link or by contacting <a href="mailto:info@karpukcreative.com">info@karpukcreative.com</a>. Service-related communications may continue.</>,
    ] },
    { id: 'retention', title: 'Retention and security', paragraphs: [
      'We retain information for the period needed to provide the service and for other applicable purposes, subject to legal requirements. Account or workspace deletion can end access and initiate deletion, but some billing, security, usage, provider, or backup records may remain according to applicable requirements and retention practices.',
      'Workspace records are generally retained until the business or its authorized owner requests deletion. Deletion occurs as promptly as practical; backup copies may remain until they expire or are deleted.',
      'Private assistant threads become eligible for deletion after 90 days of inactivity. Sending a new turn updates activity; viewing history alone does not. Cleanup may occur later, including when a thread is active or cleanup is delayed. This period does not determine retention by providers or the expiration of backups, and separate audit or usage records may remain.',
      'SalesMora is designed to use access controls and other safeguards appropriate to the service. No method of storage or transmission is completely secure.',
      'We will provide incident notifications as required by applicable law and agreements.',
    ] },
    { id: 'changes', title: 'Changes to this policy', paragraphs: [
      'For material changes, we will email registered users and post the updated policy at least 30 days before it takes effect. For urgent legal or security changes, notice may be provided as soon as practical.',
    ] },
    { id: 'contact', title: 'Contact us', paragraphs: [
      <>For questions about this policy or to make a privacy request, contact Karpuk Creative, LLC at <a href="mailto:info@karpukcreative.com">info@karpukcreative.com</a>, or 12301 Manor Road, Glen Arm, Maryland 21057. Include enough detail for us to understand your request; do not send sensitive information unless requested through an appropriate channel.</>,
    ] },
  ],
} satisfies LegalDocumentProps;
