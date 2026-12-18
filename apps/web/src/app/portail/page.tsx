'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiPortail, jetonPortail, quitterPortail } from '@/lib/api-portail';
import { dateFr, ECHEANCES, Echeance, LigneReleve, Situation } from '@/lib/compte';
import { fcfa } from '@/lib/format';
import type { Produit } from '@/lib/types';
import { PastilleStock } from '@/components/BoutonAlerte';

type Compte = {
  client: { nom: string; echeance: Echeance | null; plafondFcfa: number | null };
  situation: Situation;
  lignes: LigneReleve[];
  livraison?: { quartier: string | null; fraisFcfa: number; gratuiteDes: number | null };
};
type Commande = {
  id: number;
  dateLivraison: string;
  statut: 'a_preparer' | 'en_route' | 'livree' | 'annulee';
  totalFcfa: number;
  fraisLivraisonFcfa?: number;
  lignes: { nom: string; format: string; quantite: number }[];
};

const STATUT: Record<Commande['statut'], { label: string; classe: string }> = {
  a_preparer: { label: 'En préparation', classe: '' },
  en_route: { label: 'En route', classe: '' },
  livree: { label: 'Livrée', classe: 'vert' },
  annulee: { label: 'Annulée', classe: 'rouge' },
};
const demain = () => {
  const d = new Date(Date.now() + 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(d);
};

/** Portail du grand client : son compte, ses commandes, une nouvelle commande à crédit. */
export default function Portail() {
  const router = useRouter();
  const [compte, setCompte] = useState<Compte | null>(null);
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [produits, setProduits] = useState<Produit[]>([]);
  const [qte, setQte] = useState<Record<number, string>>({});
  const [date, setDate] = useState(demain);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [factures, setFactures] = useState<{ id: number; numero: string; du: string; au: string; totalFcfa: number; resteFcfa: number }[]>([]);

  const charger = useCallback(() => {
    apiPortail<Compte>('/compte').then(setCompte).catch((e) => setErreur(e.message));
    apiPortail<Commande[]>('/commandes').then(setCommandes).catch(() => {});
    apiPortail<typeof factures>('/factures').then(setFactures).catch(() => {});
  }, []);

  async function telechargerFacture(f: { id: number; numero: string }) {
    const r = await fetch(`/api/portail/factures/${f.id}/pdf`, { headers: { authorization: `Bearer ${jetonPortail() ?? ''}` } });
    if (!r.ok) return setErreur('La facture n’a pas pu être téléchargée.');
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `facture_${f.numero}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  useEffect(() => {
    if (!jetonPortail()) {
      router.replace('/portail/connexion');
      return;
    }
    charger();
    fetch('/api/produits').then((r) => r.json()).then((l: Produit[]) => setProduits(l.filter((p) => p.prixFcfa != null)));
  }, [charger, router]);

  const total = useMemo(() => produits.reduce((s, p) => s + (p.prixFcfa ?? 0) * Number(qte[p.id] || 0), 0), [produits, qte]);

  const unites = useMemo(() => Object.values(qte).reduce((n, v) => n + Number(v || 0), 0), [qte]);
  const liv = compte?.livraison;
  const frais = liv && !(liv.gratuiteDes != null && unites >= liv.gratuiteDes) ? liv.fraisFcfa : 0;

  async function commander(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setMessage(null);
    const lignes = Object.entries(qte).filter(([, n]) => Number(n) > 0).map(([id, n]) => ({ produitId: Number(id), quantite: Number(n) }));
    if (lignes.length === 0) return setErreur('Indiquez au moins une quantité.');
    setEnvoi(true);
    try {
      const r = await apiPortail<{ id: number; totalFcfa: number; fraisLivraisonFcfa: number; dateLivraison: string }>('/commandes', {
        method: 'POST',
        body: JSON.stringify({ lignes, dateLivraison: date, note: note || undefined }),
      });
      setMessage(`Commande n° ${r.id} envoyée : ${fcfa(r.totalFcfa)}, livraison le ${dateFr(r.dateLivraison)}. Elle est ajoutée à votre compte.${r.fraisLivraisonFcfa ? ` Frais de livraison à payer au livreur : ${fcfa(r.fraisLivraisonFcfa)}.` : ''}`);
      setQte({});
      setNote('');
      charger();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  if (!compte) return <main className="conteneur" style={{ paddingTop: 40 }}>{erreur ? <p className="erreur">{erreur}</p> : <p className="doux">Chargement…</p>}</main>;
  const s = compte.situation;

  return (
    <main className="conteneur" style={{ paddingTop: 20, paddingBottom: 40, maxWidth: 900 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icones/marque.svg" alt="" width={40} height={40} style={{ borderRadius: 10 }} />
          <div><strong>Sylla Ferme</strong><br /><span className="doux">Espace grand client · {compte.client.nom}</span></div>
        </div>
        <button className="bouton clair" onClick={quitterPortail}>Se déconnecter</button>
      </header>

      <section className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', margin: '16px 0' }}>
        <div className="carte">
          <div className="doux">Vous devez</div>
          <div style={{ fontSize: '1.6em', fontWeight: 700 }}>{fcfa(Math.max(0, s.soldeFcfa))}</div>
          {s.soldeFcfa < 0 && <div className="doux">Avance : {fcfa(-s.soldeFcfa)}</div>}
        </div>
        <div className="carte">
          <div className="doux">À régler avant le</div>
          <div style={{ fontSize: '1.3em', fontWeight: 700 }}>
            {s.dateLimite ? <span className={s.enRetard ? 'erreur' : ''}>{dateFr(s.dateLimite)}</span> : 'Rien à régler'}
          </div>
          <div className="doux">{ECHEANCES.find((e) => e.id === compte.client.echeance)?.label ?? ''}{s.enRetard ? ' · en retard' : ''}</div>
        </div>
        {s.creditDisponibleFcfa != null && (
          <div className="carte">
            <div className="doux">Crédit encore disponible</div>
            <div style={{ fontSize: '1.3em', fontWeight: 700 }}>{fcfa(Math.max(0, s.creditDisponibleFcfa))}</div>
          </div>
        )}
      </section>

      {message && <p role="status" className="carte">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <form className="carte" onSubmit={commander} style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Nouvelle commande</h2>
        <table>
          <tbody>
            {produits.map((p) => (
              <tr key={p.id}>
                <td>{p.nom} · {p.format}<br /><span className="doux">{fcfa(p.prixFcfa)}</span>{p.disponible != null && <> <PastilleStock disponible={p.disponible} /></>}</td>
                <td style={{ width: 110 }}>
                  <input inputMode="numeric" aria-label={`Quantité ${p.nom} ${p.format}`} placeholder="0" value={qte[p.id] ?? ''}
                    onChange={(e) => setQte({ ...qte, [p.id]: e.target.value.replace(/\D/g, '') })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
          <label style={{ flex: '1 1 160px' }}>Livraison le
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label style={{ flex: '2 1 240px' }}>Remarque (facultatif)
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. livrer avant 7 h" />
          </label>
        </div>
        <p>Total : <strong>{fcfa(total)}</strong> · ajouté à votre compte</p>
        {liv && liv.fraisFcfa > 0 && (
          <p className="doux">
            {frais > 0
              ? `Livraison : ${fcfa(frais)}, à payer au livreur à la réception.`
              : 'Livraison offerte pour cette commande.'}
            {liv.gratuiteDes != null && frais > 0 && ` Offerte à partir de ${liv.gratuiteDes} unités (vous en avez ${unites}).`}
          </p>
        )}
        <button className="bouton" disabled={envoi}>{envoi ? 'Envoi…' : 'Envoyer la commande'}</button>
      </form>

      <section className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Mes commandes</h2>
        {commandes.length === 0 ? <p className="doux">Aucune commande pour l&apos;instant.</p> : (
          <table>
            <thead><tr><th>N°</th><th>Livraison</th><th>Produits</th><th>Total</th><th>Suivi</th></tr></thead>
            <tbody>
              {commandes.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>{dateFr(c.dateLivraison)}</td>
                  <td>{c.lignes.map((l, i) => <div key={i}>{l.quantite} × {l.nom} {l.format}</div>)}</td>
                  <td>{fcfa(c.totalFcfa)}{c.fraisLivraisonFcfa ? <><br /><span className="doux">+ livraison {fcfa(c.fraisLivraisonFcfa)}</span></> : null}</td>
                  <td><span className={`pastille ${STATUT[c.statut].classe}`}>{STATUT[c.statut].label}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {factures.length > 0 && (
        <section className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
          <h2 style={{ marginTop: 0 }}>Mes factures</h2>
          <table>
            <thead><tr><th>N°</th><th>Période</th><th>Montant</th><th>Reste</th><th></th></tr></thead>
            <tbody>
              {factures.map((f) => (
                <tr key={f.id}>
                  <td><strong>{f.numero}</strong></td>
                  <td>{f.du === f.au ? dateFr(f.du) : `${dateFr(f.du)} au ${dateFr(f.au)}`}</td>
                  <td>{fcfa(f.totalFcfa)}</td>
                  <td>{f.resteFcfa > 0 ? fcfa(f.resteFcfa) : <span className="pastille vert">Payée</span>}</td>
                  <td><button type="button" className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => telechargerFacture(f)}>📄 PDF</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="carte" style={{ overflowX: 'auto' }}>
        <h2 style={{ marginTop: 0 }}>Mon relevé</h2>
        {compte.lignes.length === 0 ? <p className="doux">Aucune opération.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Opération</th><th>Commandé</th><th>Payé</th><th>Solde</th></tr></thead>
            <tbody>
              {compte.lignes.map((l, i) => (
                <tr key={i}>
                  <td>{dateFr(l.date)}</td>
                  <td>{l.libelle}</td>
                  <td>{l.debitFcfa ? fcfa(l.debitFcfa) : ''}</td>
                  <td>{l.creditFcfa ? fcfa(l.creditFcfa) : ''}</td>
                  <td><strong>{fcfa(l.soldeFcfa)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
