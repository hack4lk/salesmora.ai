import actions from '../site-actions.module.css';
import { siteSeafoamAction } from '../site-action';
import { siteSwoosh } from '../site-decoration';
import { homeCtaData as copy } from './home-cta.data';

export interface HomeCtaProps {
  links: { createAccount: string; plans: string };
}

export function HomeCta({ links }: HomeCtaProps) {
  return (
    <section aria-labelledby="join-heading" className="overflow-hidden bg-[#e7f4f1] py-12 md:py-16">
      <div className="relative mx-auto w-[90%] max-w-[1120px] px-6 py-10 md:px-12 md:py-12">
        <div aria-hidden="true" className={`${siteSwoosh} -top-[150px] -right-20 hidden size-[380px] md:block`} />
        <div className="relative">
          <p className="m-0 mb-3 text-xs font-bold tracking-widest text-[#276c68] uppercase">{copy.eyebrow}</p>
          <h2 id="join-heading" className="m-0 max-w-brand text-heading leading-tight font-semibold text-[#23384d] md:text-display">{copy.title}</h2>
          <p className="mt-4 mb-0 max-w-brand text-lg leading-relaxed text-[#52677b]">{copy.description}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a href={links.createAccount} className={siteSeafoamAction}>{copy.createAccount}</a>
            <a href={links.plans} className={`${actions.button} ${actions.secondary}`}>{copy.plans}</a>
          </div>
        </div>
      </div>
    </section>
  );
}
