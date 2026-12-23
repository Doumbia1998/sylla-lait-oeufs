'use client';

import { useEffect, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import { dateFr, LigneReleve, MODES_REGLEMENT, Situation as SituationClient } from '@/lib/compte';
import { fcfa, telephone } from '@/lib/format';
import { DetailFournisseur, Situation as SituationFournisseur } from '@/lib/fournisseurs';
import styles from './caisse.module.css';

export type Client = { id: number; nom: string; telephone: string; situation: SituationClient };
export type Fournisseur = { id: number; nom: string; telephone: string; actif: boolean; situation: SituationFournisseur };

/** Ce qui reste à payer (positif) pour un client ou un fournisseur. */
export const resteClient = (c: Client) => c.situation.soldeFcfa;
export const resteFournisseur = (f: Fournisseur) => f.situation.resteAPayerFcfa;

/** Ignore les accents et les majuscules : « konate » trouve « Konaté ». */
export const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type Ligne = { id: number; nom: string; telephone: string; paye: number; reste: number; retard?: boolean };

/** Liste de tous les comptes avec leur solde, et recherche par nom ou téléphone. */
export function ListeComptes({ type, lignes, onChoisir }: { type: 'client' | 'fournisseur'; lignes: Ligne[]; onChoisir: (id: number) => void }) {
  const [cherche, setCherche] = useState('');
  const resultats = trouves(lignes, cherche).sort((a, b) => b.reste - a.reste || a.nom.localeCompare(b.nom));
  const total = lignes.reduce((s, l) => s + Math.max(0, l.reste), 0);
  const client = type === 'client';

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className={styles.totalComptes}>
        <span>{client ? 'Total que les clients doivent' : 'Total à payer aux fournisseurs'}</span>
        <strong>{fcfa(total)}</strong>
      </div>
      <input
        type="search"
        value={cherche}
        onChange={(e) => setCherche(e.target.value)}
        placeholder={client ? '🔍 Chercher un client (nom ou téléphone)…' : '🔍 Chercher un fournisseur (nom ou téléphone)…'}
        aria-label="Chercher"
        autoComplete="off"
      />
      {lignes.length === 0 ? (
        <p className="doux" style={{ margin: 0 }}>{client ? 'Aucun grand client. Ajoutez-les dans « Grands clients ».' : 'Aucun fournisseur. Ajoutez-les dans « Fournisseurs ».'}</p>
      ) : resultats.length === 0 ? (
        <p className="doux" style={{ margin: 0 }}>Aucun nom ne correspond à « {cherche} ».</p>
      ) : (
        <ul className={styles.comptes}>
          {resultats.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => onChoisir(l.id)}>
                <span className={styles.nom}>
                  <strong>{l.nom}</strong>
                  <small>{telephone(l.telephone)} · déjà payé {fcfa(l.paye)}</small>
                </span>
                {l.reste > 0 ? (
                  <span className={`pastille ${l.retard ? 'rouge' : 'orange'}`}>{client ? 'doit' : 'à payer'} {fcfa(l.reste)}</span>
                ) : (
                  <span className="pastille vert">{l.reste < 0 ? `avance ${fcfa(-l.reste)}` : 'à jour'}</span>
                )}
                <span aria-hidden="true" className={styles.fleche}>›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Chiffres({ items }: { items: [string, number, string?][] }) {
  return (
    <div className={styles.chiffres}>
      {items.map(([l, v, c]) => (
        <div key={l} className={c ? styles[c] : ''}>
          <span>{l}</span>
          <strong>{fcfa(v)}</strong>
        </div>
      ))}
    </div>
  );
}

/** Fiche d'un grand client : commandé, payé, impayé et derniers mouvements. */
export function FicheClient({ client, version }: { client: Client; version: number }) {
  const [lignes, setLignes] = useState<LigneReleve[] | null>(null);
  useEffect(() => {
    apiGestion<{ lignes: LigneReleve[] }>(`/grands-clients/${client.id}/releve`).then((r) => setLignes(r.lignes)).catch(() => setLignes([]));
  }, [client.id, version]);
  const s = client.situation;
  return (
    <div className={styles.fiche}>
      <Chiffres
        items={[
          ['Total commandé', s.totalCommandesFcfa],
          ['Déjà payé', s.totalReglementsFcfa, 'vert'],
          [s.soldeFcfa < 0 ? 'Avance' : 'Impayé (reste à payer)', Math.abs(s.soldeFcfa), s.soldeFcfa > 0 ? 'rouge' : 'vert'],
        ]}
      />
      {s.dateLimite && s.soldeFcfa > 0 && (
        <p className={`pastille ${s.enRetard ? 'rouge' : ''}`} style={{ margin: 0, justifySelf: 'start' }}>
          {s.enRetard ? `En retard depuis le ${dateFr(s.dateLimite)}` : `À payer avant le ${dateFr(s.dateLimite)}`}
        </p>
      )}
      <details open>
        <summary>Commandes et paiements</summary>
        {lignes === null ? <p className="doux">Chargement…</p> : lignes.length === 0 ? <p className="doux">Aucune commande ni paiement.</p> : (
          <div className={styles.defile}>
            <table>
              <thead><tr><th>Date</th><th>Opération</th><th>Doit</th><th>Payé</th><th>Reste</th></tr></thead>
              <tbody>
                {lignes.slice(0, 30).map((l, i) => (
                  <tr key={i}>
                    <td>{dateFr(l.date)}</td>
                    <td>{l.libelle}</td>
                    <td>{l.debitFcfa ? fcfa(l.debitFcfa) : ''}</td>
                    <td style={{ color: 'var(--vert)' }}>{l.creditFcfa ? fcfa(l.creditFcfa) : ''}</td>
                    <td><strong>{fcfa(l.soldeFcfa)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  );
}

/** Fiche d'un fournisseur : dû (produits vendus), payé, reste, en stock et paiements. */
export function FicheFournisseur({ fournisseur, version }: { fournisseur: Fournisseur; version: number }) {
  const [detail, setDetail] = useState<DetailFournisseur | null>(null);
  useEffect(() => {
    apiGestion<DetailFournisseur>(`/fournisseurs/${fournisseur.id}`).then(setDetail).catch(() => {});
  }, [fournisseur.id, version]);
  const s = fournisseur.situation;
  return (
    <div className={styles.fiche}>
      <Chiffres
        items={[
          ['Dû (produits vendus)', s.venduFcfa],
          ['Déjà payé', s.payeFcfa, 'vert'],
          [s.resteAPayerFcfa < 0 ? 'Avance versée' : 'Impayé (reste à payer)', Math.abs(s.resteAPayerFcfa), s.resteAPayerFcfa > 0 ? 'rouge' : 'vert'],
          ['Encore en stock (pas encore dû)', s.enStockFcfa],
        ]}
      />
      <details open>
        <summary>Paiements déjà faits</summary>
        {detail === null ? <p className="doux">Chargement…</p> : detail.paiements.length === 0 ? <p className="doux">Aucun paiement pour l&apos;instant.</p> : (
          <div className={styles.defile}>
            <table>
              <thead><tr><th>Date</th><th>Mode</th><th>Montant</th></tr></thead>
              <tbody>
                {detail.paiements.slice(0, 30).map((p) => (
                  <tr key={p.id}>
                    <td>{dateFr(p.payeLe)}</td>
                    <td>{MODES_REGLEMENT.find((m) => m.id === p.mode)?.label ?? p.mode}{p.reference ? ` (${p.reference})` : ''}</td>
                    <td><strong>{fcfa(p.montantFcfa)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
      {detail && detail.livraisons.length > 0 && (
        <details>
          <summary>Livraisons ({detail.livraisons.length})</summary>
          <div className={styles.defile}>
            <table>
              <thead><tr><th>Date</th><th>Produit</th><th>Livré</th><th>Vendu</th><th>Dû</th></tr></thead>
              <tbody>
                {detail.livraisons.slice(0, 30).map((l) => (
                  <tr key={l.id}>
                    <td>{dateFr(l.date)}</td>
                    <td>{l.produit}</td>
                    <td>{l.quantite}</td>
                    <td>{l.vendu}</td>
                    <td>{l.prixAchatFcfa != null ? fcfa(l.vendu * l.prixAchatFcfa) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/** Filtre une liste par nom (sans accents) ou par téléphone. */
export function trouves<T extends { nom: string; telephone: string }>(liste: T[], cherche: string): T[] {
  const q = simple(cherche.trim());
  const chiffres = q.replace(/\D/g, '');
  return liste.filter((l) => !q || simple(l.nom).includes(q) || (chiffres.length >= 2 && l.telephone.includes(chiffres)));
}
