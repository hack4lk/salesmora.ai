import { siteHeaderData } from '../../public-site/site-header/site-header.data';
import { LegalAcceptanceDialog, type LegalAcceptanceDialogProps } from '../legal-acceptance-dialog/legal-acceptance-dialog';

export function LegalAcceptancePage(props: LegalAcceptanceDialogProps) {
  return <>
    <div aria-hidden="true" className="min-h-svh bg-canvas">
      <header className="flex h-[76px] items-center border-b border-line bg-paper px-6 sm:px-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={siteHeaderData.logo} alt="" className="h-auto w-[180px]"/>
      </header>
      <div className="mx-auto max-w-7xl px-6 py-10">
        <div className="mb-8 h-6 w-48 rounded-full bg-line"/>
        <div className="grid gap-5 md:grid-cols-3">
          {[0, 1, 2].map(value => <div key={value} className="h-40 rounded-2xl border border-line bg-paper"/>)}
        </div>
      </div>
    </div>
    <LegalAcceptanceDialog {...props}/>
  </>;
}
