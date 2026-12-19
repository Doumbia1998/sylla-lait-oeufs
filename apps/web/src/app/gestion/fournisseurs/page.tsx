'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { champMode } from '../champsModifier';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { dateFr, MODES_REGLEMENT } from '@/lib/compte';
import { trouves } from '../caisse/Comptes';
import { fcfa, telephone } from '@/lib/format';
import { DetailFournisseur, Situation, TableLivraisons } from '@/lib/fournisseurs';

type Fournisseur = {
  id: number;
  nom: string;
  telephone: string;
  localite: string | null;
  actif: boolean;
  identifiant: string | null;
  portailActif: boolean;
  situation: Situation;
};

const entier = (v: string) => v.replace(/\D/g, '');

/** Fournisseurs : livraisons, ce que la ferme doit (après la vente), paiements, portail. */
export default function Fournisseurs() {
  const admin = utilisateurConnecte()?.role === 'admin';
  const [liste, setListe] = useState<Fournisseur[] | null>(null);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [detail, setDetail] = useState<DetailFournisseur | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [cherche, setCherche] = useState('');
  const [nouveau, setNouveau] = useState({ nom: '', telephone: '', localite: '', identifiant: '', motDePasse: '' });
  const [paiement, setPaiement] = useState({ montant: '', mode: 'especes', reference: '', payeLe: '' });

  const charger = useCallback(() => {
    apiGestion<Fournisseur[]>('/fournisseurs').then(setListe).catch((e) => setErreur(e.message));
  }, []);
  useEffect(charger, [charger]);
  useEffect(() => {
    if (choisi == null) return setDetail(null);
    apiGestion<DetailFournisseur>(`/fournisseurs/${choisi}`).then(setDetail).catch((e) => setErreur(e.message));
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
        apiGestion('/fournisseurs', {
          method: 'POST',
          body: JSON.stringify({
            nom: n.nom,
            telephone: n.telephone,
            localite: n.localite || undefined,
            identifiant: n.identifiant || undefined,
            motDePasse: n.motDePasse || undefined,
          }),
        }),
      n.identifiant
        ? `Fournisseur ajouté. Il se connecte sur syllaferme.com/fournisseur avec l'identifiant « ${n.identifiant.trim().toLowerCase()} ».`
        : 'Fournisseur ajouté.',
    );
    if (fait) setNouveau({ nom: '', telephone: '', localite: '', identifiant: '', motDePasse: '' });
  }

  async function payer(e: React.FormEvent, f: Fournisseur) {
    e.preventDefault();
    const fait = await action(
      () =>
        apiGestion(`/fournisseurs/${f.id}/paiements`, {
          method: 'POST',
          body: JSON.stringify({ montantFcfa: Number(paiement.montant), mode: paiement.mode, reference: paiement.reference || undefined, payeLe: paiement.payeLe || undefined }),
        }),
      `Paiement de ${fcfa(Number(paiement.montant))} à ${f.nom} enregistré.`,
    );
    if (fait) setPaiement({ montant: '', mode: 'especes', reference: '', payeLe: '' });
  }

  function modifier(f: Fournisseur, champs: Record<string, unknown>, ok: string) {
    return action(() => apiGestion(`/fournisseurs/${f.id}`, { method: 'PATCH', body: JSON.stringify(champs) }), ok);
  }

  const f = liste?.find((x) => x.id === choisi) ?? null;
  const totalDu = (liste ?? []).reduce((s, x) => s + Math.max(0, x.situation.resteAPayerFcfa), 0);

  return (
    <>
      <h1>Fournisseurs</h1>
      <p className="doux">
        À chaque entrée de stock, choisissez le fournisseur et le prix d&apos;achat. La ferme lui doit les produits
        une fois vendus. Ce qui est encore en stock n&apos;est pas encore dû.
      </p>
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <div className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <p style={{ marginTop: 0 }}>Total à payer aux fournisseurs : <strong>{fcfa(totalDu)}</strong></p>
        <input type="search" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="🔍 Chercher un nom ou un téléphone…" aria-label="Chercher" autoComplete="off" style={{ marginBottom: 10 }} />
        {liste === null ? <p className="doux">Chargement…</p> : liste.length === 0 ? <p className="doux">Aucun fournisseur pour l&apos;instant.</p> : (
          <table>
            <thead><tr><th>Fournisseur</th><th>À payer (vendu)</th><th>En stock</th><th>Déjà payé</th><th></th></tr></thead>
            <tbody>
              {trouves(liste, cherche).map((x) => (
                <tr key={x.id} style={{ opacity: x.actif ? 1 : 0.6 }}>
                  <td><strong>{x.nom}</strong><br /><a href={`tel:${x.telephone}`}>{telephone(x.telephone)}</a>{x.localite && <><br /><span className="doux">{x.localite}</span></>}</td>
                  <td><strong>{fcfa(Math.max(0, x.situation.resteAPayerFcfa))}</strong>{x.situation.resteAPayerFcfa < 0 && <><br /><span className="doux">Avance {fcfa(-x.situation.resteAPayerFcfa)}</span></>}</td>
                  <td>{fcfa(x.situation.enStockFcfa)}</td>
                  <td>{fcfa(x.situation.payeFcfa)}</td>
                  <td><button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => setChoisi(x.id === choisi ? null : x.id)}>{x.id === choisi ? 'Fermer' : 'Détail'}</button>{' '}<BoutonModifier type="fournisseur" id={x.id} libelle={`le fournisseur ${x.nom}`} apres={charger} champs={[
                    { nom: 'nom', label: 'Nom', genre: 'texte', valeur: x.nom, requis: true },
                    { nom: 'telephone', label: 'Téléphone', genre: 'tel', valeur: x.telephone },
                    { nom: 'localite', label: 'Localité', genre: 'texte', valeur: x.localite },
                  ]} />{' '}<BoutonSupprimer type="fournisseur" id={x.id} libelle={`le fournisseur ${x.nom}`} apres={() => { if (choisi === x.id) setChoisi(null); charger(); }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {f && detail && (
        <div style={{ display: 'grid', gap: 16, marginBottom: 16 }}>
          <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            {admin && (
              <form className="carte" onSubmit={(e) => payer(e, f)} style={{ display: 'grid', gap: 8 }}>
                <h2 style={{ margin: 0 }}>Payer {f.nom}</h2>
                <p className="doux" style={{ margin: 0 }}>Reste à payer : <strong>{fcfa(Math.max(0, detail.situation.resteAPayerFcfa))}</strong></p>
                <label>Montant (FCFA)<input inputMode="numeric" required value={paiement.montant} onChange={(e) => setPaiement({ ...paiement, montant: entier(e.target.value) })} /></label>
                <label>Mode
                  <select value={paiement.mode} onChange={(e) => setPaiement({ ...paiement, mode: e.target.value })}>
                    {MODES_REGLEMENT.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </label>
                <label>N° de chèque ou référence (facultatif)<input value={paiement.reference} onChange={(e) => setPaiement({ ...paiement, reference: e.target.value })} /></label>
                <label>Payé le (vide = aujourd&apos;hui)<input type="date" value={paiement.payeLe} onChange={(e) => setPaiement({ ...paiement, payeLe: e.target.value })} /></label>
                <div><button className="bouton">Enregistrer le paiement</button></div>
                <div style={{ borderTop: '1px solid var(--bord)', paddingTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="bouton clair" onClick={() => {
                    const id = f.identifiant ?? window.prompt('Identifiant du portail (ex. ferme.siby) :');
                    if (!id) return;
                    const mdp = window.prompt(`Mot de passe du portail pour ${f.nom} (8 caractères ou plus) :`);
                    if (mdp) modifier(f, { identifiant: id, motDePasse: mdp }, `Portail ouvert : identifiant « ${id.trim().toLowerCase()} ».`);
                  }}>{f.identifiant ? 'Mot de passe du portail' : 'Ouvrir un portail'}</button>
                  {f.identifiant && (
                    <button type="button" className="bouton clair" onClick={() => modifier(f, { portailActif: !f.portailActif }, f.portailActif ? 'Portail fermé.' : 'Portail ouvert.')}>
                      {f.portailActif ? 'Fermer le portail' : 'Rouvrir le portail'}
                    </button>
                  )}
                  <button type="button" className="bouton clair" onClick={() => modifier(f, { actif: !f.actif }, f.actif ? 'Fournisseur désactivé.' : 'Fournisseur réactivé.')}>
                    {f.actif ? 'Désactiver' : 'Réactiver'}
                  </button>
                </div>
              </form>
            )}
            <section className="carte" style={{ overflowX: 'auto' }}>
              <h2 style={{ marginTop: 0 }}>Paiements à {f.nom}</h2>
              {detail.paiements.length === 0 ? <p className="doux">Aucun paiement.</p> : (
                <table>
                  <tbody>
                    {detail.paiements.map((p) => (
                      <tr key={p.id}><td>{dateFr(p.payeLe)}</td><td>{MODES_REGLEMENT.find((m) => m.id === p.mode)?.label}{p.reference ? ` (${p.reference})` : ''}</td><td><strong>{fcfa(p.montantFcfa)}</strong></td><td style={{ whiteSpace: 'nowrap' }}><BoutonModifier type="paiement-fournisseur" id={p.id} libelle={`le paiement du ${dateFr(p.payeLe)}`} apres={charger} champs={[
                        { nom: 'montantFcfa', label: 'Montant (FCFA)', genre: 'montant', valeur: p.montantFcfa },
                        champMode(p.mode, 'Mode'),
                        { nom: 'reference', label: 'Référence', genre: 'texte', valeur: p.reference },
                        { nom: 'payeLe', label: 'Payé le', genre: 'date', valeur: p.payeLe },
                        { nom: 'note', label: 'Note', genre: 'texte', valeur: p.note ?? null },
                      ]} />{' '}<BoutonSupprimer type="paiement-fournisseur" id={p.id} libelle={`le paiement de ${fcfa(p.montantFcfa)} à ${f.nom}`} apres={charger} /></td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
          <section className="carte" style={{ overflowX: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Livraisons de {f.nom}</h2>
            <TableLivraisons livraisons={detail.livraisons} />
          </section>
        </div>
      )}

      {admin && (
        <form className="carte" onSubmit={creer} style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0 }}>Nouveau fournisseur</h2>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 200px' }}>Nom<input required minLength={2} value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} placeholder="ex. Ferme de Siby" /></label>
            <label style={{ flex: '1 1 140px' }}>Téléphone<input required inputMode="tel" value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} placeholder="ex. 76 11 22 33" /></label>
            <label style={{ flex: '1 1 160px' }}>Localité<input value={nouveau.localite} onChange={(e) => setNouveau({ ...nouveau, localite: e.target.value })} /></label>
          </div>
          <p className="doux" style={{ margin: 0 }}>Portail (facultatif) : le fournisseur voit ses livraisons et ce que la ferme lui doit.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 160px' }}>Identifiant<input value={nouveau.identifiant} onChange={(e) => setNouveau({ ...nouveau, identifiant: e.target.value })} placeholder="ex. ferme.siby" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
            <label style={{ flex: '1 1 160px' }}>Mot de passe<input minLength={8} required={!!nouveau.identifiant} value={nouveau.motDePasse} onChange={(e) => setNouveau({ ...nouveau, motDePasse: e.target.value })} placeholder="8 caractères ou plus" autoComplete="new-password" /></label>
          </div>
          <div><button className="bouton">Ajouter le fournisseur</button></div>
        </form>
      )}
    </>
  );
}
