'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './Diaporama.module.css';

type Diapo = {
  pastille: string;
  titre: string;
  texte: string;
  fond: string;
  visuel: { image: string; alt: string } | { dessin: 'oeufs' | 'moto' };
};

const DIAPOS: Diapo[] = [
  {
    pastille: 'Nôno Kené frais',
    titre: 'Le lait de la ferme, livré frais chaque matin',
    texte: 'Collecté le matin, conditionné le jour même et livré au frais chez vous.',
    fond: 'linear-gradient(135deg, #e6ecfa 0%, #fffdf6 70%)',
    visuel: { image: '/images/affiche-nono-kene.jpg', alt: 'Affiche du lait Nôno Kené frais : lait frais et fenê en sachets' },
  },
  {
    pastille: 'Fenê',
    titre: 'Fenê sucré ou nature, en 500 ml ou 1 litre',
    texte: 'Notre lait caillé, préparé à la ferme : doux, frais et naturel.',
    fond: 'linear-gradient(135deg, #fff3d6 0%, #fffdf6 70%)',
    visuel: { image: '/images/affiche-produits-laitiers.jpg', alt: 'Nos produits laitiers : lait frais et fenê, sucré ou non sucré' },
  },
  {
    pastille: 'Œufs frais',
    titre: 'Des œufs frais, au plateau de 30',
    texte: 'Pour la maison, la boutique ou le restaurant. Livrés avec votre lait.',
    fond: 'linear-gradient(135deg, #fdeee0 0%, #fffdf6 70%)',
    visuel: { dessin: 'oeufs' },
  },
  {
    pastille: 'Livraison à domicile',
    titre: 'Commandez, on vous livre dans votre quartier',
    texte: 'Payez par Orange Money, Moov Money, Wave ou en espèces à la livraison.',
    fond: 'linear-gradient(135deg, #e3f2e4 0%, #fffdf6 70%)',
    visuel: { dessin: 'moto' },
  },
];

const DUREE = 6000;

function DessinOeufs() {
  const oeufs = [0, 1, 2, 3, 4].flatMap((l) => [0, 1, 2, 3, 4].map((c) => ({ l, c })));
  return (
    <svg viewBox="0 0 400 400" role="img" aria-label="Un plateau d'œufs frais" className={styles.dessin}>
      <circle cx="200" cy="200" r="180" fill="#fbd9b0" opacity="0.45" />
      <g transform="translate(200 215) rotate(-8)">
        <rect x="-150" y="-120" width="300" height="250" rx="26" fill="#d9c3a0" />
        <rect x="-138" y="-108" width="276" height="226" rx="20" fill="#e8d6b8" />
        {oeufs.map(({ l, c }, i) => (
          <g key={i} transform={`translate(${-110 + c * 55} ${-80 + l * 45})`}>
            <ellipse cx="0" cy="6" rx="20" ry="10" fill="#c9b18c" />
            {/* Le mouvement est sur un groupe intérieur : une animation CSS remplacerait la position. */}
            <g className={styles.oeuf} style={{ animationDelay: `${i * 90}ms` }}>
              <ellipse cx="0" cy="-4" rx="17" ry="21" fill={i % 7 === 3 ? '#fffaf0' : '#f6dcbc'} />
              <ellipse cx="-6" cy="-12" rx="5" ry="7" fill="#fff" opacity="0.6" />
            </g>
          </g>
        ))}
      </g>
      <g transform="translate(300 70)">
        <g className={styles.etiquette}>
          <circle r="46" fill="#2f7d32" />
          <text textAnchor="middle" y="-4" fill="#fff" fontSize="26" fontWeight="700" fontFamily="system-ui, sans-serif">30</text>
          <text textAnchor="middle" y="20" fill="#fff" fontSize="14" fontFamily="system-ui, sans-serif">œufs</text>
        </g>
      </g>
    </svg>
  );
}

