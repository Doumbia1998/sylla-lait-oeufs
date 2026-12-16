'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ENTREPRISE } from '@/lib/entreprise';
import { fcfa } from '@/lib/format';
import { PAIEMENTS, type ModePaiement, type Produit } from '@/lib/types';
import styles from './commander.module.css';

type Recu = { id: number; totalFcfa: number; dateLivraison: string; modePaiement: ModePaiement };

export default function Commander() {
  const [produits, setProduits] = useState<Produit[]>([]);
  const [qte, setQte] = useState<Record<number, number>>({});
  const [paiement, setPaiement] = useState<ModePaiement>('orange_money');
  const [nom, setNom] = useState('');
  const [telephone, setTelephone] = useState('');
  const [quartier, setQuartier] = useState('');
  const [adresse, setAdresse] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [recu, setRecu] = useState<Recu | null>(null);

  useEffect(() => {
    fetch('/api/produits')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((liste: Produit[]) => {
        setProduits(liste);
        const ajout = Number(new URLSearchParams(window.location.search).get('ajout'));
        if (ajout && liste.some((p) => p.id === ajout && p.prixFcfa != null)) setQte({ [ajout]: 1 });
      })
      .catch(() => setErreur(`Catalogue indisponible. Commandez sur WhatsApp au ${ENTREPRISE.whatsapp[0]}.`));
    // Se souvenir du client sur ce téléphone
    const memo = localStorage.getItem('client');
    if (memo) {
      const c = JSON.parse(memo);
      setNom(c.nom ?? '');
      setTelephone(c.telephone ?? '');
      setQuartier(c.quartier ?? '');
    }
  }, []);

  const total = useMemo(
    () => produits.reduce((s, p) => s + (p.prixFcfa ?? 0) * (qte[p.id] ?? 0), 0),
    [produits, qte],
  );
  const changer = (id: number, d: number) => setQte((q) => ({ ...q, [id]: Math.max(0, (q[id] ?? 0) + d) }));

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    const lignes = Object.entries(qte)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ produitId: Number(id), quantite: n }));
    if (lignes.length === 0) return setErreur('Ajoutez au moins un produit.');
    setEnvoi(true);
    try {
      const client = { nom, telephone, quartier: quartier || undefined };
      const r = await fetch('/api/commandes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client, lignes, modePaiement: paiement, adresse: adresse || undefined }),
      });
      const corps = await r.json();
      if (!r.ok) {
        const detail = corps.erreurs?.map((x: { message: string }) => x.message).join(', ');
        throw new Error(detail || corps.message || 'Commande refusée');
      }
      localStorage.setItem('client', JSON.stringify(client));
      setRecu(corps);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur, réessayez.');
    } finally {
      setEnvoi(false);
    }
  }

  if (recu) {
    const mode = PAIEMENTS.find((p) => p.id === recu.modePaiement)?.label;
    return (
      <main className={`conteneur ${styles.page}`}>
        <div className="carte">
          <h1>Commande reçue !</h1>
          <p>
            Commande n° {recu.id} · Total <strong>{fcfa(recu.totalFcfa)}</strong> · {mode}.
          </p>
          <p>
            Livraison prévue le <strong>{new Date(`${recu.dateLivraison}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</strong> au matin.
          </p>
          <button className="bouton" onClick={() => { setRecu(null); setQte({}); }}>Nouvelle commande</button>
        </div>
      </main>
    );
  }

  return (
    <main className={`conteneur ${styles.page}`}>
      <p><Link href="/">← {ENTREPRISE.nom}</Link></p>
      <h1>Commander</h1>
      <p className="doux">Livraison demain matin.</p>

      <form onSubmit={valider}>
        <div className={styles.liste}>
          {produits.map((p) => (
            <div key={p.id} className={`carte ${styles.ligne}`}>
              <div>
                <strong>{p.nom}</strong>
                <div className="doux">{p.format} · {fcfa(p.prixFcfa)}</div>
              </div>
              {p.prixFcfa == null ? (
                <span className="doux">Bientôt</span>
              ) : (
                <div className={styles.compteur}>
                  <button type="button" aria-label={`Retirer ${p.nom}`} onClick={() => changer(p.id, -1)}>−</button>
                  <span aria-live="polite">{qte[p.id] ?? 0}</span>
                  <button type="button" aria-label={`Ajouter ${p.nom}`} onClick={() => changer(p.id, 1)}>+</button>
                </div>
              )}
            </div>
          ))}
        </div>

        <h2>Paiement</h2>
        <div className="choix">
          {PAIEMENTS.map((p) => (
            <button type="button" key={p.id} aria-pressed={paiement === p.id} onClick={() => setPaiement(p.id)}>
              {p.label}
            </button>
          ))}
        </div>

        <h2>Vos coordonnées</h2>
        <label htmlFor="nom">Nom</label>
        <input id="nom" required minLength={2} value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="name" />
        <label htmlFor="tel">Téléphone</label>
        <input id="tel" required inputMode="tel" placeholder="77 00 00 00" value={telephone} onChange={(e) => setTelephone(e.target.value)} autoComplete="tel" />
        <label htmlFor="quartier">Quartier</label>
        <input id="quartier" value={quartier} onChange={(e) => setQuartier(e.target.value)} />
        <label htmlFor="adresse">Repère pour le livreur (facultatif)</label>
        <input id="adresse" value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Près de la mosquée, portail bleu…" />

        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className={`bouton ${styles.valider}`} disabled={envoi}>
          {envoi ? 'Envoi…' : `Valider · ${fcfa(total)}`}
        </button>
      </form>
    </main>
  );
}
