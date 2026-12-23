'use client';

import { useEffect, useRef, useState } from 'react';
import { fcfa } from '@/lib/format';
import { simple } from '../caisse/Comptes';
import css from './vente.module.css';

export type Zone = { id: number; nom: string; fraisFcfa: number; actif: boolean };

/** Liste déroulante des frais de livraison par quartier, avec une recherche en haut de la liste. */
export function ChoixQuartier({ zones, choisi, choisir }: { zones: Zone[]; choisi: number | null; choisir: (id: number | null) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [cherche, setCherche] = useState('');
  const boite = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const zone = zones.find((z) => z.id === choisi);
  const trouvees = zones.filter((z) => simple(z.nom).includes(simple(cherche.trim())));

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (!boite.current?.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener('pointerdown', dehors);
    return () => document.removeEventListener('pointerdown', dehors);
  }, [ouvert]);

  function prendre(id: number | null) {
    choisir(id);
    setCherche('');
    setOuvert(false);
    bouton.current?.focus();
  }

  return (
    <div ref={boite} className={css.quartier} onKeyDown={(e) => e.key === 'Escape' && setOuvert(false)}>
      <span id="titre-quartier" className={css.titreQuartier}>Frais de livraison (facultatif)</span>
      <button ref={bouton} type="button" className={css.ouvrirQuartier} aria-expanded={ouvert} aria-labelledby="titre-quartier valeur-quartier" onClick={() => setOuvert(!ouvert)}>
        <span id="valeur-quartier">{zone ? `${zone.nom} · ${zone.fraisFcfa ? fcfa(zone.fraisFcfa) : 'gratuit'}` : 'Pas de livraison'}</span>
        <span aria-hidden="true">{ouvert ? '▴' : '▾'}</span>
      </button>
      {ouvert && (
        <div className={css.listeQuartiers}>
          <input
            type="search"
            autoFocus
            value={cherche}
            onChange={(e) => setCherche(e.target.value)}
            onKeyDown={(e) => {
              // Entrée prend le premier quartier trouvé, sans valider la vente.
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (cherche.trim() && trouvees[0]) prendre(trouvees[0].id);
            }}
            placeholder="🔍 Chercher un quartier…"
            aria-label="Chercher un quartier"
            autoComplete="off"
          />
          <ul>
            {!cherche.trim() && (
              <li><button type="button" aria-pressed={choisi === null} onClick={() => prendre(null)}>Pas de livraison</button></li>
            )}
            {trouvees.map((z) => (
              <li key={z.id}>
                <button type="button" aria-pressed={z.id === choisi} onClick={() => prendre(z.id)}>
                  <span>{z.nom}</span>
                  <strong>{z.fraisFcfa ? fcfa(z.fraisFcfa) : 'gratuit'}</strong>
                </button>
              </li>
            ))}
          </ul>
          {trouvees.length === 0 && <p className="doux">Aucun quartier trouvé. Ajoutez-le dans le menu « Livreurs ».</p>}
        </div>
      )}
    </div>
  );
}
