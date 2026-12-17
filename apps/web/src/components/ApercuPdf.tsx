'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './ApercuPdf.module.css';

/**
 * Aperçu d'un PDF dans l'application. Les pages sont dessinées avec pdf.js,
 * car Chrome sur Android ne sait pas afficher un PDF dans la page.
 * (Le fichier public/pdfjs/pdf.worker.min.mjs doit venir de la même version de pdfjs-dist.)
 */
export function ApercuPdf({
  pdf,
  titre,
  onFermer,
  onTelecharger,
  onPartager,
}: {
  pdf: Blob;
  titre: string;
  onFermer: () => void;
  onTelecharger: () => void;
  onPartager?: () => void;
}) {
  const pages = useRef<HTMLDivElement>(null);
  const [etat, setEtat] = useState<'chargement' | 'pret' | 'erreur'>('chargement');
  const [nbPages, setNbPages] = useState(0);

  useEffect(() => {
    let annule = false;
    const conteneur = pages.current;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) }).promise;
        if (annule || !conteneur) return;
        setNbPages(doc.numPages);
        conteneur.innerHTML = '';
        const largeur = Math.min(conteneur.clientWidth - 16, 900);
        const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const vue = page.getViewport({ scale: (largeur / base.width) * ratio });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(vue.width);
          canvas.height = Math.floor(vue.height);
          canvas.style.width = `${largeur}px`;
          canvas.setAttribute('aria-label', `Page ${n} sur ${doc.numPages}`);
          canvas.className = styles.page;
          conteneur.appendChild(canvas);
          await page.render({ canvas, viewport: vue }).promise;
          if (annule) return;
          if (n === 1) setEtat('pret');
        }
      } catch {
        if (!annule) setEtat('erreur');
      }
    })();
    return () => {
      annule = true;
    };
  }, [pdf]);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', echap);
      document.body.style.overflow = '';
    };
  }, [onFermer]);

  return (
    <div className={styles.fond} role="dialog" aria-modal="true" aria-label={`Aperçu : ${titre}`}>
      <div className={styles.barre}>
        <div className={styles.titre}>
          <strong>Aperçu du PDF</strong>
          <span>{titre}{nbPages > 1 ? ` · ${nbPages} pages` : ''}</span>
        </div>
        <div className={styles.boutons}>
          <button className="bouton" onClick={onTelecharger}>⬇ Télécharger</button>
          {onPartager && <button className="bouton clair" onClick={onPartager}>Partager</button>}
          <button className={styles.fermer} onClick={onFermer} aria-label="Fermer l'aperçu">✕</button>
        </div>
      </div>
      <div className={styles.zone}>
        {etat === 'chargement' && <p className={styles.info}>Préparation de l&apos;aperçu…</p>}
        {etat === 'erreur' && <p className={styles.info}>L&apos;aperçu ne s&apos;affiche pas sur cet appareil. Utilisez « Télécharger ».</p>}
        <div ref={pages} className={styles.pages} />
      </div>
    </div>
  );
}
