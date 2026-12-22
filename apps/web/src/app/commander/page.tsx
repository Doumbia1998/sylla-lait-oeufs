'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ENTREPRISE, lienWhatsapp } from '@/lib/entreprise';
import { fcfa } from '@/lib/format';
import { BoutonInstaller } from '@/components/BoutonInstaller';
import { BoutonAlerte, PastilleStock } from '@/components/BoutonAlerte';
import { PAIEMENTS, type ModePaiement, type Produit } from '@/lib/types';
import styles from './commander.module.css';

type Recu = { id: number; totalFcfa: number; fraisLivraisonFcfa: number; dateLivraison: string; modePaiement: ModePaiement };
type Zone = { id: number; nom: string; fraisFcfa: number };

export default function Commander() {
  const [produits, setProduits] = useState<Produit[]>([]);
  const [qte, setQte] = useState<Record<number, number>>({});
  const [paiement, setPaiement] = useState<ModePaiement>('orange_money');
  const [nom, setNom] = useState('');
  const [telephone, setTelephone] = useState('');
  const [quartier, setQuartier] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState<number | ''>('');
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
        if (ajout && liste.some((p) => p.id === ajout && p.prixFcfa != null && p.disponible !== 0)) setQte({ [ajout]: 1 });
      })
      .catch(() => setErreur(`Catalogue indisponible. Commandez sur WhatsApp au ${ENTREPRISE.whatsapp[0]}.`));
    fetch('/api/zones').then((r) => (r.ok ? r.json() : [])).then(setZones).catch(() => {});
    // Se souvenir du client sur ce téléphone
    const memo = localStorage.getItem('client');
    if (memo) {
      const c = JSON.parse(memo);
      setNom(c.nom ?? '');
      setTelephone(c.telephone ?? '');
      setQuartier(c.quartier ?? '');
      if (c.zoneId) setZoneId(c.zoneId);
    }
  }, []);

  const total = useMemo(
    () => produits.reduce((s, p) => s + (p.prixFcfa ?? 0) * (qte[p.id] ?? 0), 0),
    [produits, qte],
  );
  const frais = zones.find((z) => z.id === zoneId)?.fraisFcfa ?? 0;
  const changer = (id: number, d: number) => setQte((q) => ({ ...q, [id]: Math.max(0, (q[id] ?? 0) + d) }));

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    const lignes = Object.entries(qte)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ produitId: Number(id), quantite: n }));
    if (lignes.length === 0) return setErreur('Ajoutez au moins un produit.');
    if (zones.length > 0 && zoneId === '') return setErreur('Choisissez votre quartier.');
    setEnvoi(true);
    try {
      const zone = zones.find((z) => z.id === zoneId);
      const client = { nom, telephone, quartier: zone?.nom ?? (quartier || undefined) };
      const r = await fetch('/api/commandes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client, lignes, modePaiement: paiement, adresse: adresse || undefined, zoneId: zoneId || undefined }),
      });
      const corps = await r.json();
      if (!r.ok) {
        const detail = corps.erreurs?.map((x: { message: string }) => x.message).join(', ');
        throw new Error(detail || corps.message || 'Commande refusée');
      }
      localStorage.setItem('client', JSON.stringify({ ...client, zoneId: zoneId || undefined }));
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
            Commande n° {recu.id} · Total <strong>{fcfa(recu.totalFcfa + (recu.fraisLivraisonFcfa ?? 0))}</strong>
            {recu.fraisLivraisonFcfa > 0 && <> (dont livraison {fcfa(recu.fraisLivraisonFcfa)})</>} · {mode}.
          </p>
          <p>
            Livraison prévue le <strong>{new Date(`${recu.dateLivraison}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</strong> au matin.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="bouton" onClick={() => { setRecu(null); setQte({}); }}>Nouvelle commande</button>
            <BoutonInstaller />
          </div>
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
                <PastilleStock disponible={p.disponible} />
              </div>
              {p.prixFcfa == null ? (
                // Pas encore de prix : le client voit le stock et commande sur WhatsApp.
                <a className="bouton clair" href={lienWhatsapp(ENTREPRISE.whatsapp[0])}>WhatsApp</a>
              ) : p.disponible === 0 ? (
                <BoutonAlerte produitId={p.id} nom={`${p.nom} ${p.format}`} compact />
              ) : (
                <div className={styles.compteur}>
                  <button type="button" aria-label={`Retirer ${p.nom}`} onClick={() => changer(p.id, -1)}>−</button>
                  <span aria-live="polite">{qte[p.id] ?? 0}</span>
                  <button type="button" aria-label={`Ajouter ${p.nom}`} onClick={() => changer(p.id, 1)} disabled={p.disponible != null && (qte[p.id] ?? 0) >= p.disponible}>+</button>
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
        {zones.length > 0 ? (
          <select id="quartier" required value={zoneId} onChange={(e) => setZoneId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Choisissez votre quartier</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{z.nom} · livraison {z.fraisFcfa > 0 ? fcfa(z.fraisFcfa) : 'offerte'}</option>
            ))}
          </select>
        ) : (
          <input id="quartier" value={quartier} onChange={(e) => setQuartier(e.target.value)} />
        )}
        <label htmlFor="adresse">Repère pour le livreur (facultatif)</label>
        <input id="adresse" value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Près de la mosquée, portail bleu…" />

        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className={`bouton ${styles.valider}`} disabled={envoi}>
          {envoi ? 'Envoi…' : `Valider · ${fcfa(total + frais)}${frais > 0 ? ' (livraison comprise)' : ''}`}
        </button>
      </form>
    </main>
  );
}
