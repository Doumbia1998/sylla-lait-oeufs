'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useMiseAJourAuto } from './Cloche';
import { apiGestion } from '@/lib/api-gestion';
import { fcfa } from '@/lib/format';

type Resume = {
  jour: string;
  ventesDuJourFcfa: number;
  commandesDuJour: number;
  mois: { ventesFcfa: number; coutProduitsFcfa: number; pertesFcfa: number; depensesFcfa?: number; margeNetteFcfa: number; margePourcent: number };
  lotsAEcouler: { code: string; produit: string; quantiteRestante: number; expireLe: string; valeurFcfa: number }[];
};

export default function TableauDeBord() {
  const [r, setR] = useState<Resume | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(() => {
    apiGestion<Resume>('/tableau-de-bord').then(setR).catch((e) => setErreur(e.message));
  }, []);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  if (erreur) return <p className="erreur">{erreur}</p>;
  if (!r) return <p className="doux">Chargement…</p>;

  const heure = (d: string) => new Date(d).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <div>
          <h1>Tableau de bord</h1>
          <p className="doux">{new Date(`${r.jour}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="choix">
          <Link className="bouton clair" href="/gestion/pertes">Déclarer une perte</Link>
          <Link className="bouton clair" href="/gestion/stock">Saisir une collecte</Link>
        </div>
      </div>

      <div className="grille" style={{ marginTop: 16 }}>
        <div className="carte"><div className="doux">Ventes du jour</div><h2>{fcfa(r.ventesDuJourFcfa)}</h2></div>
        <div className="carte"><div className="doux">Commandes du jour</div><h2>{r.commandesDuJour}</h2></div>
        <div className="carte"><div className="doux">Bénéfice net du mois</div><h2>{fcfa(r.mois.margeNetteFcfa)}</h2><div className="doux">{r.mois.margePourcent} % des ventes livrées</div></div>
        <div className="carte"><div className="doux">À écouler avant 12 h</div><h2>{r.lotsAEcouler.length} lot{r.lotsAEcouler.length > 1 ? 's' : ''}</h2></div>
      </div>

      <div className="grille" style={{ marginTop: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <section className="carte">
          <h2>Lots à écouler</h2>
          {r.lotsAEcouler.length === 0 ? (
            <p className="doux">Aucun lot n'expire dans les 12 prochaines heures.</p>
          ) : (
            <table>
              <thead><tr><th>Lot</th><th>Reste</th><th>Expire</th><th>Valeur</th></tr></thead>
              <tbody>
                {r.lotsAEcouler.map((l) => (
                  <tr key={l.code}>
                    <td><strong>{l.code}</strong><br /><span className="doux">{l.produit}</span></td>
                    <td>{l.quantiteRestante}</td>
                    <td><span className="pastille rouge">{heure(l.expireLe)}</span></td>
                    <td>{fcfa(l.valeurFcfa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="carte">
          <h2>Ce mois-ci</h2>
          <table>
            <tbody>
              <tr><td>Ventes livrées</td><td>{fcfa(r.mois.ventesFcfa)}</td></tr>
              <tr><td>Coût des produits</td><td>{fcfa(r.mois.coutProduitsFcfa)}</td></tr>
              <tr><td>Pertes</td><td>{fcfa(r.mois.pertesFcfa)}</td></tr>
              <tr><td><Link href="/gestion/depenses">Dépenses</Link></td><td>{fcfa(r.mois.depensesFcfa ?? 0)}</td></tr>
              <tr><td><strong>Bénéfice net</strong></td><td><strong>{fcfa(r.mois.margeNetteFcfa)}</strong></td></tr>
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
