import styles from './MotoLivraison.module.css';

/** Roue en alliage (5 bâtons) : les bâtons tournent, le pneu reste en place. */
function Roue({ cx, cy }: { cx: number; cy: number }) {
  const batons = [0, 72, 144, 216, 288].map((a) => {
    const r = (a * Math.PI) / 180;
    const p = (d: number, da = 0) => `${(cx + d * Math.cos(r + da)).toFixed(1)} ${(cy + d * Math.sin(r + da)).toFixed(1)}`;
    return `M${p(14, -0.22)} L${p(54, -0.07)} L${p(54, 0.07)} L${p(14, 0.22)} Z`;
  });
  return (
    <g>
      <circle cx={cx} cy={cy} r={80} fill="#1f2937" />
      <circle cx={cx} cy={cy} r={80} fill="none" stroke="#111827" strokeWidth={4} strokeDasharray="6 8" />
      <circle cx={cx} cy={cy} r={60} fill="#e5e7eb" />
      <circle cx={cx} cy={cy} r={54} fill="#9ca3af" />
      <g className={styles.rayons}>
        <circle cx={cx} cy={cy} r={54} fill="#4b5563" />
        {batons.map((d) => <path key={d} d={d} fill="#e5e7eb" />)}
        <circle cx={cx} cy={cy} r={18} fill="#d1d5db" stroke="#6b7280" strokeWidth={3} />
        <circle cx={cx + 40} cy={cy} r={3} fill="#111827" />
      </g>
      <circle cx={cx} cy={cy} r={6} fill="#374151" />
    </g>
  );
}

/**
 * Moto de livraison Sylla Ferme : grande caisse blanche avec le logo, l'affiche
 * (les deux affiches se relaient) et les numéros WhatsApp. Animée : roues, route, fumée.
 */
