'use client';

import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';

type Role = 'admin' | 'employe' | 'livreur';
type Compte = { id: number; nom: string; identifiant: string; role: Role; actif: boolean };

const ROLES: { id: Role; label: string; aide: string }[] = [
  { id: 'employe', label: 'Employé', aide: 'commandes, stock, pertes, assistant' },
  { id: 'admin', label: 'Administrateur', aide: 'tout, y compris les prix et les comptes' },
  { id: 'livreur', label: 'Livreur', aide: "seulement ses livraisons. Important : créez plutôt le livreur dans le menu « Livreurs » ; si vous créez le compte ici, reliez-le ensuite au livreur avec le bouton « Relier un compte » du menu « Livreurs »" },
];

/** Comptes de l'équipe : création, rôle, mot de passe, désactivation. */
export default function Utilisateurs() {
  const [liste, setListe] = useState<Compte[] | null>(null);
  const [nom, setNom] = useState('');
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [role, setRole] = useState<Role>('employe');
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const moi = utilisateurConnecte();

  const charger = useCallback(() => {
    apiGestion<Compte[]>('/utilisateurs').then(setListe).catch((e) => setErreur(e.message));
  }, []);
  useEffect(charger, [charger]);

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
    const fait = await action(
      () => apiGestion('/utilisateurs', { method: 'POST', body: JSON.stringify({ nom, identifiant, motDePasse, role }) }),
      `Compte créé. ${nom} se connecte avec l'identifiant « ${identifiant.trim().toLowerCase()} » et le mot de passe que vous avez choisi.`,
    );
    if (fait) {
      setNom('');
      setIdentifiant('');
      setMotDePasse('');
      setRole('employe');
    }
  }

  function modifier(c: Compte, champs: Partial<Compte> & { motDePasse?: string }, ok: string) {
    return action(() => apiGestion(`/utilisateurs/${c.id}`, { method: 'PATCH', body: JSON.stringify(champs) }), ok);
  }

  function nouveauMotDePasse(c: Compte) {
    const mdp = window.prompt(`Nouveau mot de passe pour ${c.nom} (8 caractères ou plus) :`);
    if (mdp) modifier(c, { motDePasse: mdp }, `Mot de passe de ${c.nom} changé.`);
  }

  return (
    <>
      <h1>Utilisateurs</h1>
      <p className="doux">
        Créez un compte pour chaque personne de l&apos;équipe. Chacun se connecte avec son identifiant, reçoit les
        notifications de commandes sur son téléphone, et son nom apparaît sur les commandes qu&apos;il met à jour.
      </p>
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <form className="carte" onSubmit={creer} style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Nouveau compte</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 180px' }}>
            Nom
            <input required minLength={2} value={nom} onChange={(e) => setNom(e.target.value)} placeholder="ex. Awa Diarra" />
          </label>
          <label style={{ flex: '1 1 160px' }}>
            Identifiant
            <input required value={identifiant} onChange={(e) => setIdentifiant(e.target.value)}
              placeholder="ex. awa" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </label>
          <label style={{ flex: '1 1 160px' }}>
            Mot de passe
            <input required minLength={8} value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
              placeholder="8 caractères ou plus" autoComplete="new-password" />
          </label>
          <label style={{ flex: '1 1 160px' }}>
            Rôle
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
        </div>
        <p className="doux" style={{ margin: 0 }}>{ROLES.find((r) => r.id === role)?.label} : {ROLES.find((r) => r.id === role)?.aide}.</p>
        <div><button className="bouton">Créer le compte</button></div>
      </form>

      <div className="carte" style={{ overflowX: 'auto' }}>
        {liste === null ? (
          <p className="doux">Chargement…</p>
        ) : (
          <table>
            <thead><tr><th>Nom</th><th>Identifiant</th><th>Rôle</th><th>État</th><th></th></tr></thead>
            <tbody>
              <tr>
                <td><strong>Compte principal</strong></td>
                <td>admin</td>
                <td>Administrateur</td>
                <td><span className="pastille vert">Actif</span></td>
                <td className="doux">Mot de passe choisi à l&apos;installation</td>
              </tr>
              {liste.map((c) => (
                <tr key={c.id} style={{ opacity: c.actif ? 1 : 0.6 }}>
                  <td><strong>{c.nom}</strong></td>
                  <td>{c.identifiant}</td>
                  <td>
                    <select value={c.role} aria-label={`Rôle de ${c.nom}`} disabled={c.id === moi?.id}
                      onChange={(e) => modifier(c, { role: e.target.value as Role }, `Rôle de ${c.nom} changé.`)}>
                      {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  </td>
                  <td>{c.actif ? <span className="pastille vert">Actif</span> : <span className="pastille rouge">Désactivé</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <BoutonModifier type="utilisateur" id={c.id} libelle={`le compte ${c.identifiant}`} apres={charger} champs={[
                      { nom: 'nom', label: 'Nom', genre: 'texte', valeur: c.nom, requis: true },
                      { nom: 'identifiant', label: 'Identifiant de connexion', genre: 'texte', valeur: c.identifiant, requis: true },
                      ...(c.id === moi?.id ? [] : [{ nom: 'role', label: 'Rôle', genre: 'choix' as const, valeur: c.role, options: ROLES.map((r) => ({ valeur: r.id, label: r.label })) }]),
                    ]} />{' '}
                    <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }} onClick={() => nouveauMotDePasse(c)}>
                      Mot de passe
                    </button>{' '}
                    {c.id !== moi?.id && (
                      <button className="bouton clair" style={{ padding: '4px 10px', minHeight: 32 }}
                        onClick={() => modifier(c, { actif: !c.actif }, c.actif ? `${c.nom} ne peut plus se connecter.` : `${c.nom} peut de nouveau se connecter.`)}>
                        {c.actif ? 'Désactiver' : 'Réactiver'}
                      </button>
                    )}{' '}
                    {c.id !== moi?.id && <BoutonSupprimer type="utilisateur" id={c.id} libelle={`le compte ${c.identifiant} (${c.nom})`} apres={charger} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