function DessinMoto() {
  return (
    <svg viewBox="0 0 400 400" role="img" aria-label="Livreur à moto avec une glacière" className={styles.dessin}>
      <circle cx="200" cy="200" r="180" fill="#bfe3c1" opacity="0.5" />
      <circle cx="300" cy="95" r="34" fill="#ffd36b" className={styles.soleil} />
      <path d="M20 300 Q120 280 200 300 T380 300" stroke="#9cc79f" strokeWidth="6" fill="none" />
      <g className={styles.roule}>
        <g className={styles.vitesse} stroke="#1b3a8c" strokeWidth="5" strokeLinecap="round" opacity="0.35">
          <line x1="20" y1="200" x2="70" y2="200" />
          <line x1="35" y1="225" x2="80" y2="225" />
          <line x1="15" y1="250" x2="60" y2="250" />
        </g>
        {/* glacière */}
        <rect x="95" y="150" width="78" height="66" rx="10" fill="#1b3a8c" />
        <rect x="103" y="160" width="62" height="16" rx="5" fill="#fff" opacity="0.9" />
        <text x="134" y="173" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1b3a8c" fontFamily="system-ui, sans-serif">FRAIS</text>
        {/* moto */}
        <path d="M110 255 L180 225 L250 225 L285 255 Z" fill="#c62828" />
        <path d="M240 225 L262 180 L282 182" stroke="#333" strokeWidth="8" strokeLinecap="round" fill="none" />
        <circle cx="120" cy="268" r="32" fill="#222" />
        <circle cx="120" cy="268" r="13" fill="#bbb" />
        <circle cx="290" cy="268" r="32" fill="#222" />
        <circle cx="290" cy="268" r="13" fill="#bbb" />
        {/* livreur */}
        <path d="M185 225 L200 165 L235 168 L248 225 Z" fill="#2f7d32" />
        <circle cx="216" cy="140" r="24" fill="#7a4a2a" />
        <path d="M190 138 A26 26 0 0 1 242 138 Z" fill="#1b3a8c" />
        <path d="M230 175 L268 183" stroke="#7a4a2a" strokeWidth="9" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function Diaporama({ whatsapp, lienWhatsapp }: { whatsapp: string; lienWhatsapp: string }) {
  const [actif, setActif] = useState(0);
  const [pause, setPause] = useState(false);
  const [reduit, setReduit] = useState(false);
  const depart = useRef<number | null>(null);

  const aller = useCallback((i: number) => setActif((i + DIAPOS.length) % DIAPOS.length), []);

  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduit(m.matches);
  }, []);
  useEffect(() => {
    if (pause || reduit) return;
    const t = setTimeout(() => aller(actif + 1), DUREE);
    return () => clearTimeout(t);
  }, [actif, pause, reduit, aller]);

  return (
    <section
      className={styles.diaporama}
      aria-roledescription="carrousel"
      aria-label="Nos produits"
      onMouseEnter={() => setPause(true)}
      onMouseLeave={() => setPause(false)}
      onTouchStart={(e) => (depart.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (depart.current == null) return;
        const dx = e.changedTouches[0].clientX - depart.current;
        if (Math.abs(dx) > 40) aller(actif + (dx < 0 ? 1 : -1));
        depart.current = null;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') aller(actif + 1);
        if (e.key === 'ArrowLeft') aller(actif - 1);
      }}
    >
      {DIAPOS.map((d, i) => (
        <div
          key={d.titre}
          className={`${styles.diapo} ${i === actif ? styles.active : ''}`}
          style={{ background: d.fond }}
          role="group"
          aria-roledescription="diapositive"
          aria-label={`${i + 1} sur ${DIAPOS.length}`}
          aria-hidden={i !== actif}
        >
          <div className={`conteneur ${styles.grille}`}>
            <div className={styles.texte}>
              <span className="pastille">{d.pastille}</span>
              <h2 className={styles.titre}>{d.titre}</h2>
              <p>{d.texte}</p>
              <div className={styles.actions}>
                <Link className="bouton" href="/commander" tabIndex={i === actif ? 0 : -1}>Commander en ligne</Link>
                <a className="bouton vert" href={lienWhatsapp} tabIndex={i === actif ? 0 : -1}>WhatsApp {whatsapp}</a>
              </div>
            </div>
            <div className={styles.visuel}>
              {'image' in d.visuel ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.visuel.image} alt={d.visuel.alt} width={900} height={900} loading={i === 0 ? 'eager' : 'lazy'} className={styles.affiche} />
              ) : d.visuel.dessin === 'oeufs' ? (
                <DessinOeufs />
              ) : (
                <DessinMoto />
              )}
            </div>
          </div>
        </div>
      ))}

      <button className={`${styles.fleche} ${styles.gauche}`} onClick={() => aller(actif - 1)} aria-label="Diapositive précédente">‹</button>
      <button className={`${styles.fleche} ${styles.droite}`} onClick={() => aller(actif + 1)} aria-label="Diapositive suivante">›</button>
      <div className={styles.points}>
        {DIAPOS.map((d, i) => (
          <button key={d.titre} onClick={() => aller(i)} aria-label={`Voir : ${d.pastille}`} aria-current={i === actif}>
            <span style={{ animationDuration: `${DUREE}ms`, animationPlayState: pause || reduit ? 'paused' : 'running' }} key={`${i}-${actif}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
