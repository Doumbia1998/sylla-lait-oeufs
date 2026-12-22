'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { fcfa } from '@/lib/format';
import { Article, champsArticle, NouvelArticle } from '../Articles';

type Produit = { id: number; nom: string; format: string; prixFcfa?: number | null };
type LigneLot = {
  lot: { id: number; code: string; quantiteInitiale: number; quantiteRestante: number; collecteLe: string; expireLe: string; fournisseur: string | null; fournisseurId: number | null; prixAchatFcfa: number | null };
  produit: Produit;
};
type Fournisseur = { id: number; nom: string; actif: boolean; derniersPrix: Record<string, number> };
type Produits = Article[];
type StockProduit = { produitId: number; nom: string; format: string; quantite: number; seuilAlerte: number };

function uniteDe(p?: Produit) {
  if (!p) return 'nombre';
  if (/plateau/i.test(p.format)) return 'nombre de plateaux';
  if (/bidon/i.test(p.format)) return 'nombre de bidons';
  if (/bouteille/i.test(p.format)) return 'nombre de bouteilles';
  return `nombre d'unités de ${p.format}`;
}

export default function Stock() {
  const [produits, setProduits] = useState<Produits>([]);
  const [admin, setAdmin] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [lots, setLots] = useState<LigneLot[]>([]);
  const [totaux, setTotaux] = useState<StockProduit[]>([]);
  const [produitId, setProduitId] = useState<number>(0);
  const [quantite, setQuantite] = useState('');
  const [fournisseur, setFournisseur] = useState('');
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [fournisseurId, setFournisseurId] = useState<number | ''>('');
  const [prixAchat, setPrixAchat] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(() => {
    apiGestion<LigneLot[]>('/stock/lots').then(setLots).catch((e) => setErreur(e.message));
    apiGestion<StockProduit[]>('/stock/produits').then(setTotaux).catch(() => {});
    apiGestion<Produits>('/produits/gestion').then((p) => {
      setProduits(p);
      setProduitId((id) => (p.some((x) => x.id === id) ? id : (p[0]?.id ?? 0)));
    }).catch((e) => setErreur(e.message));
  }, []);

  useEffect(() => {
    apiGestion<Fournisseur[]>('/fournisseurs').then((f) => setFournisseurs(f.filter((x) => x.actif))).catch(() => {});
    charger();
  }, [charger]);

  // Proposer le dernier prix d'achat de ce fournisseur pour ce produit.
  useEffect(() => {
    const f = fournisseurs.find((x) => x.id === fournisseurId);
    const dernier = f?.derniersPrix[String(produitId)];
    setPrixAchat(dernier != null ? String(dernier) : '');
  }, [fournisseurId, produitId, fournisseurs]);

  async function saisir(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setMessage(null);
    if (!produitId) {
      setErreur('Choisissez un produit.');
      return;
    }
    if (!Number.isInteger(Number(quantite)) || Number(quantite) < 1) {
      setErreur('Entrez un nombre entier : 1, 2, 3…');
      return;
    }
    try {
      const lot = await apiGestion<{ code: string }>('/stock/collectes', {
        method: 'POST',
        body: JSON.stringify({
          produitId,
          quantite: Number(quantite),
          fournisseurId: fournisseurId || undefined,
          fournisseur: fournisseurId ? undefined : fournisseur || undefined,
          prixAchatFcfa: prixAchat ? Number(prixAchat) : undefined,
        }),
      });
      const produit = produits.find((x) => x.id === produitId);
      setMessage(
        `Ajouté au stock : ${quantite} (lot ${lot.code}).` +
          (produit && produit.prixFcfa === null
            ? ` Attention : « ${produit.nom} » n'a pas de prix de vente. Les clients voient le stock mais ne peuvent pas le commander sur le site. Fixez le prix dans « Produits et prix ».`
            : ''),
      );
      setQuantite('');
      charger();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur');
    }
  }

  const maintenant = Date.now();
  const etat = (expire: string) => {
    const h = (new Date(expire).getTime() - maintenant) / 3600_000;
    if (h < 0) return <span className="pastille rouge">Expiré</span>;
    if (h < 12) return <span className="pastille rouge">Expire dans {Math.max(1, Math.round(h))} h</span>;
    return <span className="pastille">{new Date(expire).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>;
  };

  return (
    <>
      <h1>Stock et lots</h1>
      <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <form className="carte" onSubmit={saisir}>
          <h2>Entrée de stock</h2>
          <p className="doux" style={{ marginTop: 0 }}>Lait, fenê ou œufs reçus aujourd&apos;hui. La date d&apos;expiration est calculée toute seule.</p>
          <label htmlFor="produit">Produit</label>
          <select id="produit" value={produitId} onChange={(e) => setProduitId(Number(e.target.value))}>
            {produits.map((p) => <option key={p.id} value={p.id}>{p.nom} · {p.format}</option>)}
          </select>
          <label htmlFor="qte">Quantité reçue ({uniteDe(produits.find((p) => p.id === produitId))})</label>
          <input id="qte" type="number" inputMode="numeric" min={1} step={1} required value={quantite} onChange={(e) => setQuantite(e.target.value)} />
          <label htmlFor="fournisseurId">Fournisseur</label>
          <select id="fournisseurId" value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Aucun / autre</option>
            {fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
          </select>
          {fournisseurId === '' && (
            <>
              <label htmlFor="fournisseur">Nom de la ferme (facultatif)</label>
              <input id="fournisseur" value={fournisseur} onChange={(e) => setFournisseur(e.target.value)} />
            </>
          )}
          <label htmlFor="prixAchat">Prix d&apos;achat d&apos;une unité (FCFA{fournisseurId ? ', payé au fournisseur après la vente' : ', facultatif'})</label>
          <input id="prixAchat" inputMode="numeric" value={prixAchat} required={fournisseurId !== ''} onChange={(e) => setPrixAchat(e.target.value.replace(/\D/g, ''))} />
          {message && <p role="status">{message}</p>}
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <button className="bouton" style={{ marginTop: 16 }}>Ajouter au stock</button>
        </form>
        <section className="carte">
          <h2>Articles et stock</h2>
          <table>
            <thead><tr><th>Article</th><th>En stock</th><th>Prix de vente</th>{admin && <th></th>}</tr></thead>
            <tbody>
              {totaux.map((t) => {
                const p = produits.find((x) => x.id === t.produitId);
                return (
                <tr key={t.produitId}>
                  <td>{t.nom} · {t.format}</td>
                  <td>
                    <strong>{t.quantite}</strong>{' '}
                    {t.seuilAlerte > 0 && t.quantite < t.seuilAlerte && <span className="pastille rouge">sous le seuil de {t.seuilAlerte}</span>}
                  </td>
                  <td>{p?.prixFcfa ? fcfa(p.prixFcfa) : <span className="doux">pas encore fixé</span>}</td>
                  {admin && <td>{p && <BoutonModifier type="produit" id={p.id} libelle={`l'article ${p.nom} ${p.format}`} apres={charger} champs={champsArticle(p)} />}</td>}
                </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      <div style={{ marginTop: 16 }}><NouvelArticle apres={charger} /></div>

      <section className="carte" style={{ marginTop: 16, overflowX: 'auto' }}>
        <h2>Lots en stock</h2>
        {lots.length === 0 ? <p className="doux">Aucun lot en stock.</p> : (
          <table>
            <thead><tr><th>Lot</th><th>Produit</th><th>Reste</th><th>Collecté</th><th>Expiration</th><th></th></tr></thead>
            <tbody>
              {lots.map(({ lot, produit }) => (
                <tr key={lot.id}>
                  <td><strong>{lot.code}</strong>{lot.fournisseur && <><br /><span className="doux">{lot.fournisseur}</span></>}</td>
                  <td>{produit.nom} · {produit.format}</td>
                  <td>{lot.quantiteRestante} / {lot.quantiteInitiale}</td>
                  <td>{new Date(lot.collecteLe).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{etat(lot.expireLe)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <BoutonModifier type="lot" id={lot.id} libelle={`le lot ${lot.code}`} apres={charger} champs={[
                      { nom: 'quantiteInitiale', label: `Quantité collectée (${uniteDe(produit)})`, genre: 'nombre', valeur: lot.quantiteInitiale, aide: `Déjà sorti : ${lot.quantiteInitiale - lot.quantiteRestante}. Le reste est recalculé.` },
                      { nom: 'expireLe', label: 'Expiration', genre: 'dateheure', valeur: lot.expireLe },
                      { nom: 'fournisseurId', label: 'Fournisseur', genre: 'choix', valeur: lot.fournisseurId, options: [{ valeur: null, label: lot.fournisseur && !lot.fournisseurId ? lot.fournisseur : '—' }, ...fournisseurs.map((f) => ({ valeur: f.id, label: f.nom }))] },
                      { nom: 'prixAchatFcfa', label: "Prix d'achat d'une unité (FCFA)", genre: 'montant', valeur: lot.prixAchatFcfa, facultatif: true },
                    ]} />{' '}
                    <BoutonSupprimer type="lot" id={lot.id} libelle={`le lot ${lot.code} (${produit.nom} ${produit.format})`} apres={charger} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
