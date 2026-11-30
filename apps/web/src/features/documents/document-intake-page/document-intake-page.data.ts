import { documentIntakeData } from "../document-intake/document-intake.data";

export const documentIntakePageData = {
  title: (document: "estimate" | "invoice") => `Create ${document}`,
  description: "Start with who this is for and how it connects to your work.",
  progress: (document: "estimate" | "invoice") => `${documentIntakeData.documentNames[document]} creation progress`,
  steps: [
    { id: "details", label: "Details" },
    { id: "review", label: "Review" },
    { id: "send", label: "Send" },
  ],
} as const;
