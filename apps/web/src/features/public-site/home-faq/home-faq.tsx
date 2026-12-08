import { AddOutlined } from '@salesmora/ui';
import { homeFaqData as copy } from './home-faq.data';

export function HomeFaq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-6 bg-[#f4f8fc] py-12 md:py-16 min-[1000px]:scroll-mt-[110px]">
      <div className="mx-auto grid w-[90%] max-w-[1120px] gap-8 md:grid-cols-3">
        <div>
          <p className="m-0 mb-3 text-xs font-bold tracking-widest text-[#276c68] uppercase">{copy.eyebrow}</p>
          <h2 id="faq-heading" className="m-0 text-heading leading-tight font-semibold text-[#23384d] md:text-display">{copy.title}</h2>
        </div>
        <div className="space-y-3 md:col-span-2">
          {copy.questions.map(item => (
            <details key={item.question} className="group rounded-xl border border-[#e2eaf1] bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-5 text-lg font-semibold text-[#23384d] focus-visible:focus-ring [&::-webkit-details-marker]:hidden">
                {item.question}
                <AddOutlined aria-hidden="true" className="shrink-0 text-[#3b6fa5] transition-transform group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="m-0 px-5 pb-5 text-base leading-relaxed text-[#52677b]">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
