import { siteSeafoamAction } from '../site-action';
import { siteSwoosh } from '../site-decoration';
import { siteHeaderData } from '../site-header/site-header.data';
import { homeHeroData as copy } from './home-hero.data';
import styles from './home-hero.module.css';

export interface HomeHeroProps {
  links: { createAccount: string; howItWorks: string };
}

export function HomeHero({ links }: HomeHeroProps) {
  return (
    <div className="relative overflow-hidden bg-[#f4f8fc]">
      <div aria-hidden="true" className={`${siteSwoosh} -top-[220px] -left-[200px] size-[520px]`} />
      <div className="relative mx-auto grid max-w-[1120px] gap-10 px-6 py-12 md:min-h-[656px] md:w-[90%] md:grid-cols-2 md:items-center md:gap-4 md:px-0 md:pt-0 md:pb-12">
        <div className="relative z-10 md:self-start md:pt-32">
          <h1 className="m-0 max-w-brand text-display font-semibold leading-tight text-[#23384d] md:text-display-lg md:leading-[1.08]"><span className="block">{copy.titleFirst}</span>{' '}<span className="block">{copy.titleSecond}</span></h1>
          <p className="mt-4 mb-0 max-w-[300px] text-lg leading-relaxed text-[#52677b]">{copy.description}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a href={links.createAccount} className={siteSeafoamAction}>{copy.createAccount}</a>
            <a href={links.howItWorks} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#3b6fa5] bg-white px-5 py-3 text-center font-semibold text-[#3b6fa5] no-underline hover:bg-[#edf4fa] focus-visible:focus-ring">{copy.explore}</a>
          </div>
        </div>
        <div className="relative md:-mr-[5vw] md:-ml-7 md:self-start">
          <div aria-hidden="true" className="absolute inset-0 rounded-full bg-[#d4f3e9] opacity-40" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={copy.image} alt={copy.imageAlt} className="relative ml-auto block w-11/12 rounded-t-2xl" />
          <div aria-label={copy.previewLabel} role="group" className={`${styles.assistantPreview} relative rounded-xl border border-[#e2eaf1] bg-[#f4f8fc] p-3 shadow-xl sm:p-4 md:mr-8`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={siteHeaderData.logo} alt="" className="block h-auto w-28" />
            <div className="mt-3 flex gap-3">
              <div aria-hidden="true" className="hidden w-20 shrink-0 space-y-2 text-xs font-semibold text-[#52677b] sm:block">
                {copy.previewNavigation.map((item, index) => (
                  <div key={item} className={index === 0 ? 'rounded-lg bg-[#dceefc] px-2 py-1 text-[#315c8a]' : 'px-2 py-1'}>{item}</div>
                ))}
              </div>
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:gap-3">
                <div className="rounded-lg border border-[#e2eaf1] bg-white p-3">
                  <strong className="block text-sm text-[#23384d]">{copy.leadsTitle}</strong>
                  <ul className="mt-2 space-y-1 p-0 text-xs text-[#52677b]">
                    {copy.leads.map((lead) => (
                      <li key={lead} className="flex items-center gap-2"><span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full bg-[#3b6fa5]" /><span><span className="block font-semibold text-[#23384d]">{lead}</span>{copy.leadDescription}</span></li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-[#e2eaf1] bg-white p-3">
                  <strong className="block text-sm text-[#23384d]">{copy.jobsTitle}</strong>
                  <ul className="mt-2 space-y-3 p-0 text-xs text-[#52677b]">
                    {copy.jobs.map((job, index) => (
                      <li key={job} className="flex items-center gap-2"><span aria-hidden="true" className={`h-5 w-5 shrink-0 rounded-full border ${index < 2 ? 'border-[#3b6fa5] bg-[#3b6fa5]' : 'border-[#8db5d5] bg-white'}`} /><span className="font-semibold text-[#23384d]">{job}</span></li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
            <div className="mt-3 overflow-hidden rounded-lg border border-[#d4e9e3] bg-white">
              <strong className="block bg-[#e7f4f1] px-3 py-2 text-sm text-[#276c68]">{copy.previewTitle}</strong>
              <div className="grid gap-3 p-3 sm:grid-cols-2">
                <div>
                  <span className="block text-sm font-semibold text-[#23384d]">{copy.previewDescription}</span>
                  <span className="mt-1 block text-xs text-[#52677b]">{copy.previewDetail}</span>
                  <span className="mt-2 inline-block rounded-lg bg-[#e7f4f1] px-3 py-1 text-xs font-semibold text-[#276c68]">{copy.previewStatus}</span>
                </div>
                <div className="rounded-lg bg-[#f4f8fc] p-3">
                  <strong className="block text-xs text-[#23384d]">{copy.previewStep}</strong>
                  <span className="mt-1 block text-xs text-[#52677b]">{copy.previewStepDescription}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
