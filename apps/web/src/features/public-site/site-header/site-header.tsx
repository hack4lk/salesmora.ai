'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CloseOutlined, MenuOutlined } from '@salesmora/ui';
import { siteHeaderData as copy } from './site-header.data';
import { siteHeaderAction, siteSeafoamAction } from '../site-action';

export interface SiteHeaderProps {
  links: {
    home: string;
    product: string;
    howItWorks: string;
    plans: string;
    faq: string;
    signIn: string;
    createAccount: string;
  };
  createAccountStyle?: 'blue' | 'seafoam';
  stickyOnDesktop?: boolean;
}

const navigationLink = 'inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-[#23384d] no-underline hover:text-[#3b6fa5] hover:underline hover:underline-offset-4 focus-visible:focus-ring min-[1000px]:min-h-0 min-[1000px]:rounded-none min-[1000px]:px-0';

export function SiteHeader({ links, createAccountStyle = 'blue', stickyOnDesktop = false }: SiteHeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!stickyOnDesktop) return;
    const updateScrolled = () => setScrolled(window.scrollY > 8);
    updateScrolled();
    window.addEventListener('scroll', updateScrolled, { passive: true });
    return () => window.removeEventListener('scroll', updateScrolled);
  }, [stickyOnDesktop]);

  useEffect(() => {
    if (!menuOpen) return;
    const desktop = window.matchMedia('(min-width: 1000px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    closeOnDesktop();
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [menuOpen]);

  return (
    <header onKeyDown={(event) => {
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }} className={`bg-[#f4f8fc] ${stickyOnDesktop ? 'min-[1000px]:sticky min-[1000px]:top-0 min-[1000px]:z-50 min-[1000px]:motion-safe:transition-shadow min-[1000px]:motion-safe:duration-300' : ''} ${stickyOnDesktop && scrolled ? 'min-[1000px]:shadow-[0_8px_24px_rgba(35,56,77,0.12)]' : ''}`}>
      <div className="mx-auto grid min-h-[86px] w-[calc(100%-32px)] max-w-[1120px] grid-cols-[1fr_auto] items-center gap-x-4 py-4 min-[601px]:w-[calc(100%-48px)] min-[1000px]:w-[90%] min-[1000px]:grid-cols-[1fr_auto_1fr] min-[1000px]:gap-6 min-[1000px]:py-0">
        <a href={links.home} aria-label={copy.homeLabel} className="justify-self-start focus-visible:focus-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={copy.logo} alt={copy.brand} width={240} className="block h-auto w-[168px] min-[401px]:w-[145px] min-[601px]:w-[190px] min-[1000px]:w-60" />
        </a>
        <button ref={menuButton} type="button" aria-label={menuOpen ? copy.closeMenu : copy.openMenu} aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen(!menuOpen)} className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-line text-primary hover:bg-white focus-visible:focus-ring min-[1000px]:hidden">
          {menuOpen ? <CloseOutlined aria-hidden="true" /> : <MenuOutlined aria-hidden="true" />}
        </button>
        <div id={menuId} className={`${menuOpen ? 'flex' : 'hidden'} col-span-2 flex-col gap-3 pt-4 min-[1000px]:contents`}>
          <nav aria-label={copy.mainNavigation} onClick={() => setMenuOpen(false)} className="flex flex-col items-stretch gap-1 min-[1000px]:col-span-1 min-[1000px]:flex-row min-[1000px]:items-center min-[1000px]:gap-7">
            <a className={navigationLink} href={links.product}>{copy.product}</a>
            <a className={navigationLink} href={links.howItWorks}>{copy.howItWorks}</a>
            <a className={navigationLink} href={links.plans}>{copy.plans}</a>
            <a className={navigationLink} href={links.faq}>{copy.faq}</a>
          </nav>
          <nav aria-label={copy.accountNavigation} onClick={() => setMenuOpen(false)} className="flex flex-col items-stretch gap-3 min-[1000px]:flex-row min-[1000px]:items-center min-[1000px]:justify-end min-[1000px]:gap-7">
            <a className={navigationLink} href={links.signIn}>{copy.signIn}</a>
            <a href={links.createAccount} className={createAccountStyle === 'seafoam' ? siteSeafoamAction : siteHeaderAction}>
              {copy.createAccount}
            </a>
          </nav>
        </div>
      </div>
    </header>
  );
}
