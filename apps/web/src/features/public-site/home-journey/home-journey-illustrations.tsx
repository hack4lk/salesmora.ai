import type { ReactNode } from 'react';
import { homeJourneyData } from './home-journey.data';

const illustrations = {
  lead: (
    <>
      <circle cx="72" cy="24" r="13" fill="#d9f4ed" />
      <path d="M17 47 48 28l31 19v27a6 6 0 0 1-6 6H23a6 6 0 0 1-6-6Z" fill="#3b6fa5" />
      <rect x="28" y="23" width="40" height="43" rx="5" fill="#fff" />
      <circle cx="48" cy="36" r="6" fill="#7ccbb7" />
      <path d="M37 53c1-6 5-9 11-9s10 3 11 9" fill="#3b6fa5" />
      <path d="m18 48 25 19a8 8 0 0 0 10 0l25-19v26a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6Z" fill="#eaf4fb" />
      <path d="m18 74 22-16m38 16L56 58" fill="none" stroke="#8db5d5" strokeWidth="2" />
      <circle cx="73" cy="25" r="9" fill="#3b6fa5" />
      <path d="M73 21v8m-4-4h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  schedule: (
    <>
      <circle cx="22" cy="70" r="12" fill="#5387b8" />
      <rect x="18" y="19" width="58" height="59" rx="8" fill="#fff" />
      <path d="M18 27a8 8 0 0 1 8-8h42a8 8 0 0 1 8 8v9H18Z" fill="#b2e9db" />
      <path d="M32 15v10m30-10v10" stroke="#23384d" strokeWidth="3" strokeLinecap="round" />
      <rect x="29" y="44" width="8" height="8" rx="2" fill="#dceefc" />
      <rect x="43" y="44" width="8" height="8" rx="2" fill="#3b6fa5" />
      <rect x="57" y="44" width="8" height="8" rx="2" fill="#dceefc" />
      <rect x="29" y="58" width="8" height="8" rx="2" fill="#dceefc" />
      <rect x="43" y="58" width="8" height="8" rx="2" fill="#dceefc" />
      <circle cx="70" cy="68" r="14" fill="#23384d" stroke="#3b6fa5" strokeWidth="3" />
      <path d="M70 61v7l5 3" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  job: (
    <>
      <circle cx="75" cy="23" r="13" fill="#315c8a" />
      <rect x="18" y="19" width="58" height="60" rx="8" fill="#f4f8fc" />
      <rect x="28" y="14" width="38" height="12" rx="6" fill="#7ccbb7" />
      <path d="m30 42 3 3 5-6" fill="none" stroke="#3b6fa5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45 42h19" stroke="#8db5d5" strokeWidth="3" strokeLinecap="round" />
      <path d="m30 55 3 3 5-6" fill="none" stroke="#3b6fa5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45 55h15" stroke="#8db5d5" strokeWidth="3" strokeLinecap="round" />
      <circle cx="34" cy="68" r="4" fill="none" stroke="#8db5d5" strokeWidth="2" />
      <path d="M45 68h11" stroke="#8db5d5" strokeWidth="3" strokeLinecap="round" />
      <circle cx="72" cy="72" r="13" fill="#7ccbb7" stroke="#23384d" strokeWidth="3" />
      <path d="m66 72 4 4 7-8" fill="none" stroke="#23384d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  reminder: (
    <>
      <circle cx="73" cy="25" r="13" fill="#8bd2bd" />
      <path d="M19 25a7 7 0 0 1 7-7h44a7 7 0 0 1 7 7v27a7 7 0 0 1-7 7H49l-11 9v-9H26a7 7 0 0 1-7-7Z" fill="#fff" />
      <path d="M30 31h30m-30 9h22m-22 9h14" stroke="#8db5d5" strokeWidth="3" strokeLinecap="round" />
      <circle cx="28" cy="73" r="10" fill="#dceefc" stroke="#63ad99" strokeWidth="2" />
      <circle cx="48" cy="73" r="10" fill="#3b6fa5" stroke="#63ad99" strokeWidth="2" />
      <circle cx="68" cy="73" r="10" fill="#23384d" stroke="#63ad99" strokeWidth="2" />
      <circle cx="28" cy="70" r="3" fill="#3b6fa5" />
      <path d="M22 78c1-4 3-6 6-6s5 2 6 6" fill="#3b6fa5" />
      <circle cx="48" cy="70" r="3" fill="#fff" />
      <path d="M42 78c1-4 3-6 6-6s5 2 6 6" fill="#fff" />
      <circle cx="68" cy="70" r="3" fill="#b2e9db" />
      <path d="M62 78c1-4 3-6 6-6s5 2 6 6" fill="#b2e9db" />
      <circle cx="74" cy="24" r="9" fill="#3b6fa5" />
      <path d="M74 20v5m0 3h.01" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
} satisfies Record<(typeof homeJourneyData.steps)[number]['icon'], ReactNode>;

export function HomeJourneyIllustration({ type }: { type: keyof typeof illustrations }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 96 96" className="h-full w-full">{illustrations[type]}</svg>;
}
