'use client';

import { useEffect, useRef, useState } from 'react';
import { estIpad, navigateurIos } from '@/lib/appareil';

const trait = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const Partager = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...trait}><path d="M12 15V3M8 6.5 12 3l4 3.5M8 10H6v11h12V10h-2" /></svg>
);
const Points = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="19" cy="12" r="2.2" /></svg>
);
const Plus = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...trait}><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>
);
const Coche = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...trait}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);

type Etape = { icone: React.ReactNode; texte: React.ReactNode };

/** Sur iPhone et iPad, Apple ne laisse aucun site s'installer tout seul : on montre les gestes, selon le navigateur. */
export function EtapesIphone({ nom, icone, fermer }: { nom: string; icone: string; fermer: () => void }) {
  const boite = useRef<HTMLDialogElement>(null);
  const [copie, setCopie] = useState<'non' | 'oui' | 'rate'>('non');
  useEffect(() => boite.current?.showModal(), []);

  const ipad = estIpad();
  const nav = navigateurIos(navigator.userAgent);
  const adresse = window.location.origin + (window.location.pathname.startsWith('/gestion') ? '/gestion' : '/');

  const partager: Etape[] =
    nav === 'chrome'
      ? [{ icone: <Partager />, texte: <>Touchez <strong>Partager</strong>, en haut à droite, dans la barre d&apos;adresse</> }]
      : nav === 'autre'
        ? [{ icone: <Partager />, texte: <>Ouvrez le menu du navigateur et touchez <strong>Partager</strong></> }]
        : ipad
          ? [{ icone: <Partager />, texte: <>Touchez <strong>Partager</strong>, en haut à droite</> }]
          : nav === 'safari-26'
            ? [
                { icone: <Points />, texte: <>Touchez les <strong>trois points</strong>, en bas à droite</> },
                { icone: <Partager />, texte: <>Touchez <strong>Partager</strong></> },
              ]
            : [{ icone: <Partager />, texte: <>Touchez <strong>Partager</strong>, en bas de l&apos;écran</> }];
  const etapes: Etape[] = [
    ...partager,
    { icone: <Plus />, texte: <>Descendez et touchez <strong>Sur l&apos;écran d&apos;accueil</strong></> },
    { icone: <Coche />, texte: <>Touchez <strong>Ajouter</strong>, en haut à droite</> },
  ];

  async function copier() {
    try {
      await navigator.clipboard.writeText(adresse);
      setCopie('oui');
    } catch {
      setCopie('rate');
    }
  }
  const boutonCopier = (
    <button type="button" className="bouton clair" onClick={copier}>{copie === 'oui' ? '✓ Adresse copiée' : 'Copier l’adresse du site'}</button>
  );

  return (
    <dialog ref={boite} className="etapes-iphone" aria-labelledby="titre-installer" onClose={fermer} onClick={(e) => e.target === boite.current && boite.current?.close()}>
      <div>
        <header>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={icone} alt="" width={56} height={56} />
          <h2 id="titre-installer">Installer {nom} sur votre {ipad ? 'iPad' : 'iPhone'}</h2>
        </header>
        {nav === 'interne' ? (
          <>
            <p>Cette page est ouverte dans une autre application, qui ne permet pas l&apos;installation. Copiez l&apos;adresse, puis collez-la dans <strong>Safari</strong> ou <strong>Chrome</strong>.</p>
            {boutonCopier}
          </>
        ) : (
          <>
            <ol>
              {etapes.map((e, i) => (
                <li key={i}><span className="numero">{i + 1}</span><span>{e.texte}</span><span className="icone">{e.icone}</span></li>
              ))}
            </ol>
            {(nav === 'chrome' || nav === 'autre') && (
              <details>
                <summary>Je ne vois pas « Sur l&apos;écran d&apos;accueil »</summary>
                <p>Votre {ipad ? 'iPad' : 'iPhone'} est peut-être trop ancien pour l&apos;installer d&apos;ici. Copiez l&apos;adresse et ouvrez-la dans Safari.</p>
                {boutonCopier}
              </details>
            )}
          </>
        )}
        {copie === 'rate' && <p>Notez l&apos;adresse : <strong>{adresse.replace(/^https?:\/\//, '')}</strong></p>}
        <button type="button" className="bouton" onClick={() => boite.current?.close()}>J&apos;ai compris</button>
      </div>
    </dialog>
  );
}
