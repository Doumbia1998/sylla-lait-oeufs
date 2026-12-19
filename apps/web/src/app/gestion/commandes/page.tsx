'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import { fcfa, telephone } from '@/lib/format';
import { PAIEMENTS } from '@/lib/types';
import { useCompteur, useMiseAJourAuto } from '../Cloche';
import { BoutonModifier, Champ } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';

type Statut = 'a_preparer' | 'en_route' | 'livree' | 'annulee';
type Commande = {
  id: number;
  statut: Statut;
  statutPaiement: 'en_attente' | 'paye';
  modePaiement: string;
  totalFcfa: number;
  adresse: string | null;
  note: string | null;
  creeLe: string;
  dateLivraison: string;
  modifieePar: string | null;
  modifieeLe: string | null;
  fraisLivraisonFcfa: number;
  zoneId: number | null;
  encaisseFcfa: number | null;
  livreurId: number | null;
  livreur: { id: number; nom: string; type: 'ferme' | 'externe' } | null;
  client: { nom: string; telephone: string; quartier: string | null };
  lignes: { id: number; nom: string; format: string; quantite: number; prixUnitaireFcfa: number }[];
};

const STATUTS: { id: Statut; label: string; classe: string }[] = [
  { id: 'a_preparer', label: 'À préparer', classe: '' },
  { id: 'en_route', label: 'En route', classe: '' },
  { id: 'livree', label: 'Livrée', classe: 'vert' },
  { id: 'annulee', label: 'Annulée', classe: 'rouge' },
];

const heure = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Bamako', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const whatsapp = (t: string) => `https://wa.me/223${t.replace(/^\+?223/, '')}`;

const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());

type Livreur = { id: number; nom: string; type: 'ferme' | 'externe'; actif: boolean };
type Zone = { id: number; nom: string; fraisFcfa: number };

/** Champs du bouton « Modifier » d'une commande. */
function champsCommande(c: Commande, zones: Zone[]): Champ[] {
  return [
    { nom: 'clientNom', label: 'Nom du client', genre: 'texte', valeur: c.client.nom, requis: true },
    { nom: 'clientQuartier', label: 'Quartier du client', genre: 'texte', valeur: c.client.quartier },
    {
      nom: 'lignes',
      label: 'Produits',
      genre: 'lignes',
      valeur: c.lignes.map((l) => ({ id: l.id, libelle: `${l.nom} ${l.format}`, quantite: l.quantite, prixUnitaireFcfa: l.prixUnitaireFcfa })),
      quantitesBloquees: c.statut === 'livree',
      aide: c.statut === 'livree' ? 'Commande livrée : seuls les prix peuvent changer.' : 'Mettez 0 pour retirer un produit.',
    },
    { nom: 'dateLivraison', label: 'Date de livraison', genre: 'date', valeur: c.dateLivraison },
    ...(c.modePaiement === 'credit'
      ? []
      : [{ nom: 'modePaiement', label: 'Paiement', genre: 'choix', valeur: c.modePaiement, options: PAIEMENTS.map((p) => ({ valeur: p.id, label: p.label })) } as Champ]),
    { nom: 'zoneId', label: 'Quartier de livraison', genre: 'choix', valeur: c.zoneId, options: [{ valeur: null, label: '—' }, ...zones.map((z) => ({ valeur: z.id, label: `${z.nom} (${fcfa(z.fraisFcfa)})` }))] },
    { nom: 'fraisLivraisonFcfa', label: 'Frais de livraison (FCFA)', genre: 'montant', valeur: c.fraisLivraisonFcfa, aide: 'Changer de quartier met ses frais.' },
    { nom: 'adresse', label: 'Adresse', genre: 'texte', valeur: c.adresse },
    { nom: 'note', label: 'Note', genre: 'long', valeur: c.note },
  ];
}

