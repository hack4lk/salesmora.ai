"use client";

import { ProgressSteps } from "@salesmora/ui";
import { DocumentIntake, type DocumentIntakeProps } from "../document-intake/document-intake";
import { documentIntakePageData as c } from "./document-intake-page.data";

export function DocumentIntakePage(props: DocumentIntakeProps) {
  return <div className="grid min-w-0 gap-6 text-ink">
    <header className="grid gap-2">
      <h1 className="m-0 text-heading font-semibold sm:text-heading-lg">{c.title(props.documentType)}</h1>
      <p className="m-0 text-base leading-6 text-muted">{c.description}</p>
    </header>
    <ProgressSteps steps={c.steps} currentStep="details" ariaLabel={c.progress(props.documentType)} />
    <DocumentIntake {...props} />
  </div>;
}
