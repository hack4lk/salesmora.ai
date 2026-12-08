export const featureGuideData = {
  title: 'Feature guide',
  close: 'Close guide',
  dismiss: 'Dismiss guide',
  back: 'Back',
  next: 'Next',
  finish: 'Finish',
  progress: (current: number, total: number) => `Slide ${current} of ${total}`,
} as const;
