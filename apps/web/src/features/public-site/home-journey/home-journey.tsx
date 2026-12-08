import { homeJourneyData as copy } from './home-journey.data';
import { HomeJourneyIllustration } from './home-journey-illustrations';

const iconColors = {
  lead: 'bg-[#b2e9db]',
  schedule: 'bg-[#3b6fa5]',
  job: 'bg-[#23384d]',
  reminder: 'bg-[#63ad99]',
};

export function HomeJourney() {
  return (
    <section aria-labelledby="home-journey-heading" className="bg-[#f6fafd] py-12 md:py-14">
      <div className="mx-auto max-w-7xl px-6">
        <h2 id="home-journey-heading" className="sr-only">{copy.title}</h2>
        <ol className="m-0 grid list-none gap-y-10 p-0 sm:grid-cols-2 md:grid-cols-4">
          {copy.steps.map((step, index) => (
            <li key={step.icon} className={`relative px-3 text-center ${index < copy.steps.length - 1 ? 'md:after:absolute md:after:top-11 md:after:left-1/2 md:after:h-px md:after:w-full md:after:bg-[#7ccbb7] md:after:content-[""]' : ''}`}>
              <span className={`relative z-10 mx-auto grid h-24 w-24 place-items-center rounded-3xl ${iconColors[step.icon]}`}>
                <HomeJourneyIllustration type={step.icon} />
              </span>
              <h3 className="mt-4 mb-0 text-xl font-semibold text-[#23384d]">{step.title}</h3>
              <p className="mx-auto mt-3 mb-0 max-w-48 text-base leading-relaxed text-[#52677b]">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
