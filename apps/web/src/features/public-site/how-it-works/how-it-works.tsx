import { siteSwoosh } from '../site-decoration';
import { howItWorksData as copy } from './how-it-works.data';

const illustrations = {
  describe: (
    <>
      <path d="M12 17a6 6 0 0 1 6-6h28a6 6 0 0 1 6 6v21a6 6 0 0 1-6 6H29l-9 7v-7h-2a6 6 0 0 1-6-6Z" fill="#fff" />
      <path d="M21 22h15m-15 7h21m-21 7h12" stroke="#3b6fa5" strokeWidth="2.5" strokeLinecap="round" />
      <path d="m45 17 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" fill="#3b6fa5" />
      <circle cx="49" cy="48" r="8" fill="#3b6fa5" />
      <path d="M49 44v8m-4-4h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  review: (
    <>
      <rect x="12" y="11" width="36" height="43" rx="5" fill="#fff" />
      <rect x="21" y="8" width="18" height="7" rx="3.5" fill="#b2e9db" />
      <path d="m20 25 2 2 4-4m-6 13 2 2 4-4" fill="none" stroke="#3b6fa5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M31 25h10M31 36h7" stroke="#8db5d5" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="44" cy="43" r="9" fill="#b2e9db" stroke="#23384d" strokeWidth="2" />
      <path d="m50 49 6 6" stroke="#23384d" strokeWidth="3" strokeLinecap="round" />
      <path d="m40 43 3 3 5-6" fill="none" stroke="#23384d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  run: (
    <>
      <rect x="11" y="13" width="42" height="37" rx="7" fill="#fff" />
      <path d="M11 22h42" stroke="#b2e9db" strokeWidth="3" />
      <circle cx="18" cy="18" r="2" fill="#7ccbb7" />
      <circle cx="25" cy="18" r="2" fill="#8db5d5" />
      <path d="M27 29v15l12-7.5Z" fill="#3b6fa5" stroke="#3b6fa5" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="49" cy="49" r="8" fill="#23384d" />
      <path d="m45 49 3 3 5-6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

const iconBackgrounds = {
  describe: 'bg-[#63ad99]',
  review: 'bg-[#3b6fa5]',
  run: 'bg-[#63ad99]',
};

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-it-works-heading" className="relative scroll-mt-6 overflow-hidden bg-[#f4f8fc] py-12 md:py-14 min-[1000px]:scroll-mt-[110px]">
      <div aria-hidden="true" className={`${siteSwoosh} -top-[190px] -right-[140px] hidden size-[380px] sm:block`} />
      <div className="relative mx-auto w-[90%] max-w-[1120px]">
        <div className="mb-6 max-w-brand">
          <h2 id="how-it-works-heading" className="m-0 text-heading leading-tight font-semibold text-[#23384d] md:text-display"><span className="block">{copy.titleFirst}</span>{' '}<span className="block">{copy.titleSecond}</span></h2>
          <p className="mt-4 mb-0 max-w-[380px] text-lg leading-relaxed text-[#52677b]">{copy.description}</p>
        </div>
        <div className="grid gap-8 sm:grid-cols-2 md:grid-cols-3">
          {copy.steps.map((step, index) => (
            <article key={step.icon} className="relative flex items-start gap-4 rounded-xl bg-white p-6 shadow-[0_8px_24px_#23384d0a]">
              <span className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl ${iconBackgrounds[step.icon]}`}>
                <svg aria-hidden="true" focusable="false" viewBox="0 0 64 64" className="h-full w-full">{illustrations[step.icon]}</svg>
              </span>
              <div className="min-w-0">
                <h3 className="m-0 text-xl font-semibold text-[#23384d]">{step.title}</h3>
                <p className="mt-2 mb-0 text-base leading-relaxed text-[#52677b]">{step.description}</p>
              </div>
              {index < copy.steps.length - 1 && (
                <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="absolute top-1/2 -right-7 z-10 hidden h-6 w-6 -translate-y-1/2 text-[#7ccbb7] md:block">
                  <path d="M3 12h16m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
