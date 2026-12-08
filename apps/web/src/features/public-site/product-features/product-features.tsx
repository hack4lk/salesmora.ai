import { productFeaturesData as copy } from './product-features.data';

const icons = {
  assistant: (
    <svg viewBox="0 0 80 80" aria-hidden="true" focusable="false" className="h-full w-full">
      <circle cx="61" cy="20" r="12" fill="#b2e9db" />
      <path d="M13 21a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v26a8 8 0 0 1-8 8H38l-12 9v-9h-5a8 8 0 0 1-8-8Z" fill="#3b6fa5" />
      <rect x="23" y="23" width="11" height="11" rx="3" fill="#b2e9db" />
      <rect x="38" y="23" width="11" height="11" rx="3" fill="#fff" />
      <rect x="23" y="38" width="11" height="8" rx="3" fill="#7ccbb7" />
      <rect x="38" y="38" width="11" height="8" rx="3" fill="#dceefc" />
      <circle cx="61" cy="55" r="11" fill="#23384d" />
      <path d="M61 49v12m-6-6h12" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  ),
  workflow: (
    <svg viewBox="0 0 80 80" aria-hidden="true" focusable="false" className="h-full w-full">
      <path d="M24 28h13c10 0 8 24 20 24" fill="none" stroke="#3b6fa5" strokeWidth="4" strokeLinecap="round" />
      <rect x="10" y="13" width="29" height="29" rx="7" fill="#3b6fa5" />
      <rect x="16" y="19" width="17" height="17" rx="3" fill="#fff" />
      <path d="M16 25h17m-12-9v6m7-6v6" stroke="#7ccbb7" strokeWidth="2" strokeLinecap="round" />
      <rect x="43" y="39" width="28" height="28" rx="7" fill="#7ccbb7" />
      <path d="M51 56h12l-2-3v-4a4 4 0 0 0-8 0v4Zm4 3h4" fill="none" stroke="#23384d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="57" cy="17" r="7" fill="#b2e9db" />
    </svg>
  ),
  connected: (
    <svg viewBox="0 0 80 80" aria-hidden="true" focusable="false" className="h-full w-full">
      <path d="M24 30h32M24 50h32" stroke="#8db5d5" strokeWidth="3" strokeLinecap="round" />
      <rect x="10" y="13" width="26" height="27" rx="6" fill="#3b6fa5" />
      <circle cx="23" cy="23" r="4" fill="#b2e9db" />
      <path d="M16 34c1-5 3-7 7-7s6 2 7 7" fill="#fff" />
      <rect x="44" y="38" width="27" height="29" rx="6" fill="#7ccbb7" />
      <path d="m51 49 6-5 6 5v9H51Z" fill="#fff" />
      <path d="M56 58v-6h3v6" fill="#3b6fa5" />
      <circle cx="56" cy="23" r="10" fill="#23384d" />
      <path d="m52 23 3 3 5-6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

const iconBackground = { assistant: 'bg-[#e4f4f0]', workflow: 'bg-[#ebf7f4]', connected: 'bg-[#e8f1fb]' };

export function ProductFeatures() {
  return (
    <section id="product" aria-labelledby="product-heading" className="scroll-mt-6 bg-white py-12 md:py-16 min-[1000px]:scroll-mt-[110px]">
      <div className="mx-auto w-[90%] max-w-[1120px]">
        <div className="mb-10 max-w-brand">
          <p className="m-0 mb-3 text-xs font-bold tracking-widest text-[#276c68] uppercase">{copy.eyebrow}</p>
          <h2 id="product-heading" className="m-0 text-heading leading-tight font-semibold text-[#23384d] md:text-display">{copy.title}</h2>
          <p className="mt-4 mb-0 text-lg leading-relaxed text-[#52677b]">{copy.description}</p>
        </div>
        <div className="grid gap-8 sm:grid-cols-2 md:grid-cols-3">
          {copy.features.map(feature => (
            <article key={feature.icon} className="border-t border-[#e2eaf1] pt-6">
              <span className={`grid h-20 w-20 place-items-center rounded-3xl ${iconBackground[feature.icon]}`}>{icons[feature.icon]}</span>
              <h3 className="mt-4 mb-0 text-xl font-semibold text-[#23384d]">{feature.title}</h3>
              <p className="mt-2 mb-0 text-base leading-relaxed text-[#52677b]">{feature.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
