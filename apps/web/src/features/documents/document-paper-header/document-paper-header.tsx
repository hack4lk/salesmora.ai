import type { ReactNode } from "react";

export type DocumentPaperBusiness = Readonly<{
  name: string;
  address: string;
  phone: string;
  email: string;
  licenseLine: string;
  logoPath: string | null;
}>;

export function DocumentPaperHeader({ business, logo, title, number, revision, missing }: {
  business: DocumentPaperBusiness;
  logo: ReactNode;
  title: string;
  number: string;
  revision?: string;
  missing: string;
}) {
  return <header className="flex flex-col gap-5 border-b-2 border-primary pb-5 sm:flex-row sm:justify-between print:flex-row print:pb-3">
    <div className="flex min-w-0 items-start gap-3">
      {logo}
      <div className="min-w-0">
        <p className="m-0 text-lg font-bold wrap-anywhere print:text-base">{business.name.trim() ? business.name : missing}</p>
        <p className="m-0 mt-1 whitespace-pre-wrap text-muted wrap-anywhere print:mt-0">{business.address.trim() ? business.address : missing}</p>
        <p className="m-0 mt-1 text-muted wrap-anywhere print:mt-0">{business.phone.trim() ? business.phone : missing}</p>
        <p className="m-0 text-muted wrap-anywhere">{business.email.trim() ? business.email : missing}</p>
      </div>
    </div>
    <div className="min-w-0 sm:text-right print:text-right">
      <p className="m-0 text-2xl font-bold uppercase tracking-wide print:text-xl">{title}</p>
      <p className="m-0 mt-1 wrap-anywhere">{number}</p>
      {revision !== undefined && <p className="m-0 text-muted">{revision}</p>}
    </div>
  </header>;
}
