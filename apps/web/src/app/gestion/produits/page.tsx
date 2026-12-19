'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import { fcfa } from '@/lib/format';

type Produit = {
  id: number;
  nom: string;
  format: string;
  prixFcfa: number | null;
  coutFcfa: number;
  actif: boolean;
  conservationHeures: number;
  seuilAlerte: number;
  piecesParUnite: number;
  ordre: number;
};
type Brouillon = { prix: string; cout: string; actif: boolean };

const enBrouillon = (p: Produit): Brouillon => ({
  prix: p.prixFcfa == null ? '' : String(p.prixFcfa),
  cout: String(p.coutFcfa),
  actif: p.actif,
});

/** Prix de vente, coût d'achat et visibilité de chaque produit sur le site. */
export default function Produits() {
  const [liste, setListe] = useState<Produit[]>([]);
  const [brouillons, setBrouillons] = useState<Record<number, Brouillon>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [verifStock, setVerifStock] = useState<boolean | null>(null);
  useEffect(() => {
    apiGestion<{ actif: boolean }>('/stock/verification').then((r) => setVerifStock(r.actif)).catch(() => {});
  }, []);
  async function changerVerif(actif: boolean) {
    setErreur(null);
    try {
      await apiGestion('/stock/verification', { method: 'PUT', body: JSON.stringify({ actif }) });
      setVerifStock(actif);
      setMessage(actif ? 'Les commandes plus grandes que le stock sont refusées.' : 'Toutes les commandes sont acceptées, même sans stock.');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  const charger = useCallback(() => {
    apiGestion<Produit[]>('/produits/gestion?tous=1')
      .then((ps) => {
        setListe(ps);
        setBrouillons(Object.fromEntries(ps.map((p) => [p.id, enBrouillon(p)])));
      })
      .catch((e) => setErreur(e.message));
  }, []);

  useEffect(charger, [charger]);

  function changer(id: number, champ: Partial<Brouillon>) {
    setBrouillons((b) => ({ ...b, [id]: { ...b[id], ...champ } }));
  }

  async function enregistrer(p: Produit) {
    const b = brouillons[p.id];
    const prix = b.prix.trim() === '' ? null : Number(b.prix);
    const cout = Number(b.cout || 0);
    if ((prix != null && (!Number.isInteger(prix) || prix <= 0)) || !Number.isInteger(cout) || cout < 0) {
      setErreur('Les prix doivent être des nombres entiers en FCFA.');
      return;
    }
    setErreur(null);
    try {
      await apiGestion(`/produits/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ prixFcfa: prix, coutFcfa: cout, actif: b.actif }),
      });
      setMessage(`${p.nom} (${p.format}) : enregistré.`);
      charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  return (
    <>
      <h1>Produits et prix</h1>
      <p className="doux">
        Le prix de vente s&apos;affiche tout de suite sur le site. Laissez-le vide pour afficher « Prix sur demande ».
        Le coût d&apos;achat reste privé : il sert à calculer la marge et la valeur des pertes.
      </p>
      {verifStock !== null && (
        <label className="carte" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontWeight: 400, margin: '0 0 14px', cursor: 'pointer' }}>
          <input type="checkbox" checked={verifStock} onChange={(e) => changerVerif(e.target.checked)} style={{ width: 22, minHeight: 22, marginTop: 2, flex: 'none' }} />
          <span>
            <strong>Vérifier le stock avant d&apos;accepter une commande</strong>
            <br />
            <span className="doux">
              Le client voit « Disponible », « Plus que 5 » ou « Épuisé ». Si sa commande dépasse le stock, elle est refusée avec un message
              clair, et il peut demander à être prévenu quand le produit revient. Le stock compte les lots saisis dans « Stock et lots »,
              moins les commandes pas encore livrées.
            </span>
          </span>
        </label>
      )}
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <div style={{ display: 'grid', gap: 12 }}>
        {liste.map((p) => {
          const b = brouillons[p.id];
          if (!b) return null;
          const modifie =
            b.prix !== enBrouillon(p).prix || b.cout !== enBrouillon(p).cout || b.actif !== p.actif;
          return (
            <form
              key={p.id}
              className="carte"
              onSubmit={(e) => {
                e.preventDefault();
                enregistrer(p);
              }}
              style={{ display: 'grid', gap: 10, opacity: p.actif ? 1 : 0.7 }}
            >
              <div>
                <strong>{p.nom}</strong> <span className="doux">· {p.format}</span>
                <div className="doux">Sur le site : {p.actif ? fcfa(p.prixFcfa) : 'caché'}</div>
                {p.actif && p.prixFcfa == null && (
                  <div className="erreur">Sans prix de vente, ce produit ne peut pas être commandé sur le site (bouton WhatsApp à la place).</div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
                <label style={{ flex: '1 1 130px' }}>
                  Prix de vente (FCFA)
                  <input inputMode="numeric" value={b.prix} placeholder="Prix sur demande"
                    onChange={(e) => changer(p.id, { prix: e.target.value.replace(/\D/g, '') })} />
                </label>
                <label style={{ flex: '1 1 130px' }}>
                  Coût d&apos;achat (FCFA)
                  <input inputMode="numeric" value={b.cout}
                    onChange={(e) => changer(p.id, { cout: e.target.value.replace(/\D/g, '') })} />
                </label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', paddingBottom: 10 }}>
                  <input type="checkbox" checked={b.actif} style={{ width: 'auto' }}
                    onChange={(e) => changer(p.id, { actif: e.target.checked })} />
                  Visible sur le site
                </label>
                <button className="bouton" disabled={!modifie}>Enregistrer</button>
                <BoutonModifier type="produit" id={p.id} libelle={`le produit ${p.nom}`} apres={charger} petit={false} champs={[
                  { nom: 'nom', label: 'Nom', genre: 'texte', valeur: p.nom, requis: true },
                  { nom: 'format', label: 'Format (1 litre, plateau de 30…)', genre: 'texte', valeur: p.format, requis: true },
                  { nom: 'prixFcfa', label: 'Prix de vente (FCFA)', genre: 'montant', valeur: p.prixFcfa, facultatif: true, aide: 'Vide = « Prix sur demande »' },
                  { nom: 'coutFcfa', label: "Coût d'achat (FCFA)", genre: 'montant', valeur: p.coutFcfa },
                  { nom: 'conservationHeures', label: 'Conservation d’un lot (heures)', genre: 'nombre', valeur: p.conservationHeures },
                  { nom: 'seuilAlerte', label: "Seuil d'alerte de stock", genre: 'nombre', valeur: p.seuilAlerte },
                  { nom: 'piecesParUnite', label: 'Pièces par unité (30 pour un plateau d’œufs)', genre: 'nombre', valeur: p.piecesParUnite },
                  { nom: 'ordre', label: 'Ordre d’affichage sur le site', genre: 'nombre', valeur: p.ordre },
                ]} />
                <BoutonSupprimer type="produit" id={p.id} libelle={`le produit ${p.nom} ${p.format}`} apres={charger} petit={false} />
              </div>
            </form>
          );
        })}
      </div>
    </>
  );
}
