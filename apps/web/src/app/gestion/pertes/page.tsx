'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import { fcfa } from '@/lib/format';

type Produit = { id: number; nom: string; format: string; piecesParUnite: number };
type Raison = 'casse' | 'perime' | 'tourne' | 'autre';
type LignePerte = { perte: { id: number; quantite: number; raison: Raison; coutFcfa: number; note: string | null; creeLe: string }; produit: { nom: string; format: string } };
type LigneLot = { lot: { id: number; code: string; produitId: number; quantiteRestante: number } };

const RAISONS: { id: Raison; label: string }[] = [
  { id: 'casse', label: 'Œufs cassés' },
  { id: 'perime', label: 'Lait périmé' },
  { id: 'tourne', label: 'Lait tourné' },
  { id: 'autre', label: 'Autre' },
];

export default function Pertes() {
  const [produits, setProduits] = useState<Produit[]>([]);
  const [lots, setLots] = useState<LigneLot[]>([]);
  const [liste, setListe] = useState<LignePerte[]>([]);
  const [produitId, setProduitId] = useState(0);
  const [lotId, setLotId] = useState<number | ''>('');
  const [quantite, setQuantite] = useState('');
  const [raison, setRaison] = useState<Raison>('casse');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(() => {
    apiGestion<LignePerte[]>('/pertes').then(setListe).catch((e) => setErreur(e.message));
    apiGestion<LigneLot[]>('/stock/lots').then(setLots).catch(() => {});
  }, []);

  useEffect(() => {
    apiGestion<Produit[]>('/produits/gestion').then((p) => { setProduits(p); setProduitId(p[0]?.id ?? 0); });
    charger();
  }, [charger]);

  const produit = produits.find((p) => p.id === produitId);
  const lotsDuProduit = lots.filter((l) => l.lot.produitId === produitId);

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    try {
      await apiGestion('/pertes', {
        method: 'POST',
        body: JSON.stringify({ produitId, lotId: lotId || undefined, quantite: Number(quantite), raison, note: note || undefined }),
      });
      setMessage(`Perte enregistrée : ${RAISONS.find((r) => r.id === raison)?.label}. Elle comptera dans les marges.`);
      setQuantite('');
      setNote('');
      setLotId('');
      charger();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur');
    }
  }

  return (
    <>
      <h1>Pertes</h1>
      <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <form className="carte" onSubmit={enregistrer}>
          <h2>Déclarer une perte</h2>
          <label htmlFor="produit">Produit</label>
          <select id="produit" value={produitId} onChange={(e) => { setProduitId(Number(e.target.value)); setLotId(''); }}>
            {produits.map((p) => <option key={p.id} value={p.id}>{p.nom} · {p.format}</option>)}
          </select>
          <label htmlFor="lot">Lot (facultatif, retire du stock)</label>
          <select id="lot" value={lotId} onChange={(e) => setLotId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Aucun</option>
            {lotsDuProduit.map((l) => <option key={l.lot.id} value={l.lot.id}>{l.lot.code} · reste {l.lot.quantiteRestante}</option>)}
          </select>
          <label htmlFor="qte">Quantité {produit && produit.piecesParUnite > 1 ? '(en pièces, ex. nombre d\u2019œufs)' : ''}</label>
          <input id="qte" type="number" min={1} required value={quantite} onChange={(e) => setQuantite(e.target.value)} />
          <label>Raison</label>
          <div className="choix">
            {RAISONS.map((r) => (
              <button type="button" key={r.id} aria-pressed={raison === r.id} onClick={() => setRaison(r.id)}>{r.label}</button>
            ))}
          </div>
          <label htmlFor="note">Note (facultatif)</label>
          <input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tournée 2, chaleur…" />
          {message && <p role="status">{message}</p>}
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <button className="bouton" style={{ marginTop: 16 }}>Enregistrer la perte</button>
        </form>
        <section className="carte" style={{ overflowX: 'auto' }}>
          <h2>Dernières pertes</h2>
          {liste.length === 0 ? <p className="doux">Aucune perte déclarée.</p> : (
            <table>
              <thead><tr><th>Date</th><th>Produit</th><th>Qté</th><th>Raison</th><th>Coût</th><th></th></tr></thead>
              <tbody>
                {liste.map(({ perte, produit: p }) => (
                  <tr key={perte.id}>
                    <td>{new Date(perte.creeLe).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>{p.nom} · {p.format}{perte.note && <><br /><span className="doux">{perte.note}</span></>}</td>
                    <td>{perte.quantite}</td>
                    <td>{RAISONS.find((r) => r.id === perte.raison)?.label}</td>
                    <td>{fcfa(perte.coutFcfa)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <BoutonModifier type="perte" id={perte.id} libelle={`la perte (${p.nom})`} apres={charger} champs={[
                        { nom: 'quantite', label: 'Quantité (en pièces : œufs, bouteilles…)', genre: 'nombre', valeur: perte.quantite, aide: 'Le stock du lot et le coût sont corrigés.' },
                        { nom: 'raison', label: 'Raison', genre: 'choix', valeur: perte.raison, options: RAISONS.map((r) => ({ valeur: r.id, label: r.label })) },
                        { nom: 'note', label: 'Note', genre: 'texte', valeur: perte.note },
                      ]} />{' '}
                      <BoutonSupprimer type="perte" id={perte.id} libelle={`cette perte (${perte.quantite} × ${p.nom})`} apres={charger} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
