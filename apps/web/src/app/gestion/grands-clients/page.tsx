'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { champMode } from '../champsModifier';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion, jeton, utilisateurConnecte } from '@/lib/api-gestion';
import { ApercuPdf } from '@/components/ApercuPdf';
import { dateFr, ECHEANCES, Echeance, LigneReleve, MODES_REGLEMENT, Situation } from '@/lib/compte';
import { trouves } from '../caisse/Comptes';
import { fcfa, telephone } from '@/lib/format';

type GrandClient = {
  id: number;
  nom: string;
  telephone: string;
  quartier: string | null;
  identifiant: string | null;
  echeance: Echeance | null;
  plafondFcfa: number | null;
  zoneId: number | null;
  livraisonGratuiteDes: number | null;
  portailActif: boolean;
  situation: Situation;
};

type Zone = { id: number; nom: string; fraisFcfa: number; actif: boolean };

const entier = (v: string) => v.replace(/\D/g, '');
type Facture = { id: number; numero: string; du: string; au: string; totalFcfa: number; resteFcfa: number; creeLe: string };
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());

/** Grands clients : comptes du portail, créances, relevés et règlements. */
export default function GrandsClients() {
  const admin = utilisateurConnecte()?.role === 'admin';
  const [liste, setListe] = useState<GrandClient[] | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [lignes, setLignes] = useState<LigneReleve[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [cherche, setCherche] = useState('');
  const [nouveau, setNouveau] = useState({ nom: '', telephone: '', quartier: '', identifiant: '', motDePasse: '', echeance: 'semaine' as Echeance, plafond: '', zoneId: '', gratuiteDes: '' });
  const [reglement, setReglement] = useState({ montant: '', mode: 'especes', reference: '', recuLe: '' });
  const [factures, setFactures] = useState<Facture[]>([]);
  const [periodeFacture, setPeriodeFacture] = useState(() => ({ du: `${aujourdhui().slice(0, 7)}-01`, au: aujourdhui() }));
  const [enCours, setEnCours] = useState<string | null>(null);
  const [apercu, setApercu] = useState<{ blob: Blob; numero: string } | null>(null);

  const charger = useCallback(() => {
    apiGestion<GrandClient[]>('/grands-clients').then(setListe).catch((e) => setErreur(e.message));
  }, []);
  useEffect(charger, [charger]);
  useEffect(() => {
    apiGestion<Zone[]>('/zones/toutes').then(setZones).catch(() => {});
  }, []);
  const zoneDe = (id: number | null) => zones.find((z) => z.id === id);
  function livraisonTexte(x: GrandClient) {
    const z = zoneDe(x.zoneId);
    if (!z) return 'Livraison : quartier non choisi (gratuite)';
    const base = `Livraison ${z.nom} : ${fcfa(z.fraisFcfa)}`;
    return x.livraisonGratuiteDes ? `${base}, offerte dès ${x.livraisonGratuiteDes} unités` : base;
  }
  useEffect(() => {
    if (choisi == null) return;
    apiGestion<{ lignes: LigneReleve[] }>(`/grands-clients/${choisi}/releve`).then((r) => setLignes(r.lignes)).catch((e) => setErreur(e.message));
  }, [choisi, liste]);

  const chargerFactures = useCallback(() => {
    if (choisi == null) return setFactures([]);
    apiGestion<Facture[]>(`/grands-clients/${choisi}/factures`).then(setFactures).catch(() => {});
  }, [choisi]);
  useEffect(chargerFactures, [chargerFactures]);

  async function ouvrirFacture(f: { id: number; numero: string }) {
    setEnCours(f.numero);
    setErreur(null);
    try {
      const r = await fetch(`/api/factures/${f.id}/pdf`, { headers: { authorization: `Bearer ${jeton() ?? ''}` } });
      if (!r.ok) throw new Error('La facture n’a pas pu être préparée. Réessayez.');
      setApercu({ blob: await r.blob(), numero: f.numero });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setEnCours(null);
    }
  }

  async function faireFacture(c: GrandClient) {
    setErreur(null);
    setMessage(null);
    setEnCours('nouvelle');
    try {
      const f = await apiGestion<{ id: number; numero: string; totalFcfa: number }>(`/grands-clients/${c.id}/factures`, {
        method: 'POST',
        body: JSON.stringify(periodeFacture),
      });
      setMessage(`Facture ${f.numero} faite pour ${c.nom} : ${fcfa(f.totalFcfa)}.`);
      chargerFactures();
      await ouvrirFacture(f);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setEnCours(null);
    }
  }

  function enregistrerPdf(blob: Blob, nom: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function partagerPdf(blob: Blob, nom: string) {
    const fichier = new File([blob], nom, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [fichier] })) await navigator.share({ files: [fichier], title: 'Facture Sylla Ferme' });
    else enregistrerPdf(blob, nom);
  }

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
            quartier: n.quartier || zoneDe(n.zoneId ? Number(n.zoneId) : null)?.nom || undefined,
            zoneId: n.zoneId ? Number(n.zoneId) : null,
            livraisonGratuiteDes: n.gratuiteDes ? Number(n.gratuiteDes) : null,
            identifiant: n.identifiant.trim() || undefined,
            motDePasse: n.motDePasse || undefined,
            echeance: n.echeance,
            plafondFcfa: n.plafond ? Number(n.plafond) : null,
          }),
        }),
      n.identifiant.trim()
        ? `Compte créé. ${n.nom} se connecte sur syllaferme.com/portail avec l'identifiant « ${n.identifiant.trim().toLowerCase()} ».`
        : `${n.nom} est créé. Vous pouvez déjà lui vendre dans « Vente ».`,
    );
    if (fait) setNouveau({ nom: '', telephone: '', quartier: '', identifiant: '', motDePasse: '', echeance: 'semaine', plafond: '', zoneId: '', gratuiteDes: '' });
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
        Les grands clients achètent sur place (menu « Vente ») ou commandent sur leur portail (syllaferme.com/portail), et paient à crédit selon l&apos;accord :
        chaque jour, chaque semaine ou chaque mois. Enregistrez ici chaque règlement reçu.
      </p>
      {message && <p role="status">{message}</p>}
      {apercu && (
        <ApercuPdf
          pdf={apercu.blob}
          titre={`Facture ${apercu.numero}`}
          onFermer={() => setApercu(null)}
          onTelecharger={() => enregistrerPdf(apercu.blob, `facture_${apercu.numero}.pdf`)}
          onPartager={typeof navigator !== 'undefined' && 'share' in navigator ? () => partagerPdf(apercu.blob, `facture_${apercu.numero}.pdf`) : undefined}
        />
      )}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <div className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <p style={{ marginTop: 0 }}>
          Total à recevoir : <strong>{fcfa(totalDu)}</strong>
        </p>
        <input type="search" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="🔍 Chercher un nom ou un téléphone…" aria-label="Chercher" autoComplete="off" style={{ marginBottom: 10 }} />
        {liste === null ? (
          <p className="doux">Chargement…</p>
        ) : liste.length === 0 ? (
          <p className="doux">Aucun grand client pour l&apos;instant.</p>
        ) : (
          <table>
            <thead><tr><th>Client</th><th>Doit</th><th>À régler avant le</th><th>Accord</th><th></th></tr></thead>
            <tbody>
              {trouves(liste, cherche).map((x) => (
                <tr key={x.id} style={{ opacity: x.portailActif || !x.identifiant ? 1 : 0.6 }}>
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
                    <br />{livraisonTexte(x)}
                  </td>
                  <td>
                    <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32, margin: '0 6px 6px 0' }} onClick={() => setChoisi(x.id === choisi ? null : x.id)}>
                      {x.id === choisi ? 'Fermer' : 'Compte'}
                    </button>
                    <BoutonModifier type="client" id={x.id} libelle={`le grand client ${x.nom}`} apres={charger} champs={[
                      { nom: 'nom', label: 'Nom', genre: 'texte', valeur: x.nom, requis: true },
                      { nom: 'telephone', label: 'Téléphone', genre: 'tel', valeur: x.telephone },
                      { nom: 'quartier', label: 'Quartier', genre: 'texte', valeur: x.quartier },
                    ]} />{' '}
                    <BoutonSupprimer type="client" id={x.id} libelle={`le grand client ${x.nom}`} apres={() => { if (choisi === x.id) setChoisi(null); charger(); }} />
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
                <select aria-label="Quartier de livraison" value={c.zoneId ?? ''} onChange={(e) => modifier(c, { zoneId: e.target.value ? Number(e.target.value) : null }, 'Quartier de livraison changé.')}>
                  <option value="">Quartier de livraison : aucun</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{z.nom} ({fcfa(z.fraisFcfa)})</option>)}
                </select>
                <button type="button" className="bouton clair" onClick={() => {
                  const v = window.prompt('Livraison offerte à partir de combien d\'unités commandées ? (vide = toujours payante)', c.livraisonGratuiteDes ? String(c.livraisonGratuiteDes) : '');
                  if (v !== null) modifier(c, { livraisonGratuiteDes: v.trim() ? Number(entier(v)) : null }, 'Livraison offerte changée.');
                }}>Livraison offerte</button>
                {!c.identifiant ? (
                  <button type="button" className="bouton clair" onClick={() => {
                    const identifiant = window.prompt(`Identifiant du portail pour ${c.nom} (ex. boutique.kalaban) :`)?.trim();
                    if (!identifiant) return;
                    const motDePasse = window.prompt('Mot de passe (8 caractères ou plus) :');
                    if (motDePasse) modifier(c, { identifiant, motDePasse, portailActif: true }, `Portail ouvert pour ${c.nom}, identifiant « ${identifiant.toLowerCase()} ».`);
                  }}>Donner l&apos;accès au portail</button>
                ) : (<>
                <button type="button" className="bouton clair" onClick={() => {
                  const v = window.prompt(`Nouveau mot de passe du portail pour ${c.nom} (8 caractères ou plus) :`);
                  if (v) modifier(c, { motDePasse: v }, 'Mot de passe changé.');
                }}>Mot de passe</button>
                <button type="button" className="bouton clair" onClick={() => modifier(c, { portailActif: !c.portailActif }, c.portailActif ? 'Portail fermé pour ce client.' : 'Portail ouvert.')}>
                  {c.portailActif ? 'Fermer le portail' : 'Ouvrir le portail'}
                </button>
                </>)}
              </div>
            )}
          </form>
          <section className="carte" style={{ overflowX: 'auto', display: 'grid', gap: 10, alignContent: 'start', gridColumn: '1 / -1' }}>
            <h2 style={{ margin: 0 }}>🧾 Factures de {c.nom}</h2>
            <p className="doux" style={{ margin: 0 }}>Choisissez la période : la facture reprend toutes les commandes de ces jours, avec ce qui est déjà payé et le reste à payer.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
              <label>Du
                <input type="date" value={periodeFacture.du} max={aujourdhui()} onChange={(e) => setPeriodeFacture({ ...periodeFacture, du: e.target.value })} />
              </label>
              <label>Au
                <input type="date" value={periodeFacture.au} max={aujourdhui()} onChange={(e) => setPeriodeFacture({ ...periodeFacture, au: e.target.value })} />
              </label>
              <button type="button" className="bouton" onClick={() => faireFacture(c)} disabled={enCours === 'nouvelle'}>
                {enCours === 'nouvelle' ? 'Préparation…' : 'Faire la facture'}
              </button>
            </div>
            {factures.length > 0 && (
              <table>
                <thead><tr><th>N°</th><th>Période</th><th>Montant</th><th>Reste</th><th></th></tr></thead>
                <tbody>
                  {factures.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.numero}</strong><br /><span className="doux">le {dateFr(f.creeLe.slice(0, 10))}</span></td>
                      <td>{f.du === f.au ? dateFr(f.du) : `${dateFr(f.du)} au ${dateFr(f.au)}`}</td>
                      <td>{fcfa(f.totalFcfa)}</td>
                      <td>{f.resteFcfa > 0 ? fcfa(f.resteFcfa) : <span className="pastille vert">Payée</span>}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="bouton clair" style={{ padding: '4px 10px', minHeight: 32, marginRight: 6 }} onClick={() => ouvrirFacture(f)} disabled={enCours === f.numero}>
                          {enCours === f.numero ? '…' : '📄 PDF'}
                        </button>
                        <BoutonSupprimer type="facture" id={f.id} libelle={`la facture ${f.numero}`} apres={chargerFactures} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="carte" style={{ overflowX: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Relevé de compte</h2>
            {lignes.length === 0 ? <p className="doux">Aucune commande à crédit pour l&apos;instant.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Opération</th><th>Doit</th><th>Payé</th><th>Solde</th>{admin && <th></th>}</tr></thead>
                <tbody>
                  {lignes.map((l, i) => (
                    <tr key={i}>
                      <td>{dateFr(l.date)}</td>
                      <td>{l.libelle}</td>
                      <td>{l.debitFcfa ? fcfa(l.debitFcfa) : ''}</td>
                      <td>{l.creditFcfa ? fcfa(l.creditFcfa) : ''}</td>
                      <td><strong>{fcfa(l.soldeFcfa)}</strong></td>
                      {admin && <td style={{ whiteSpace: 'nowrap' }}>{l.id && l.reglement && (
                        <><BoutonModifier type="reglement" id={l.id} libelle={`le règlement du ${dateFr(l.reglement.recuLe)}`} apres={charger} champs={[
                          { nom: 'montantFcfa', label: 'Montant (FCFA)', genre: 'montant', valeur: l.reglement.montantFcfa },
                          champMode(l.reglement.mode, 'Mode'),
                          { nom: 'reference', label: 'N° de chèque ou référence', genre: 'texte', valeur: l.reglement.reference },
                          { nom: 'recuLe', label: 'Reçu le', genre: 'date', valeur: l.reglement.recuLe },
                          { nom: 'note', label: 'Note', genre: 'texte', valeur: l.reglement.note },
                        ]} />{' '}</>
                      )}{l.id && l.type && <BoutonSupprimer type={l.type} id={l.id} libelle={l.type === 'commande' ? `la commande n° ${l.id}` : `ce règlement de ${fcfa(l.creditFcfa)}`} apres={charger} />}</td>}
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
              <input required inputMode="tel" value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} placeholder="Ex. 74 74 57 58" />
            </label>
            <label style={{ flex: '1 1 160px' }}>Quartier
              <input value={nouveau.quartier} onChange={(e) => setNouveau({ ...nouveau, quartier: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 150px' }}>Paiement
              <select value={nouveau.echeance} onChange={(e) => setNouveau({ ...nouveau, echeance: e.target.value as Echeance })}>
                {ECHEANCES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </label>
            <label style={{ flex: '1 1 150px' }}>Plafond de crédit (FCFA)
              <input inputMode="numeric" value={nouveau.plafond} onChange={(e) => setNouveau({ ...nouveau, plafond: entier(e.target.value) })} placeholder="vide = aucun" />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 200px' }}>Quartier de livraison (frais)
              <select value={nouveau.zoneId} onChange={(e) => setNouveau({ ...nouveau, zoneId: e.target.value })}>
                <option value="">Aucun (livraison gratuite)</option>
                {zones.filter((z) => z.actif).map((z) => <option key={z.id} value={z.id}>{z.nom} : {fcfa(z.fraisFcfa)}</option>)}
              </select>
            </label>
            <label style={{ flex: '1 1 200px' }}>Livraison offerte dès (unités)
              <input inputMode="numeric" value={nouveau.gratuiteDes} onChange={(e) => setNouveau({ ...nouveau, gratuiteDes: entier(e.target.value) })} placeholder="vide = toujours payante" />
            </label>
          </div>
          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Accès au portail (facultatif)</summary>
            <p className="doux" style={{ margin: '6px 0 0' }}>Seulement si le client veut commander lui-même sur syllaferme.com/portail. Vous pourrez aussi le faire plus tard.</p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ flex: '1 1 160px' }}>Identifiant du portail
                <input value={nouveau.identifiant} onChange={(e) => setNouveau({ ...nouveau, identifiant: e.target.value })} placeholder="ex. boutique.kalaban" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              </label>
              <label style={{ flex: '1 1 160px' }}>Mot de passe
                <input minLength={8} value={nouveau.motDePasse} onChange={(e) => setNouveau({ ...nouveau, motDePasse: e.target.value })} placeholder="8 caractères ou plus" autoComplete="new-password" />
              </label>
            </div>
          </details>
          <p className="doux" style={{ margin: 0 }}>Les frais de livraison sont payés au livreur à la réception. Ils ne s&apos;ajoutent pas au crédit du client.</p>
          <div><button className="bouton">Créer le grand client</button></div>
        </form>
      )}
    </>
  );
}
