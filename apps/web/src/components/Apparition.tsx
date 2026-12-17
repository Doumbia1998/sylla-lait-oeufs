'use client';

import { useEffect } from 'react';

/** Les blocs de la page apparaissent en douceur quand on fait défiler. */
export function Apparition() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    const blocs = document.querySelectorAll<HTMLElement>('main > section:not(:first-child), main .grille > *');
    const obs = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (e.isIntersecting) {
            e.target.classList.add('visible');
            obs.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    blocs.forEach((b, i) => {
      b.classList.add('apparait');
      b.style.transitionDelay = b.parentElement?.classList.contains('grille') ? `${(i % 4) * 80}ms` : '0ms';
      obs.observe(b);
    });
    return () => obs.disconnect();
  }, []);
  return null;
}
