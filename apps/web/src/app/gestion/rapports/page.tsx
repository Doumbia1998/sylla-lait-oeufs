'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { useMiseAJourAuto } from '../Cloche';
import { aujourdhui, BoutonsPdf, periodeRaccourci, Rapport, VueRapport } from './VueRapport';
import styles from './rapports.module.css';

const RAPPORTS = [
  { id: 'ventes', label: 'Ventes', aide: 'Ventes par jour et par produit' },
  { id: 'reglements', label: 'Règlements', aide: 'Argent reçu par jour et par mode' },
  { id: 'impayes', label: 'Impayés', aide: 'Global, du jour, du mois, de l’année, par client' },
  { id: 'livreurs', label: 'Livreurs', aide: 'Encaissé, versé et reste à verser' },
  { id: 'marges', label: 'Marges', aide: 'Bénéfice par produit et par jour' },
  { id: 'clients', label: 'Clients potentiels', aide: 'Meilleurs, nouveaux, à relancer' },
  { id: 'depenses', label: 'Dépenses', aide: 'Charbon, courant, salaires… par catégorie' },
  { id: 'stock', label: 'Stock', aide: 'Stock restant par produit, lots qui expirent' },
] as const;

/** Rapports avec filtre de dates, affichés à l'écran et téléchargeables en PDF. */
export default function Rapports() {
  const [livreur, setLivreur] = useState<boolean | null>(null);
  useEffect(() => setLivreur(utilisateurConnecte()?.role === 'livreur'), []);
  const [type, setType] = useState<(typeof RAPPORTS)[number]['id']>('ventes');
  // Un livreur ne voit que son propre rapport.
  const chemin = livreur ? '/mon-rapport' : `/rapports/${type}`;
  const [du, setDu] = useState(aujourdhui);
  const [au, setAu] = useState(aujourdhui);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const nomFichier = `sylla-ferme_${livreur ? 'mon-rapport' : type}_${du}${au !== du ? `_au_${au}` : ''}.pdf`;

  const charger = useCallback(() => {
    if (livreur === null) return;
    setErreur(null);
    apiGestion<Rapport>(`${chemin}?du=${du}&au=${au}`).then(setRapport).catch((e) => setErreur(e.message));
  }, [livreur, chemin, du, au]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  function raccourci(p: Parameters<typeof periodeRaccourci>[0]) {
    const [d, a] = periodeRaccourci(p);
    setDu(d);
    setAu(a);
  }

  return (
    <>
      <h1>{livreur ? 'Mon rapport' : 'Rapports'}</h1>

      {livreur ? <p className="doux">Vos livraisons, l&apos;argent encaissé, les frais de livraison et ce que vous avez remis à la ferme.</p> : <div className={styles.onglets} role="tablist">
        {RAPPORTS.map((r) => (
          <button key={r.id} role="tab" aria-selected={type === r.id} onClick={() => setType(r.id)}>
            <strong>{r.label}</strong>
            <span>{r.aide}</span>
          </button>
        ))}
      </div>}

      <div className={`carte ${styles.filtres}`}>
        <div className={styles.dates}>
          <label>Du
            <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} />
          </label>
          <label>Au
            <input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} />
          </label>
        </div>
        <div className={styles.raccourcis}>
          <button onClick={() => raccourci('jour')}>Aujourd&apos;hui</button>
          <button onClick={() => raccourci('hier')}>Hier</button>
          <button onClick={() => raccourci('semaine')}>Cette semaine</button>
          <button onClick={() => raccourci('mois')}>Ce mois</button>
          <button onClick={() => raccourci('annee')}>Cette année</button>
        </div>
        <BoutonsPdf chemin={chemin} du={du} au={au} nomFichier={nomFichier} rapport={rapport} onErreur={setErreur} />
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {rapport && <VueRapport rapport={rapport} />}
    </>
  );
}
