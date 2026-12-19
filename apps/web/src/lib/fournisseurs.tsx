import { dateFr } from './compte';
import { fcfa } from './format';

export type Situation = {
  livreFcfa: number;
  venduFcfa: number;
  enStockFcfa: number;
  perduFcfa: number;
  payeFcfa: number;
  resteAPayerFcfa: number;
  lotsSansPrix: number;
};
export type Livraison = {
  id: number;
  code: string;
  date: string;
  produit: string;
  quantite: number;
  prixAchatFcfa: number | null;
  vendu: number;
  enStock: number;
  perdu: number;
};
export type DetailFournisseur = {
  fournisseur: { nom: string };
  situation: Situation;
  livraisons: Livraison[];
  paiements: { id: number; montantFcfa: number; mode: string; reference: string | null; payeLe: string; note?: string | null }[];
};

/** Tableau des livraisons d'un fournisseur (gestion et portail). */
export function TableLivraisons({ livraisons }: { livraisons: Livraison[] }) {
  if (livraisons.length === 0) return <p className="doux">Aucune livraison enregistrée.</p>;
  return (
    <table>
      <thead><tr><th>Date</th><th>Produit</th><th>Livré</th><th>Prix unité</th><th>Vendu</th><th>En stock</th><th>Perdu</th><th>Dû</th></tr></thead>
      <tbody>
        {livraisons.map((l) => (
          <tr key={l.id}>
            <td>{dateFr(l.date)}</td>
            <td>{l.produit}<br /><span className="doux">Lot {l.code}</span></td>
            <td>{l.quantite}</td>
            <td>{l.prixAchatFcfa != null ? fcfa(l.prixAchatFcfa) : '—'}</td>
            <td>{l.vendu}</td>
            <td>{l.enStock}</td>
            <td>{l.perdu || ''}</td>
            <td><strong>{l.prixAchatFcfa != null ? fcfa(l.vendu * l.prixAchatFcfa) : '—'}</strong></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
