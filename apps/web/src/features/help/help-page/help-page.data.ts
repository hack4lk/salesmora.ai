export const helpPageData = {
  title: 'Help center',
  description: 'Find answers, learn new skills, and get the most out of SalesMora.',
  unavailable: 'Help chat is not connected yet. You can draft a question, but sending is unavailable.',
} as const;

export const helpVideos = [
  {
    id: 'creating-lead-forms',
    title: 'SalesMora - creating lead forms',
    description: 'Learn how to create lead forms in SalesMora.',
    youtubeVideoId: 'X1YIOH7csvg',
    thumbnailSrc: '/help/creating-lead-forms.jpg',
  },
  {
    id: 'gmail-intake',
    title: 'SalesMora - Gmail Capture',
    description: 'Learn how to set up Gmail intake in SalesMora.',
    youtubeVideoId: 's_VLRodh7eE',
    thumbnailSrc: '/help/gmail-intake.jpg',
  },
] as const;
