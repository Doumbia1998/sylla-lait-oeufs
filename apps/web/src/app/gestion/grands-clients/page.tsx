'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { dateFr, ECHEANCES, Echeance, LigneReleve, MODES_REGLEMENT, Situation } from '@/lib/compte';
import { fcfa, telephone } from '@/lib/format';

type GrandClient = {
  id: number;
  nom: string;
  telephone: string;
  quartier: string | null;
  identifiant: string | null;
  echeance: Echeance | null;
  plafondFcfa: number | null;
  portailActif: boolean;
  situation: Situation;
};

const entier = (v: string) => v.replace(/\D/g, '');

/** Grands clients : comptes du portail, créances, relevés et règlements. */
export default function GrandsClients() {
  const admin = utilisateurConnecte()?.role === 'admin';
  const [liste, setListe] = useState<GrandClient[] | null>(null);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [lignes, setLignes] = useState<LigneReleve[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nouveau, setNouveau] = useState({ nom: '', telephone: '', quartier: '', identifiant: '', motDePasse: '', echeance: 'semaine' as Echeance, plafond: '' });
  const [reglement, setReglement] = useState({ montant: '', mode: 'especes', reference: '', recuLe: '' });

  const charger = useCallback(() => {
    apiGestion<GrandClient[]>('/grands-clients').then(setListe).catch((e) => setErreur(e.message));
  }, []);
  useEffect(charger, [charger]);
  useEffect(() => {
    if (choisi == null) return;
    apiGestion<{ lignes: LigneReleve[] }>(`/grands-clients/${choisi}/releve`).then((r) => setLignes(r.lignes)).catch((e) => setErreur(e.message));
  }, [choisi, liste]);

  async function action(fn: () => Promise<unknown>, ok: string) {
    setErreur(null);
    setMessage(null);
    try {
      await fn();
      setMessage(ok);
      charger();
      return true;
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
      return false;
    }
  }

  async function creer(e: React.FormEvent) {
    e.preventDefault();
    const n = nouveau;
    const fait = await action(
      () =>
        apiGestion('/grands-clients', {
          method: 'POST',
          body: JSON.stringify({
            nom: n.nom,
            telephone: n.telephone,
            quartier: n.quartier || undefined,
            identifiant: n.identifiant,
            motDePasse: n.motDePasse,
            echeance: n.echeance,
            plafondFcfa: n.plafond ? Number(n.plafond) : null,
          }),
        }),
      `Compte créé. ${n.nom} se connecte sur syllaferme.com/portail avec l'identifiant « ${n.identifiant.trim().toLowerCase()} ».`,
    );
    if (fait) setNouveau({ nom: '', telephone: '', quartier: '', identifiant: '', motDePasse: '', echeance: 'semaine', plafond: '' });
  }

  async function regler(e: React.FormEvent, c: GrandClient) {
    e.preventDefault();
    const fait = await action(
      () =>
        apiGestion(`/grands-clients/${c.id}/reglements`, {
          method: 'POST',
          body: JSON.stringify({
            montantFcfa: Number(reglement.montant),
            mode: reglement.mode,
            reference: reglement.reference || undefined,
            recuLe: reglement.recuLe || undefined,
          }),
        }),
      `Règlement de ${fcfa(Number(reglement.montant))} enregistré pour ${c.nom}.`,
    );
    if (fait) setReglement({ montant: '', mode: 'especes', reference: '', recuLe: '' });
  }

  function modifier(c: GrandClient, champs: Record<string, unknown>, ok: string) {
    return action(() => apiGestion(`/grands-clients/${c.id}`, { method: 'PATCH', body: JSON.stringify(champs) }), ok);
  }

  const c = liste?.find((x) => x.id === choisi) ?? null;
  const totalDu = (liste ?? []).reduce((s, x) => s + Math.max(0, x.situation.soldeFcfa), 0);

  return (
    <>
      <h1>Grands clients</h1>
      <p className="doux">
        Les grands clients commandent sur leur portail (syllaferme.com/portail) et paient à crédit selon l&apos;accord :
        chaque jour, chaque semaine ou chaque mois. Enregistrez ici chaque règlement reçu.
      </p>
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <div className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <p style={{ marginTop: 0 }}>
          Total à recevoir : <strong>{fcfa(totalDu)}</strong>
        </p>
        {liste === null ? (
          <p className="doux">Chargement…</p>
        ) : liste.length === 0 ? (
          <p className="doux">Aucun grand client pour l&apos;instant.</p>
        ) : (
          <table>
            <thead><tr><th>Client</th><th>Doit</th><th>À régler avant le</th><th>Accord</th><th></th></tr></thead>
            <tbody>
              {liste.map((x) => (
                <tr key={x.id} style={{ opacity: x.portailActif ? 1 : 0.6 }}>
                  <td>
                    <strong>{x.nom}</strong><br />
                    <a href={`tel:${x.telephone}`}>{telephone(x.telephone)}</a>
                    {x.quartier && <><br /><span className="doux">{x.quartier}</span></>}
                  </td>
                  <td><strong>{fcfa(Math.max(0, x.situation.soldeFcfa))}</strong>{x.situation.soldeFcfa < 0 && <><br /><span className="doux">Avance {fcfa(-x.situation.soldeFcfa)}</span></>}</td>
                  <td>
                    {x.situation.dateLimite ? (
                      <span className={`pastille ${x.situation.enRetard ? 'rouge' : ''}`}>
                        {x.situation.enRetard ? 'En retard depuis le ' : ''}{dateFr(x.situation.dateLimite)}
                      </span>
                    ) : <span className="pastille vert">À jour</span>}
                  </td>
                  <td className="doux">
                    {ECHEANCES.find((e) => e.id === x.echeance)?.label ?? '—'}
                    <br />Plafond : {x.plafondFcfa ? fcfa(x.plafondFcfa) : 'aucun'}
                  </td>
                  <td>
                    <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => setChoisi(x.id === choisi ? null : x.id)}>
                      {x.id === choisi ? 'Fermer' : 'Compte'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {c && (
        <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: 16 }}>
          <form className="carte" onSubmit={(e) => regler(e, c)} style={{ display: 'grid', gap: 8 }}>
            <h2 style={{ margin: 0 }}>Règlement reçu de {c.nom}</h2>
            <label>Montant (FCFA)
              <input inputMode="numeric" required value={reglement.montant} onChange={(e) => setReglement({ ...reglement, montant: entier(e.target.value) })} />
            </label>
            <label>Mode
              <select value={reglement.mode} onChange={(e) => setReglement({ ...reglement, mode: e.target.value })}>
                {MODES_REGLEMENT.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label>N° de chèque ou référence (facultatif)
              <input value={reglement.reference} onChange={(e) => setReglement({ ...reglement, reference: e.target.value })} />
            </label>
            <label>Reçu le (vide = aujourd&apos;hui)
              <input type="date" value={reglement.recuLe} onChange={(e) => setReglement({ ...reglement, recuLe: e.target.value })} />
            </label>
            <div><button className="bouton">Enregistrer le règlement</button></div>
            {admin && (
              <div style={{ borderTop: '1px solid var(--bord)', paddingTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select aria-label="Échéance" value={c.echeance ?? 'semaine'} onChange={(e) => modifier(c, { echeance: e.target.value }, 'Échéance changée.')}>
                  {ECHEANCES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                </select>
                <button type="button" className="bouton clair" onClick={() => {
                  const v = window.prompt('Plafond de crédit en FCFA (vide = aucun plafond) :', c.plafondFcfa ? String(c.plafondFcfa) : '');
                  if (v !== null) modifier(c, { plafondFcfa: v.trim() ? Number(entier(v)) : null }, 'Plafond changé.');
                }}>Plafond</button>
                <button type="button" className="bouton clair" onClick={() => {
                  const v = window.prompt(`Nouveau mot de passe du portail pour ${c.nom} (8 caractères ou plus) :`);
                  if (v) modifier(c, { motDePasse: v }, 'Mot de passe changé.');
                }}>Mot de passe</button>
                <button type="button" className="bouton clair" onClick={() => modifier(c, { portailActif: !c.portailActif }, c.portailActif ? 'Portail fermé pour ce client.' : 'Portail ouvert.')}>
                  {c.portailActif ? 'Fermer le portail' : 'Ouvrir le portail'}
                </button>
              </div>
            )}
          </form>
          <section className="carte" style={{ overflowX: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Relevé de compte</h2>
            {lignes.length === 0 ? <p className="doux">Aucune commande à crédit pour l&apos;instant.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Opération</th><th>Doit</th><th>Payé</th><th>Solde</th></tr></thead>
                <tbody>
                  {lignes.map((l, i) => (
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
        </div>
      )}

      {admin && (
        <form className="carte" onSubmit={creer} style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0 }}>Nouveau grand client</h2>
          <p className="doux" style={{ margin: 0 }}>Si le client a déjà commandé sur le site avec ce téléphone, il garde son historique.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 200px' }}>Nom ou entreprise
              <input required minLength={2} value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} placeholder="ex. Boutique Kalaban" />
            </label>
            <label style={{ flex: '1 1 140px' }}>Téléphone
              <input required inputMode="tel" value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} placeholder="ex. 76 11 22 33" />
            </label>
            <label style={{ flex: '1 1 160px' }}>Quartier
              <input value={nouveau.quartier} onChange={(e) => setNouveau({ ...nouveau, quartier: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 160px' }}>Identifiant du portail
              <input required value={nouveau.identifiant} onChange={(e) => setNouveau({ ...nouveau, identifiant: e.target.value })} placeholder="ex. boutique.kalaban" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </label>
            <label style={{ flex: '1 1 160px' }}>Mot de passe
              <input required minLength={8} value={nouveau.motDePasse} onChange={(e) => setNouveau({ ...nouveau, motDePasse: e.target.value })} placeholder="8 caractères ou plus" autoComplete="new-password" />
            </label>
            <label style={{ flex: '1 1 150px' }}>Paiement
              <select value={nouveau.echeance} onChange={(e) => setNouveau({ ...nouveau, echeance: e.target.value as Echeance })}>
                {ECHEANCES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </label>
            <label style={{ flex: '1 1 150px' }}>Plafond de crédit (FCFA)
              <input inputMode="numeric" value={nouveau.plafond} onChange={(e) => setNouveau({ ...nouveau, plafond: entier(e.target.value) })} placeholder="vide = aucun" />
            </label>
          </div>
          <div><button className="bouton">Créer le grand client</button></div>
        </form>
      )}
    </>
  );
}
