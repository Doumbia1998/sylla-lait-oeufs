'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { useMiseAJourAuto } from '../Cloche';
import { aujourdhui, BoutonsPdf, Rapport, VueRapport } from '../rapports/VueRapport';
import styles from '../rapports/rapports.module.css';

/** Du 1er janvier au 31 décembre (ou à aujourd'hui pour l'année en cours). */
function datesAnnee(annee: number): [string, string] {
  const j = aujourdhui();
  const fin = `${annee}-12-31`;
  return [`${annee}-01-01`, fin > j ? j : fin];
}

/** Bilan de l'année : ce qui a été gagné, les achats aux fournisseurs, les pertes, les dépenses et le résultat. */
export default function Bilan() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const anneeEnCours = Number(aujourdhui().slice(0, 4));
  const annees = [anneeEnCours, anneeEnCours - 1, anneeEnCours - 2];
  const [du, setDu] = useState(() => datesAnnee(anneeEnCours)[0]);
  const [au, setAu] = useState(() => datesAnnee(anneeEnCours)[1]);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const nomFichier = `sylla-ferme_bilan_${du}_au_${au}.pdf`;

  const charger = useCallback(() => {
    if (!admin) return;
    setErreur(null);
    apiGestion<Rapport>(`/rapports/bilan?du=${du}&au=${au}`).then(setRapport).catch((e) => setErreur(e.message));
  }, [admin, du, au]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  function choisirAnnee(a: number) {
    const [d, f] = datesAnnee(a);
    setDu(d);
    setAu(f);
  }

  if (admin === false) return <p className="erreur">Le bilan est réservé aux administrateurs.</p>;

  return (
    <>
      <h1>Bilan de l&apos;année</h1>
      <p className="doux">
        Combien la ferme a gagné, combien elle a payé aux fournisseurs, combien elle a perdu (produits cassés ou périmés) et dépensé, et le résultat : bénéfice ou déficit.
      </p>

      <div className={`carte ${styles.filtres}`}>
        <div className={styles.raccourcis}>
          {annees.map((a) => (
            <button key={a} aria-pressed={du === datesAnnee(a)[0] && au === datesAnnee(a)[1]} onClick={() => choisirAnnee(a)}>
              {a === anneeEnCours ? `Cette année (${a})` : `Année ${a}`}
            </button>
          ))}
        </div>
        <div className={styles.dates}>
          <label>Du
            <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} />
          </label>
          <label>Au
            <input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} />
          </label>
        </div>
        <BoutonsPdf chemin="/rapports/bilan" du={du} au={au} nomFichier={nomFichier} rapport={rapport} onErreur={setErreur} />
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {rapport && <VueRapport rapport={rapport} />}
    </>
  );
}
