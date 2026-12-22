'use client';

import { useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { CATEGORIES, Produit } from '@/lib/types';
import type { Champ } from './BoutonModifier';

/** Un article tel que la gestion le voit (avec le coût et les réglages de stock). */
export type Article = Produit & {
  coutFcfa: number;
  actif: boolean;
  conservationHeures: number;
  seuilAlerte: number;
  piecesParUnite: number;
  ordre: number;
};

const FAMILLES = (Object.entries(CATEGORIES) as [Produit['categorie'], string][]).map(([valeur, label]) => ({ valeur, label }));

/** Champs du bouton « Modifier » d'un article (menus « Stock et lots » et « Produits et prix »). */
export function champsArticle(p: Article): Champ[] {
  return [
    { nom: 'nom', label: 'Nom', genre: 'texte', valeur: p.nom, requis: true },
    { nom: 'format', label: 'Format (1 litre, plateau de 30…)', genre: 'texte', valeur: p.format, requis: true },
    { nom: 'categorie', label: 'Famille', genre: 'choix', valeur: p.categorie, options: FAMILLES },
    { nom: 'prixFcfa', label: 'Prix de vente (FCFA)', genre: 'montant', valeur: p.prixFcfa, facultatif: true, aide: 'Vide = « Prix sur demande »' },
    { nom: 'coutFcfa', label: "Coût d'achat (FCFA)", genre: 'montant', valeur: p.coutFcfa },
    { nom: 'conservationHeures', label: 'Conservation d’un lot (heures)', genre: 'nombre', valeur: p.conservationHeures },
    { nom: 'seuilAlerte', label: "Seuil d'alerte de stock", genre: 'nombre', valeur: p.seuilAlerte },
    { nom: 'piecesParUnite', label: 'Pièces par unité (30 pour un plateau d’œufs)', genre: 'nombre', valeur: p.piecesParUnite },
    { nom: 'ordre', label: 'Ordre d’affichage sur le site', genre: 'nombre', valeur: p.ordre },
    { nom: 'actif', label: 'En vente et visible sur le site', genre: 'case', valeur: p.actif },
  ];
}

const chiffres = (v: string) => v.replace(/\D/g, '');
const VIDE = { nom: '', format: '', categorie: 'lait' as Produit['categorie'], prix: '', cout: '', jours: '1', seuil: '', pieces: '30', visible: true };
/** Durée de conservation proposée pour chaque famille, en jours. */
const JOURS: Record<Produit['categorie'], string> = { lait: '1', fene: '3', oeufs: '21', autre: '7' };

/** Bouton « Nouvel article » et son formulaire, pour les administrateurs. */
export function NouvelArticle({ apres }: { apres: () => void }) {
  const [admin, setAdmin] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [ouvert, setOuvert] = useState(false);
  const [n, setN] = useState(VIDE);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  if (!admin) return null;

  async function creer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!Number(n.jours)) return setErreur('Mettez le nombre de jours de conservation.');
    setEnvoi(true);
    try {
      await apiGestion('/produits', {
        method: 'POST',
        body: JSON.stringify({
          nom: n.nom,
          format: n.format,
          categorie: n.categorie,
          prixFcfa: Number(n.prix) || null,
          coutFcfa: Number(n.cout || 0),
          conservationHeures: Number(n.jours) * 24,
          seuilAlerte: Number(n.seuil || 0),
          piecesParUnite: n.categorie === 'oeufs' ? Number(n.pieces) || 1 : 1,
          actif: n.visible,
        }),
      });
      setMessage(`✓ Article « ${n.nom} ${n.format} » créé.${n.visible ? '' : ' Il est caché pour le moment.'}`);
      setN(VIDE);
      setOuvert(false);
      apres();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div style={{ marginBottom: 14 }}>
      {message && <p role="status">{message}</p>}
      {!ouvert ? (
        <button type="button" className="bouton vert" onClick={() => { setOuvert(true); setMessage(null); }}>+ Nouvel article</button>
      ) : (
        <form className="carte" onSubmit={creer} style={{ display: 'grid', gap: 6 }}>
          <h2 style={{ margin: 0 }}>Nouvel article</h2>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 180px' }}>Nom
              <input required value={n.nom} onChange={(e) => setN({ ...n, nom: e.target.value })} placeholder="ex. Lait frais" />
            </label>
            <label style={{ flex: '1 1 160px' }}>Format
              <input required value={n.format} onChange={(e) => setN({ ...n, format: e.target.value })} placeholder="ex. Bidon 5 L" />
            </label>
            <label style={{ flex: '1 1 140px' }}>Famille
              <select value={n.categorie} onChange={(e) => { const c = e.target.value as Produit['categorie']; setN({ ...n, categorie: c, jours: JOURS[c] }); }}>
                {FAMILLES.map((f) => <option key={f.valeur} value={f.valeur}>{f.label}</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 130px' }}>Prix de vente (FCFA)
              <input inputMode="numeric" value={n.prix} onChange={(e) => setN({ ...n, prix: chiffres(e.target.value) })} placeholder="vide = pas fixé" />
            </label>
            <label style={{ flex: '1 1 130px' }}>Coût d&apos;achat (FCFA)
              <input inputMode="numeric" value={n.cout} onChange={(e) => setN({ ...n, cout: chiffres(e.target.value) })} placeholder="facultatif" />
            </label>
            <label style={{ flex: '1 1 130px' }}>Se garde (jours)
              <input inputMode="numeric" required value={n.jours} onChange={(e) => setN({ ...n, jours: chiffres(e.target.value) })} />
            </label>
            <label style={{ flex: '1 1 130px' }}>Alerte si moins de
              <input inputMode="numeric" value={n.seuil} onChange={(e) => setN({ ...n, seuil: chiffres(e.target.value) })} placeholder="facultatif" />
            </label>
            {n.categorie === 'oeufs' && (
              <label style={{ flex: '1 1 130px' }}>Œufs par plateau
                <input inputMode="numeric" required value={n.pieces} onChange={(e) => setN({ ...n, pieces: chiffres(e.target.value) })} />
              </label>
            )}
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" checked={n.visible} onChange={(e) => setN({ ...n, visible: e.target.checked })} style={{ width: 'auto', minHeight: 0 }} />
            En vente et visible sur le site tout de suite
          </label>
          {erreur && <p className="erreur" role="alert" style={{ margin: 0 }}>{erreur}</p>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="bouton vert" disabled={envoi}>{envoi ? 'Enregistrement…' : "Créer l'article"}</button>
            <button type="button" className="bouton clair" onClick={() => setOuvert(false)}>Annuler</button>
          </div>
        </form>
      )}
    </div>
  );
}
