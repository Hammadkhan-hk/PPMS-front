import { useLayoutEffect, useRef } from 'react';

const cards = '.page-heading, .dashboard-filters, .shift-banner, .report-bar, .tabs, .stat, .panel, .tank-card, .mini-summary';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window);
const cardsIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(cards)].filter((card) => !card.parentElement!.closest(cards));

/** Brings the cards in one after another. Those further down come in when they are scrolled to. */
function enter(root: HTMLElement) {
  if (still()) return;
  const arrive = (card: HTMLElement, place: number) => {
    const small = card.matches('.stat, .tank-card, .site-card');
    const timing = { delay: Math.min(place, 9) * 60, fill: 'backwards' as const };
    card.animate(small
      ? [{ opacity: 0, transform: 'translateY(34px) scale(.94)' }, { opacity: 1, offset: 0.45 }, { transform: 'translateY(-4px) scale(1.01)', offset: 0.7 }, { transform: 'none' }]
      : [{ opacity: 0, transform: 'translateY(26px)' }, { transform: 'none' }],
    { ...timing, duration: small ? 620 : 520, easing: 'cubic-bezier(.2, .75, .25, 1)' });
    // The green line runs along the top of the card as it lands, like fuel through a hose.
    if (small) {
      card.animate([{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'scaleX(1)', transformOrigin: 'left', offset: 0.5 }, { transform: 'scaleX(1)', transformOrigin: 'right', offset: 0.501 }, { transform: 'scaleX(0)', transformOrigin: 'right' }],
        { ...timing, delay: timing.delay + 200, duration: 950, easing: 'ease-in-out', pseudoElement: '::before' });
    }
  };
  const found = cardsIn(root);
  const onScreen = found.filter((card) => card.getBoundingClientRect().top < innerHeight);
  onScreen.forEach(arrive);
  const later = new IntersectionObserver((entries) => entries.filter((entry) => entry.isIntersecting).forEach((entry, i) => {
    later.unobserve(entry.target);
    arrive(entry.target as HTMLElement, i);
  }));
  found.filter((card) => !onScreen.includes(card)).forEach((card) => later.observe(card));
  return () => later.disconnect();
}

/** The cards stay where they are and settle softly, for other dates or another site on the same page. */
function settle(root: HTMLElement) {
  if (still()) return;
  cardsIn(root).filter((card) => !card.matches('.page-heading, .dashboard-filters, .report-bar, .tabs')).forEach((card, i) => {
    card.animate([{ opacity: 0.25, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: Math.min(i, 6) * 35, easing: 'cubic-bezier(.2, .75, .25, 1)', fill: 'backwards' });
  });
}

/** The page area. The cards come in once per page, never when only the figures change, and nothing is left behind that could hide a card. */
export function PageContent({ page, site, children }: { page: string; site: string; children: React.ReactNode }) {
  const main = useRef<HTMLElement>(null);
  const last = useRef(page);
  useLayoutEffect(() => enter(main.current!), [page]);
  useLayoutEffect(() => {
    if (last.current === page) settle(main.current!);
    last.current = page;
  }, [site]); // eslint-disable-line react-hooks/exhaustive-deps
  return <main className="content" ref={main}>{children}</main>;
}

/** A part of a page that shows one thing or another, such as a list and one of its records. `soft` is for the same cards with other figures. */
export function PageView({ view, soft, children }: { view: string; soft?: boolean; children: React.ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const last = useRef(view);
  useLayoutEffect(() => {
    if (last.current === view) return;
    last.current = view;
    if (soft) return settle(area.current!);
    window.scrollTo(0, 0);
    return enter(area.current!);
  }, [view, soft]);
  return <div ref={area}>{children}</div>;
}
