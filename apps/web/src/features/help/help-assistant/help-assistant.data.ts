export const helpAssistantData = {
  title: 'SalesMora assistant',
  description: 'Get quick answers, step-by-step help, and tips — all in one place.',
  placeholder: 'Ask a question about using SalesMora...',
  emptyConversation: 'Ask a question to get started. Your conversation will appear here.',
  hint: 'Answers are based on the help available to you.',
  stories: {
    question: 'How do I create a lead?',
    answer: 'Open the create lead form and provide the required information.',
    noAnswer: 'I could not find enough information to answer that question.',
    error: 'The assistant is temporarily unavailable. Try again.',
  },
} as const;
