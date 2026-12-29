export const estimateSettingsPageData = {
  leaveTitle: "Leave Business Identity settings?",
  leaveDescription: "Unsaved changes will be discarded if you leave this page.",
  discard: "Discard changes",
  stay: "Stay on this page",
  title: "Business Identity",
  requestError: "Business Identity settings could not be loaded or saved. Try again.",
  stories: {
    notice: "Page preview: fictional workspace settings only. Nothing is saved, uploaded, sent or published.",
    workspace: "Harbor Home Services",
    reload: "Sample reload requested. The host has not replaced the current settings.",
    request: "Sample save requested. No settings were persisted.",
    saved: "The fixture host supplied a saved revision. No real settings were updated.",
  },
} as const;
