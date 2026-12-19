'use client';

import { useMiseAJourAuto } from '../Cloche';
import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { fcfa, telephone } from '@/lib/format';

type Zone = { id: number; nom: string; fraisFcfa: number; actif: boolean };
type Livreur = { id: number; nom: string; telephone: string; type: 'ferme' | 'externe'; actif: boolean; identifiant: string | null };
type Ligne = {
  id: number;
  nom: string;
  telephone: string;
  type: 'ferme' | 'externe';
  courses: number;
  livrees: number;
  aEncaisserFcfa: number;
  encaisseFcfa: number;
  fraisGardesFcfa: number;
  verseFcfa: number;
  resteAVerserFcfa: number;
  versements?: { id: number; montantFcfa: number; jour: string; recuPar: string | null }[];
};

const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const entier = (v: string) => v.replace(/\D/g, '');

/** Livreurs moto-taxi : situation de la journée, versements, livreurs et frais par quartier. */
export default function Livreurs() {
  const admin = utilisateurConnecte()?.role === 'admin';
  const [jour, setJour] = useState(aujourdhui);
  const [situation, setSituation] = useState<Ligne[] | null>(null);
  const [livreurs, setLivreurs] = useState<Livreur[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nouveau, setNouveau] = useState({ nom: '', telephone: '', type: 'ferme', identifiant: '', motDePasse: '' });
  const [zone, setZone] = useState({ nom: '', frais: '' });
  const [libres, setLibres] = useState<{ id: number; nom: string; identifiant: string }[]>([]);
  const [relier, setRelier] = useState<{ id: number; identifiant: string; motDePasse: string } | null>(null);

  const charger = useCallback(() => {
    apiGestion<{ livreurs: Ligne[] }>(`/livreurs/situation?jour=${jour}`).then((r) => setSituation(r.livreurs)).catch((e) => setErreur(e.message));
    apiGestion<Livreur[]>('/livreurs').then(setLivreurs).catch(() => {});
    apiGestion<Zone[]>('/zones/toutes').then(setZones).catch(() => {});
    if (utilisateurConnecte()?.role === 'admin') apiGestion<{ id: number; nom: string; identifiant: string }[]>('/livreurs/comptes-libres').then(setLibres).catch(() => {});
  }, [jour]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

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

  function versement(l: Ligne) {
    const v = window.prompt(`Montant remis par ${l.nom} (FCFA) :`, String(Math.max(0, l.resteAVerserFcfa)));
    if (v && Number(entier(v)) > 0) {
      action(() => apiGestion(`/livreurs/${l.id}/versements`, { method: 'POST', body: JSON.stringify({ montantFcfa: Number(entier(v)), jour }) }), `Versement de ${fcfa(Number(entier(v)))} enregistré pour ${l.nom}.`);
    }
  }

  const compteExistant = libres.find((c) => c.identifiant === nouveau.identifiant.trim().toLowerCase());

  async function relierCompte(e: React.FormEvent, l: Livreur) {
    e.preventDefault();
    if (!relier) return;
    const fait = await action(
      () => apiGestion(`/livreurs/${l.id}/compte`, { method: 'PUT', body: JSON.stringify({ identifiant: relier.identifiant, motDePasse: relier.motDePasse || undefined }) }),
      `${l.nom} est relié au compte « ${relier.identifiant.trim().toLowerCase()} ». Il se reconnecte et voit ses livraisons.`,
    );
    if (fait) setRelier(null);
  }

  async function creerLivreur(e: React.FormEvent) {
    e.preventDefault();
    const n = nouveau;
    const fait = await action(
      () => apiGestion('/livreurs', { method: 'POST', body: JSON.stringify({ nom: n.nom, telephone: n.telephone, type: n.type, identifiant: n.identifiant || undefined, motDePasse: n.motDePasse || undefined }) }),
      n.identifiant ? `Livreur ajouté. Il se connecte dans l'espace gestion avec l'identifiant « ${n.identifiant.trim().toLowerCase()} » et voit ses livraisons du jour.` : 'Livreur ajouté.',
    );
    if (fait) setNouveau({ nom: '', telephone: '', type: 'ferme', identifiant: '', motDePasse: '' });
  }

  async function creerZone(e: React.FormEvent) {
    e.preventDefault();
    const fait = await action(() => apiGestion('/zones', { method: 'POST', body: JSON.stringify({ nom: zone.nom, fraisFcfa: Number(zone.frais || 0) }) }), `Quartier ${zone.nom} ajouté.`);
    if (fait) setZone({ nom: '', frais: '' });
  }

  const tot = (situation ?? []).reduce((s, l) => ({ courses: s.courses + l.courses, encaisse: s.encaisse + l.encaisseFcfa, reste: s.reste + l.resteAVerserFcfa }), { courses: 0, encaisse: 0, reste: 0 });

  return (
    <>
      <h1>Livreurs</h1>
      <p className="doux">
        Attribuez chaque commande à un livreur dans « Commandes ». Le livreur de la ferme encaisse les produits et les frais de livraison
        pour la ferme. Un livreur externe encaisse les produits et garde ses frais, payés par le client.
      </p>
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <section className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Situation du jour</h2>
          <label>Jour <input type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></label>
          <span className="doux">{tot.courses} courses · encaissé {fcfa(tot.encaisse)} · reste à verser <strong>{fcfa(tot.reste)}</strong></span>
        </div>
        {situation === null ? <p className="doux">Chargement…</p> : situation.length === 0 ? <p className="doux">Aucun livreur pour l&apos;instant.</p> : (
          <table>
            <thead><tr><th>Livreur</th><th>Courses</th><th>À encaisser</th><th>Encaissé</th><th>Versé</th><th>Reste à verser</th><th></th></tr></thead>
            <tbody>
              {situation.map((l) => (
                <tr key={l.id}>
                  <td><strong>{l.nom}</strong>{l.type === 'externe' && <span className="pastille" style={{ marginLeft: 6 }}>externe</span>}<br /><a href={`tel:${l.telephone}`}>{telephone(l.telephone)}</a></td>
                  <td>{l.livrees} / {l.courses} livrées</td>
                  <td>{fcfa(l.aEncaisserFcfa)}{l.fraisGardesFcfa > 0 && <><br /><span className="doux">Frais gardés : {fcfa(l.fraisGardesFcfa)}</span></>}</td>
                  <td>{fcfa(l.encaisseFcfa)}</td>
                  <td>
                    {fcfa(l.verseFcfa)}
                    {admin && (l.versements ?? []).map((v) => (
                      <div key={v.id} className="doux" style={{ fontSize: '0.85em', marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {fcfa(v.montantFcfa)} <BoutonModifier type="versement" id={v.id} libelle={`le versement de ${l.nom}`} apres={charger} champs={[
                          { nom: 'montantFcfa', label: 'Montant (FCFA)', genre: 'montant', valeur: v.montantFcfa },
                          { nom: 'jour', label: 'Jour', genre: 'date', valeur: v.jour },
                        ]} /><BoutonSupprimer type="versement" id={v.id} libelle={`le versement de ${fcfa(v.montantFcfa)} de ${l.nom}`} apres={charger} />
                      </div>
                    ))}
                  </td>
                  <td><strong className={l.resteAVerserFcfa > 0 ? 'erreur' : ''}>{fcfa(l.resteAVerserFcfa)}</strong></td>
                  <td><button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => versement(l)}>Versement reçu</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <section className="carte" style={{ overflowX: 'auto' }}>
          <h2 style={{ marginTop: 0 }}>Frais de livraison par quartier</h2>
          <p className="doux" style={{ marginTop: 0 }}>Le client choisit son quartier en commandant ; les frais s&apos;ajoutent au total.</p>
          <table>
            <tbody>
              {zones.map((z) => (
                <tr key={z.id} style={{ opacity: z.actif ? 1 : 0.5 }}>
                  <td>{z.nom}</td>
                  <td><strong>{fcfa(z.fraisFcfa)}</strong></td>
                  {admin && (
                    <td>
                      <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => {
                        const v = window.prompt(`Frais de livraison pour ${z.nom} (FCFA) :`, String(z.fraisFcfa));
                        if (v !== null) action(() => apiGestion(`/zones/${z.id}`, { method: 'PATCH', body: JSON.stringify({ fraisFcfa: Number(entier(v) || 0) }) }), 'Frais changés.');
                      }}>Frais</button>{' '}
                      <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => action(() => apiGestion(`/zones/${z.id}`, { method: 'PATCH', body: JSON.stringify({ actif: !z.actif }) }), z.actif ? `${z.nom} n'est plus livré.` : `${z.nom} est de nouveau livré.`)}>
                        {z.actif ? 'Retirer' : 'Remettre'}
                      </button>{' '}
                      <BoutonModifier type="zone" id={z.id} libelle={`le quartier ${z.nom}`} apres={charger} champs={[
                        { nom: 'nom', label: 'Nom du quartier', genre: 'texte', valeur: z.nom, requis: true },
                        { nom: 'fraisFcfa', label: 'Frais de livraison (FCFA)', genre: 'montant', valeur: z.fraisFcfa },
                      ]} />{' '}
                      <BoutonSupprimer type="zone" id={z.id} libelle={`le quartier ${z.nom}`} apres={charger} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {admin && (
            <form onSubmit={creerZone} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
              <label style={{ flex: '2 1 160px' }}>Quartier<input required value={zone.nom} onChange={(e) => setZone({ ...zone, nom: e.target.value })} placeholder="ex. Kalaban Coura" /></label>
              <label style={{ flex: '1 1 100px' }}>Frais (FCFA)<input inputMode="numeric" required value={zone.frais} onChange={(e) => setZone({ ...zone, frais: entier(e.target.value) })} placeholder="ex. 500" /></label>
              <button className="bouton">Ajouter</button>
            </form>
          )}
        </section>

        <section className="carte" style={{ overflowX: 'auto' }}>
          <h2 style={{ marginTop: 0 }}>Livreurs</h2>
          {admin && (
            <ol className="doux" style={{ marginTop: 0, paddingLeft: 20, lineHeight: 1.6 }}>
              <li>Remplissez le formulaire en bas : nom, téléphone, et un identifiant avec un mot de passe.</li>
              <li>Si le compte existe déjà dans « Utilisateurs », tapez simplement son identifiant : il sera relié tout seul.</li>
              <li>Le livreur se connecte avec cet identifiant sur la page Gestion et voit « Mes livraisons ».</li>
              <li>Dans « Commandes », choisissez ce livreur pour chaque commande.</li>
            </ol>
          )}
          {livreurs.length === 0 && <p className="erreur" style={{ margin: '8px 0' }}>Aucun livreur enregistré pour l&apos;instant : ajoutez-le avec le formulaire ci-dessous.</p>}
          <table>
            <tbody>
              {livreurs.map((l) => (
                <tr key={l.id} style={{ opacity: l.actif ? 1 : 0.5 }}>
                  <td>
                    <strong>{l.nom}</strong><br /><span className="doux">{l.type === 'ferme' ? 'Livreur de la ferme' : 'Externe (commissionné)'}</span>
                    <br />
                    {l.identifiant ? <span className="pastille vert">Compte : {l.identifiant}</span> : <span className="pastille rouge">Pas de compte : ne voit pas ses livraisons</span>}
                    {admin && relier?.id === l.id && (
                      <form onSubmit={(e) => relierCompte(e, l)} style={{ display: 'grid', gap: 6, marginTop: 8, textAlign: 'left' }}>
                        <label style={{ margin: 0 }}>Identifiant du compte
                          <input required list="comptes-libres" value={relier.identifiant} onChange={(e) => setRelier({ ...relier, identifiant: e.target.value })} placeholder="ex. seydou" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                        </label>
                        <label style={{ margin: 0 }}>Mot de passe (obligatoire pour un nouveau compte)
                          <input minLength={8} value={relier.motDePasse} onChange={(e) => setRelier({ ...relier, motDePasse: e.target.value })} placeholder="vide = garder l'ancien" autoComplete="new-password" />
                        </label>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="bouton">Relier</button>
                          <button type="button" className="bouton clair" onClick={() => setRelier(null)}>Annuler</button>
                        </div>
                      </form>
                    )}
                  </td>
                  {admin && (
                    <td>
                      {relier?.id !== l.id && (
                        <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32, margin: '0 6px 6px 0' }} onClick={() => {
                          setRelier({ id: l.id, identifiant: l.identifiant ?? '', motDePasse: '' });
                          apiGestion<typeof libres>('/livreurs/comptes-libres').then(setLibres).catch(() => {});
                        }}>{l.identifiant ? 'Changer le compte' : 'Relier un compte'}</button>
                      )}
                      <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => action(() => apiGestion(`/livreurs/${l.id}`, { method: 'PATCH', body: JSON.stringify({ actif: !l.actif }) }), l.actif ? `${l.nom} désactivé.` : `${l.nom} réactivé.`)}>{l.actif ? 'Désactiver' : 'Réactiver'}</button>{' '}
                      <BoutonModifier type="livreur" id={l.id} libelle={`le livreur ${l.nom}`} apres={charger} champs={[
                        { nom: 'nom', label: 'Nom', genre: 'texte', valeur: l.nom, requis: true },
                        { nom: 'telephone', label: 'Téléphone', genre: 'tel', valeur: l.telephone },
                        { nom: 'type', label: 'Type', genre: 'choix', valeur: l.type, options: [{ valeur: 'ferme', label: 'Livreur de la ferme (salarié)' }, { valeur: 'externe', label: 'Livreur externe (garde ses frais)' }] },
                      ]} />{' '}
                      <BoutonSupprimer type="livreur" id={l.id} libelle={`le livreur ${l.nom}`} apres={charger} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="comptes-libres">{libres.map((c) => <option key={c.id} value={c.identifiant}>{c.nom}</option>)}</datalist>
          {admin && (
            <form onSubmit={creerLivreur} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <label style={{ flex: '1 1 150px' }}>Nom<input required minLength={2} value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} placeholder="ex. Bakary" /></label>
                <label style={{ flex: '1 1 130px' }}>Téléphone<input required inputMode="tel" value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} /></label>
                <label style={{ flex: '1 1 150px' }}>Type
                  <select value={nouveau.type} onChange={(e) => setNouveau({ ...nouveau, type: e.target.value })}>
                    <option value="ferme">Livreur de la ferme (salarié)</option>
                    <option value="externe">Externe (commissionné)</option>
                  </select>
                </label>
              </div>
              <p className="doux" style={{ margin: 0 }}>Pour qu&apos;il voie ses livraisons sur son téléphone (facultatif) :</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <label style={{ flex: '1 1 140px' }}>Identifiant<input list="comptes-libres" value={nouveau.identifiant} onChange={(e) => setNouveau({ ...nouveau, identifiant: e.target.value })} placeholder="ex. bakary" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
                <label style={{ flex: '1 1 140px' }}>Mot de passe<input minLength={8} required={!!nouveau.identifiant && !compteExistant} value={nouveau.motDePasse} onChange={(e) => setNouveau({ ...nouveau, motDePasse: e.target.value })} placeholder={compteExistant ? "vide = garder l'ancien" : '8 caractères ou plus'} autoComplete="new-password" /></label>
              </div>
              {compteExistant && <p className="pastille vert" style={{ margin: 0, justifySelf: 'start' }}>Compte « {compteExistant.identifiant} » trouvé : il sera relié à ce livreur.</p>}
              <div><button className="bouton">Ajouter le livreur</button></div>
            </form>
          )}
        </section>
      </div>
    </>
  );
}
