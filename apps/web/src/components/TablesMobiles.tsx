'use client';

import { useEffect } from 'react';

/**
 * Sur téléphone, chaque ligne de tableau s'affiche comme une petite carte.
 * Ce composant recopie le titre de chaque colonne dans les cellules (data-label)
 * pour que la carte garde « Client : … », « Total : … », etc.
 */
export function TablesMobiles() {
  useEffect(() => {
    let attente = 0;
    const etiqueter = () => {
      document.querySelectorAll('table').forEach((table) => {
        const titres = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
        if (titres.length === 0) {
          table.classList.add('sans-titres');
          return;
        }
        table.querySelectorAll('tbody tr').forEach((tr) => {
          Array.from(tr.children).forEach((td, i) => {
            const t = titres[i] ?? '';
            if (td.getAttribute('data-label') !== t) td.setAttribute('data-label', t);
          });
        });
      });
    };
    etiqueter();
    const obs = new MutationObserver(() => {
      cancelAnimationFrame(attente);
      attente = requestAnimationFrame(etiqueter);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      cancelAnimationFrame(attente);
    };
  }, []);
  return null;
}