export function MotoLivraison({ whatsapp, anime = true }: { whatsapp: string[]; anime?: boolean }) {
  return (
    <svg
      className={`${styles.moto} ${anime ? styles.anime : ''}`}
      viewBox="0 0 820 530"
      role="img"
      aria-label="Moto de livraison Sylla Ferme avec sa caisse isotherme, le logo et l'affiche Nôno Kené frais"
    >
      <defs>
        <linearGradient id="ml-caisse" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e6ecf5" />
        </linearGradient>
        <linearGradient id="ml-reservoir" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ef4444" />
          <stop offset="1" stopColor="#b91c1c" />
        </linearGradient>
        <linearGradient id="ml-chrome" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f3f4f6" />
          <stop offset="0.5" stopColor="#9ca3af" />
          <stop offset="1" stopColor="#e5e7eb" />
        </linearGradient>
        <clipPath id="ml-boite">
          <rect x="95" y="55" width="290" height="275" rx="20" />
        </clipPath>
        <clipPath id="ml-cadre">
          <rect x="112" y="136" width="128" height="128" rx="12" />
        </clipPath>
        <clipPath id="ml-logo">
          <rect x="108" y="66" width="48" height="48" rx="11" />
        </clipPath>
      </defs>

      {/* Route */}
      <ellipse cx="440" cy="482" rx="340" ry="14" fill="rgba(15,23,42,0.18)" />
      <line className={styles.route} x1="0" y1="508" x2="820" y2="508" stroke="#cbd5e1" strokeWidth="6" strokeLinecap="round" strokeDasharray="46 34" />

      {/* Traits de vitesse */}
      <g className={styles.vitesse} stroke="#93c5fd" strokeWidth="6" strokeLinecap="round">
        <line x1="10" y1="170" x2="70" y2="170" />
        <line x1="30" y1="220" x2="80" y2="220" />
        <line x1="0" y1="270" x2="62" y2="270" />
      </g>

      <g className={styles.corps}>
        {/* Fumée */}
        <g className={styles.fumee} fill="#e2e8f0">
          <circle cx="150" cy="440" r="12" />
          <circle cx="120" cy="430" r="17" />
          <circle cx="86" cy="424" r="22" />
        </g>

        {/* Bras oscillant, amortisseur, porte-bagages */}
        <path d="M250 398 L420 372 L428 392 L258 412 Z" fill="#374151" />
        <path d="M318 300 L292 388" stroke="#dc2626" strokeWidth="10" strokeLinecap="round" />
        <path d="M318 300 L292 388" stroke="#fca5a5" strokeWidth="3" strokeDasharray="3 5" />
        <path d="M150 336 H360 M200 336 L240 372 M330 336 L300 372" stroke="#111827" strokeWidth="8" strokeLinecap="round" fill="none" />
        <rect x="128" y="338" width="34" height="16" rx="4" fill="#f97316" />
        <path d="M150 352 Q205 300 262 318" stroke="#1f2937" strokeWidth="10" fill="none" />

        <Roue cx={250} cy={398} />
        <Roue cx={640} cy={398} />

        {/* Garde-boue avant */}
        <path d="M578 352 Q640 292 706 350" stroke="#dc2626" strokeWidth="12" fill="none" strokeLinecap="round" />

        {/* Moteur et pot d'échappement */}
        <rect x="390" y="318" width="96" height="92" rx="16" fill="#6b7280" />
        <path d="M402 334 H474 M402 350 H474 M402 366 H474" stroke="#9ca3af" strokeWidth="5" strokeLinecap="round" />
        <circle cx="452" cy="392" r="16" fill="#9ca3af" stroke="#4b5563" strokeWidth="4" />
        <path d="M470 400 C450 446 360 448 300 446 L180 438" stroke="url(#ml-chrome)" strokeWidth="20" fill="none" strokeLinecap="round" />
        <path d="M176 438 L160 437" stroke="#374151" strokeWidth="14" strokeLinecap="round" />

        {/* Cadre */}
        <path d="M572 240 L478 330 M560 252 L360 288" stroke="#1f2937" strokeWidth="12" strokeLinecap="round" />

        {/* Cache latéral et selle */}
        <path d="M352 292 L456 286 L470 330 L370 336 Z" fill="url(#ml-reservoir)" />
        <path d="M372 308 L448 304" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.8" />
        <path d="M330 288 Q334 266 362 266 L456 258 Q478 256 474 276 L462 294 L336 298 Z" fill="#111827" />

        {/* Réservoir */}
        <path d="M452 300 C452 258 494 232 548 234 L584 246 C590 272 578 300 548 308 Z" fill="url(#ml-reservoir)" />
        <path d="M474 278 C496 254 528 248 566 252" stroke="#fff" strokeWidth="6" fill="none" strokeLinecap="round" opacity="0.85" />
        <path d="M486 292 C508 274 536 270 570 274" stroke="#fecaca" strokeWidth="3" fill="none" strokeLinecap="round" />

        {/* Fourche, guidon, rétroviseur, phare */}
        <path d="M584 236 L640 398" stroke="url(#ml-chrome)" strokeWidth="16" strokeLinecap="round" />
        <path d="M578 222 L600 200 L626 198" stroke="#111827" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M590 210 L566 150" stroke="#374151" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="562" cy="142" rx="16" ry="11" fill="#1f2937" transform="rotate(-18 562 142)" />
        <path d="M600 214 Q640 206 648 238 Q640 262 606 258 Z" fill="#1f2937" />
        <circle className={styles.phare} cx="636" cy="236" r="14" fill="#fde68a" stroke="#e5e7eb" strokeWidth="4" />

        {/* Caisse de livraison */}
        <path d="M385 66 L414 82 L414 318 L385 330 Z" fill="#cfd8e6" />
        <rect x="95" y="55" width="290" height="275" rx="20" fill="url(#ml-caisse)" stroke="#cbd5e1" strokeWidth="2" />
        <g clipPath="url(#ml-boite)">
          <rect x="95" y="55" width="290" height="70" fill="#1e3a8a" />
          <path d="M95 125 H385" stroke="#facc15" strokeWidth="5" />
        </g>
        <rect x="104" y="62" width="56" height="56" rx="14" fill="#fff" opacity="0.15" />
        <image href="/icones/marque.svg" x="108" y="66" width="48" height="48" clipPath="url(#ml-logo)" />
        <text x="168" y="92" fill="#fff" fontSize="27" fontWeight="800" fontFamily="inherit">Sylla Ferme</text>
        <text x="169" y="112" fill="#bfdbfe" fontSize="14" fontWeight="600" fontFamily="inherit">Lait et Œufs · Bamako</text>
        <rect x="236" y="58" width="22" height="7" rx="3" fill="#9ca3af" />

        {/* Affiches qui se relaient */}
        <rect x="108" y="132" width="136" height="136" rx="15" fill="#fff" stroke="#e2e8f0" strokeWidth="2" />
        <g clipPath="url(#ml-cadre)">
          <image href="/images/affiche-nono-kene.jpg" x="112" y="136" width="128" height="128" preserveAspectRatio="xMidYMid slice" />
          <image className={styles.affiche2} href="/images/affiche-produits-laitiers.jpg" x="112" y="136" width="128" height="128" preserveAspectRatio="xMidYMid slice" />
        </g>

        <text x="256" y="160" fill="#1e3a8a" fontSize="19" fontWeight="800" fontStyle="italic" fontFamily="inherit">Nôno Kené</text>
        <text x="256" y="184" fill="#1e3a8a" fontSize="19" fontWeight="700" fontStyle="italic" fontFamily="inherit">frais</text>
        <text x="256" y="206" fill="#475569" fontSize="12.5" fontWeight="600" fontFamily="inherit">Lait naturel</text>
        <text x="256" y="222" fill="#475569" fontSize="12.5" fontWeight="600" fontFamily="inherit">de la ferme</text>
        <rect x="254" y="234" width="120" height="30" rx="15" fill="#facc15" />
        <text x="314" y="254" textAnchor="middle" fill="#1e3a8a" fontSize="13.5" fontWeight="800" fontFamily="inherit">Livré chez vous</text>

        <rect x="108" y="280" width="266" height="38" rx="19" fill="#16a34a" />
        <circle cx="130" cy="299" r="11" fill="#fff" />
        <path d="M125 304 l1.5-4.5 a6 6 0 1 1 3 3 z" fill="#16a34a" />
        <text x="148" y="305" fill="#fff" fontSize="16" fontWeight="800" fontFamily="inherit">{whatsapp.join('  ·  ')}</text>
        <rect x="395" y="290" width="8" height="18" rx="2" fill="#f97316" />
      </g>
    </svg>
  );
}
