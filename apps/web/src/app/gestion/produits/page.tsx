'use client';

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
              </div>
            </form>
          );
        })}
      </div>
    </>
  );
}