export default function Commandes() {
  const [livreurs, setLivreurs] = useState<Livreur[]>([]);
  useEffect(() => {
    apiGestion<Livreur[]>('/livreurs').then((l) => setLivreurs(l.filter((x) => x.actif))).catch(() => {});
  }, []);
  const [zones, setZones] = useState<Zone[]>([]);
  useEffect(() => {
    apiGestion<Zone[]>('/zones/toutes').then(setZones).catch(() => {});
  }, []);
  const [date, setDate] = useState(aujourdhui);
  const [liste, setListe] = useState<Commande[] | null>(null);
  const [aAttribuer, setAAttribuer] = useState<Commande[]>([]);
  const { rafraichir } = useCompteur();
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(() => {
    apiGestion<Commande[]>(`/commandes?date=${date}`).then(setListe).catch((e) => setErreur(e.message));
    apiGestion<Commande[]>('/commandes/a-attribuer').then(setAAttribuer).catch(() => {});
  }, [date]);
  useEffect(() => {
    charger();
    // Les nouvelles commandes apparaissent toutes seules (toutes les 30 secondes).
    const minuterie = setInterval(charger, 30_000);
    return () => clearInterval(minuterie);
  }, [charger]);
  useMiseAJourAuto(charger);

  async function maj(id: number, d: Partial<Pick<Commande, 'statut' | 'statutPaiement' | 'livreurId'>>) {
    if (d.statut === 'livree' && !confirm('Marquer comme livrée ? Le stock sera mis à jour.')) return;
    try {
      await apiGestion(`/commandes/${id}`, { method: 'PATCH', body: JSON.stringify(d) });
      charger();
      rafraichir();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  const ligne = (c: Commande, avecDate: boolean) => (
                <tr key={c.id} className={!c.livreurId && c.statut === 'a_preparer' ? 'ligne-nouvelle' : undefined}>
                  <td>
                    {c.id}
                    {avecDate && <><br /><span className="pastille rouge">Livraison {c.dateLivraison.split('-').reverse().slice(0, 2).join('/')}</span></>}
                  </td>
                  <td>
                    <strong>{c.client.nom}</strong><br />
                    <a href={`tel:${c.client.telephone}`}>{telephone(c.client.telephone)}</a>
                    {' · '}<a href={whatsapp(c.client.telephone)} target="_blank" rel="noreferrer">WhatsApp</a>
                    {c.client.quartier && <><br /><span className="doux">{c.client.quartier}</span></>}
                    {c.adresse && <><br /><span className="doux">{c.adresse}</span></>}
                    <br /><span className="doux">Commandée sur le site à {heure(c.creeLe)}</span>
                    {c.note && <><br /><em>« {c.note} »</em></>}
                  </td>
                  <td>{c.lignes.map((l, i) => <div key={i}>{l.quantite} × {l.nom} {l.format}</div>)}</td>
                  <td>{fcfa(c.totalFcfa)}{c.fraisLivraisonFcfa > 0 && <><br /><span className="doux">+ livraison {fcfa(c.fraisLivraisonFcfa)}</span></>}</td>
                  <td>
                    {c.modePaiement === 'credit' ? 'Grand client' : PAIEMENTS.find((p) => p.id === c.modePaiement)?.label}<br />
                    {c.modePaiement === 'credit' ? (
                      <span className="pastille">À crédit</span>
                    ) : c.statutPaiement === 'paye' ? (
                      <span className="pastille vert">Payé</span>
                    ) : (
                      <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32, marginTop: 4 }} onClick={() => maj(c.id, { statutPaiement: 'paye' })}>Marquer payé</button>
                    )}
                  </td>
                  <td>
                    <select className={!c.livreurId && c.statut === 'a_preparer' ? 'a-choisir' : undefined} value={c.livreurId ?? ''} aria-label={`Livreur de la commande ${c.id}`} disabled={c.statut === 'livree'}
                      onChange={(e) => maj(c.id, { livreurId: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">À attribuer</option>
                      {livreurs.map((l) => <option key={l.id} value={l.id}>{l.nom}{l.type === 'externe' ? ' (externe)' : ''}</option>)}
                    </select>
                    {c.encaisseFcfa != null && <div className="doux" style={{ fontSize: '0.85em', marginTop: 4 }}>Encaissé {fcfa(c.encaisseFcfa)}</div>}
                  </td>
                  <td>
                    <select value={c.statut} aria-label={`Statut de la commande ${c.id}`} onChange={(e) => maj(c.id, { statut: e.target.value as Statut })} disabled={c.statut === 'livree'}>
                      {STATUTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                    {c.modifieePar && c.modifieeLe && (
                      <div className="doux" style={{ fontSize: '0.85em', marginTop: 4 }}>
                        Par {c.modifieePar} à {heure(c.modifieeLe)}
                      </div>
                    )}
                    <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}><BoutonModifier type="commande" id={c.id} libelle={`la commande n° ${c.id}`} champs={champsCommande(c, zones)} apres={charger} /><BoutonSupprimer type="commande" id={c.id} libelle={`la commande n° ${c.id} de ${c.client.nom}`} apres={charger} /></div>
                  </td>
                </tr>
  );

  const total = (liste ?? []).filter((c) => c.statut !== 'annulee').reduce((s, c) => s + c.totalFcfa, 0);

  return (
    <>
      <h1>Commandes</h1>
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <div>
          <label htmlFor="date">Date de livraison</label>
          <input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <p><strong>{liste?.length ?? 0}</strong> commandes · <strong>{fcfa(total)}</strong></p>
      </div>
      {erreur && <p className="erreur">{erreur}</p>}
      {aAttribuer.length > 0 && (
        <section className="carte a-attribuer" style={{ marginTop: 16, overflowX: 'auto' }}>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 4px' }}>
            <span className="compte-rouge">{aAttribuer.length}</span> Nouvelles commandes à attribuer
          </h2>
          <p className="doux" style={{ margin: '0 0 8px' }}>Choisissez un livreur pour chaque commande. Le livreur est prévenu sur son téléphone.</p>
          <table>
            <thead><tr><th>N°</th><th>Client</th><th>Produits</th><th>Total</th><th>Paiement</th><th>Livreur</th><th>Statut</th></tr></thead>
            <tbody>{aAttribuer.map((c) => ligne(c, true))}</tbody>
          </table>
        </section>
      )}
      <h2 style={{ marginTop: 22 }}>Toutes les commandes du jour choisi</h2>
      <div className="carte" style={{ marginTop: 8, overflowX: 'auto' }}>
        {liste === null ? <p className="doux">Chargement…</p> : liste.length === 0 ? <p className="doux">Aucune commande pour cette date.</p> : (
          <table>
            <thead><tr><th>N°</th><th>Client</th><th>Produits</th><th>Total</th><th>Paiement</th><th>Livreur</th><th>Statut</th></tr></thead>
            <tbody>
              {liste.map((c) => ligne(c, false))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
