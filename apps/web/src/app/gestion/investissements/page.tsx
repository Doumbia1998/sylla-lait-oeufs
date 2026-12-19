'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { dateFr, MODES_REGLEMENT } from '@/lib/compte';
import { fcfa, telephone } from '@/lib/format';
import { BoutonModifier, Champ } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { champMode } from '../champsModifier';
import { useMiseAJourAuto } from '../Cloche';
import { aujourdhui, BoutonsPdf, periodeRaccourci, Rapport, VueRapport } from '../rapports/VueRapport';
import styles from '../rapports/rapports.module.css';
import css from '../caisse/caisse.module.css';

type Situation = { apporteFcfa: number; rembourseFcfa: number; resteFcfa: number; pourcentRembourse: number };
type Bailleur = { id: number; nom: string; telephone: string | null; note: string | null; actif: boolean; situation: Situation; dernierRemboursement: string | null };
type MouvementInv = {
  id: number;
  bailleurId: number;
  bailleur: string;
  type: 'apport' | 'remboursement';
  jour: string;
  montantFcfa: number;
  mode: string;
  projet: string | null;
  dansCaisse: boolean;
  reference: string | null;
  note: string | null;
  enregistrePar: string | null;
};
type Tableau = { total: Situation; bailleurs: Bailleur[]; projets: { projet: string; montantFcfa: number }[]; mouvements: MouvementInv[] };
type Operation = 'apport' | 'remboursement';

const champsBailleur = (b: Bailleur): Champ[] => [
  { nom: 'nom', label: 'Nom du bailleur', genre: 'texte', valeur: b.nom, requis: true },
  { nom: 'telephone', label: 'Téléphone', genre: 'tel', valeur: b.telephone },
  { nom: 'note', label: 'Accord (remboursement, conditions…)', genre: 'long', valeur: b.note },
];

const champsMouvement = (m: MouvementInv): Champ[] => [
  { nom: 'jour', label: 'Date', genre: 'date', valeur: m.jour },
  { nom: 'montantFcfa', label: 'Montant (FCFA)', genre: 'montant', valeur: m.montantFcfa },
  champMode(m.mode, m.type === 'apport' ? 'Reçu en' : 'Payé en'),
  ...(m.type === 'apport' ? [{ nom: 'projet', label: 'Projet financé', genre: 'texte', valeur: m.projet } as Champ] : []),
  { nom: 'reference', label: 'Référence', genre: 'texte', valeur: m.reference },
  { nom: 'note', label: 'Détail', genre: 'texte', valeur: m.note },
  { nom: 'dansCaisse', label: m.type === 'apport' ? "L'argent est entré dans la caisse de la ferme" : "L'argent est sorti de la caisse de la ferme", genre: 'case', valeur: m.dansCaisse },
];

const vide = { montant: '', mode: 'especes', projet: '', dansCaisse: true, reference: '', note: '' };

/**
 * Investissements : le bailleur finance les projets de la ferme.
 * La ferme lui doit tout l'argent apporté et le rembourse petit à petit, sans intérêts.
 */
export default function Investissements() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [t, setT] = useState<Tableau | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [operation, setOperation] = useState<Operation>('apport');
  const [bailleurId, setBailleurId] = useState('');
  const [jour, setJour] = useState(aujourdhui);
  const [f, setF] = useState(vide);
  const [envoi, setEnvoi] = useState(false);
  const [nouveau, setNouveau] = useState({ nom: '', telephone: '', note: '' });
  const [ajout, setAjout] = useState(false);
  const [du, setDu] = useState(() => periodeRaccourci('annee')[0]);
  const [au, setAu] = useState(aujourdhui);
  const [rapport, setRapport] = useState<Rapport | null>(null);

  const charger = useCallback(() => {
    if (!admin) return;
    apiGestion<Tableau>('/investissements')
      .then((x) => {
        setT(x);
        setBailleurId((id) => (id && x.bailleurs.some((b) => String(b.id) === id) ? id : String(x.bailleurs.find((b) => b.actif)?.id ?? '')));
      })
      .catch((e) => setErreur(e.message));
    apiGestion<Rapport>(`/rapports/investissements?du=${du}&au=${au}`).then(setRapport).catch(() => {});
  }, [admin, du, au]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  async function ajouterBailleur(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    try {
      const b = await apiGestion<{ id: number; nom: string }>('/investissements/bailleurs', {
        method: 'POST',
        body: JSON.stringify({ nom: nouveau.nom, telephone: nouveau.telephone || undefined, note: nouveau.note || undefined }),
      });
      setMessage(`${b.nom} est enregistré comme bailleur.`);
      setNouveau({ nom: '', telephone: '', note: '' });
      setAjout(false);
      setBailleurId(String(b.id));
      charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setMessage(null);
    const montantFcfa = Number(f.montant);
    const b = t?.bailleurs.find((x) => String(x.id) === bailleurId);
    if (!b) return setErreur('Choisissez le bailleur.');
    if (!montantFcfa) return setErreur('Indiquez le montant.');
    setEnvoi(true);
    try {
      await apiGestion('/investissements', {
        method: 'POST',
        body: JSON.stringify({
          bailleurId: b.id,
          type: operation,
          jour,
          montantFcfa,
          mode: f.mode,
          projet: operation === 'apport' ? f.projet || undefined : undefined,
          dansCaisse: f.dansCaisse,
          reference: f.reference || undefined,
          note: f.note || undefined,
        }),
      });
      const reste = b.situation.resteFcfa + (operation === 'apport' ? montantFcfa : -montantFcfa);
      setMessage(
        operation === 'apport'
          ? `Apport de ${fcfa(montantFcfa)} reçu de ${b.nom}${f.dansCaisse ? ', entré dans la caisse' : ''}. La ferme lui doit maintenant ${fcfa(reste)}.`
          : `Remboursement de ${fcfa(montantFcfa)} à ${b.nom}${f.dansCaisse ? ', sorti de la caisse' : ''}. ${reste > 0 ? `Il reste ${fcfa(reste)} à rembourser.` : 'Tout est remboursé !'}`,
      );
      setF({ ...vide, mode: f.mode, projet: '' });
      charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  if (admin === null) return null;
  if (!admin)
    return (
      <>
        <h1>Investissements</h1>
        <p className="doux carte">Les investissements sont réservés aux administrateurs.</p>
      </>
    );

  const actifs = t?.bailleurs.filter((b) => b.actif) ?? [];
  const choisi = t?.bailleurs.find((b) => String(b.id) === bailleurId);
  const total = t?.total;
  const nomFichier = `sylla-ferme_investissements_${du}${au !== du ? `_au_${au}` : ''}.pdf`;

  const formBailleur = (
    <form onSubmit={ajouterBailleur} style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ flex: '2 1 200px' }}>Nom du bailleur
          <input required minLength={2} value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} placeholder="Personne ou organisme qui finance" />
        </label>
        <label style={{ flex: '1 1 140px' }}>Téléphone (facultatif)
          <input inputMode="tel" value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} />
        </label>
      </div>
      <label>Accord (facultatif)
        <input value={nouveau.note} onChange={(e) => setNouveau({ ...nouveau, note: e.target.value })} placeholder="ex. remboursement chaque mois, sans intérêts" />
      </label>
      <div><button className="bouton">Enregistrer le bailleur</button></div>
    </form>
  );

  return (
    <>
      <h1>Investissements</h1>
      <p className="doux">
        Le bailleur finance les projets de la ferme. Sylla Ferme lui doit tout l&apos;argent apporté et le rembourse petit à petit, <strong>sans intérêts</strong>.
        Les apports entrent dans la <Link href="/gestion/caisse">Caisse</Link> et les remboursements en sortent. Ce n&apos;est ni une vente ni une dépense : le bénéfice ne change pas.
      </p>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {message && <p role="status">✓ {message}</p>}

      {t && t.bailleurs.length === 0 && (
        <section className="carte" style={{ marginBottom: 16 }}>
          <h2 style={{ marginTop: 0 }}>Commencer : enregistrer le bailleur</h2>
          {formBailleur}
        </section>
      )}

      {t && t.bailleurs.length > 0 && total && (
        <>
          <section className="carte" style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
            <div className={css.chiffres}>
              <div><span>Total apporté par le bailleur</span><strong>{fcfa(total.apporteFcfa)}</strong></div>
              <div className={css.vert}><span>Déjà remboursé</span><strong>{fcfa(total.rembourseFcfa)}</strong></div>
              <div className={total.resteFcfa > 0 ? css.rouge : css.vert}><span>Reste à rembourser</span><strong>{fcfa(total.resteFcfa)}</strong></div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9em' }}>
                <span>Remboursé</span>
                <strong>{total.pourcentRembourse.toLocaleString('fr-FR')} %</strong>
              </div>
              <div style={{ height: 10, background: '#fde8e8', borderRadius: 5 }} role="progressbar" aria-valuenow={total.pourcentRembourse} aria-valuemin={0} aria-valuemax={100} aria-label="Part remboursée">
                <div style={{ width: `${Math.min(100, total.pourcentRembourse)}%`, height: '100%', background: 'var(--vert)', borderRadius: 5 }} />
              </div>
            </div>
            {t.bailleurs.length > 1 && (
              <table>
                <thead><tr><th>Bailleur</th><th>Apporté</th><th>Remboursé</th><th>Reste dû</th><th></th></tr></thead>
                <tbody>
                  {t.bailleurs.map((b) => (
                    <tr key={b.id}>
                      <td><strong>{b.nom}</strong>{!b.actif && <span className="doux"> (inactif)</span>}</td>
                      <td>{fcfa(b.situation.apporteFcfa)}</td>
                      <td>{fcfa(b.situation.rembourseFcfa)}</td>
                      <td><strong>{fcfa(b.situation.resteFcfa)}</strong></td>
                      <td style={{ whiteSpace: 'nowrap' }}><BoutonModifier type="bailleur" id={b.id} libelle={`le bailleur ${b.nom}`} champs={champsBailleur(b)} apres={charger} />{' '}<BoutonSupprimer type="bailleur" id={b.id} libelle={`le bailleur ${b.nom}`} apres={charger} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {t.bailleurs.length === 1 && (
              <p className="doux" style={{ margin: 0 }}>
                Bailleur : <strong>{t.bailleurs[0].nom}</strong>
                {t.bailleurs[0].telephone && <> · {telephone(t.bailleurs[0].telephone)}</>}
                {t.bailleurs[0].note && <> · {t.bailleurs[0].note}</>}
                {t.bailleurs[0].dernierRemboursement && <> · dernier remboursement le {dateFr(t.bailleurs[0].dernierRemboursement)}</>}{' '}
                <BoutonModifier type="bailleur" id={t.bailleurs[0].id} libelle={`le bailleur ${t.bailleurs[0].nom}`} champs={champsBailleur(t.bailleurs[0])} apres={charger} />
              </p>
            )}
          </section>

          <form className="carte" onSubmit={enregistrer} style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>Que voulez-vous faire ?</h2>
            <div className={styles.onglets} role="tablist" style={{ marginBottom: 0 }}>
              <button type="button" role="tab" aria-selected={operation === 'apport'} onClick={() => { setOperation('apport'); setMessage(null); }}>
                <strong>⬇ Argent reçu du bailleur</strong>
                <span>Apport pour un projet (la ferme lui doit plus)</span>
              </button>
              <button type="button" role="tab" aria-selected={operation === 'remboursement'} onClick={() => { setOperation('remboursement'); setMessage(null); }}>
                <strong>⬆ Rembourser le bailleur</strong>
                <span>Une partie de la dette (sans intérêts)</span>
              </button>
            </div>

            {actifs.length > 1 && (
              <label>Bailleur
                <select value={bailleurId} onChange={(e) => setBailleurId(e.target.value)}>
                  {actifs.map((b) => <option key={b.id} value={b.id}>{b.nom} (doit {fcfa(b.situation.resteFcfa)})</option>)}
                </select>
              </label>
            )}
            {operation === 'remboursement' && choisi && (
              <p className="doux" style={{ margin: 0 }}>
                {choisi.situation.resteFcfa > 0 ? (
                  <>
                    La ferme doit encore {fcfa(choisi.situation.resteFcfa)} à {choisi.nom}.{' '}
                    <button type="button" className="lien" onClick={() => setF({ ...f, montant: String(choisi.situation.resteFcfa) })}>Tout rembourser</button>
                  </>
                ) : (
                  <>La ferme ne doit rien à {choisi.nom}.</>
                )}
              </p>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ flex: '1 1 140px' }}>Montant (FCFA)
                <input inputMode="numeric" required value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value.replace(/\D/g, '') })} placeholder="ex. 500000" />
              </label>
              <label style={{ flex: '1 1 140px' }}>Date
                <input type="date" required value={jour} max={aujourdhui()} onChange={(e) => setJour(e.target.value)} />
              </label>
              <label style={{ flex: '1 1 140px' }}>{operation === 'apport' ? 'Reçu en' : 'Payé en'}
                <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
                  {MODES_REGLEMENT.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
            </div>
            {operation === 'apport' && (
              <label>Projet financé
                <input list="projets-investissement" value={f.projet} onChange={(e) => setF({ ...f, projet: e.target.value })} placeholder="ex. Poulailler, étable, moto de livraison, réfrigérateur" />
                <datalist id="projets-investissement">
                  {t.projets.filter((p) => p.projet !== 'Sans projet précisé').map((p) => <option key={p.projet} value={p.projet} />)}
                </datalist>
              </label>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ flex: '1 1 160px' }}>Référence (facultatif)
                <input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="N° de virement, de chèque…" />
              </label>
              <label style={{ flex: '2 1 200px' }}>Détail (facultatif)
                <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
              </label>
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 'normal' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={f.dansCaisse} onChange={(e) => setF({ ...f, dansCaisse: e.target.checked })} />
              {operation === 'apport'
                ? 'L’argent est entré dans la caisse de la ferme (décocher si le bailleur a payé lui-même l’achat)'
                : 'L’argent est sorti de la caisse de la ferme'}
            </label>
            <div>
              <button className={operation === 'apport' ? 'bouton vert' : 'bouton'} disabled={envoi || !choisi}>
                {envoi ? 'Enregistrement…' : operation === 'apport' ? 'Enregistrer l’apport' : 'Enregistrer le remboursement'}
              </button>
            </div>
          </form>

          <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: 16 }}>
            <section className="carte">
              <h2 style={{ marginTop: 0 }}>Projets financés</h2>
              {t.projets.length === 0 ? <p className="doux">Aucun apport pour le moment.</p> : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {t.projets.map((p) => (
                    <div key={p.projet}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>{p.projet}</span>
                        <strong>{fcfa(p.montantFcfa)}</strong>
                      </div>
                      <div style={{ height: 8, background: '#e8eefc', borderRadius: 4 }}>
                        <div style={{ width: `${Math.max(3, (p.montantFcfa / (t.projets[0].montantFcfa || 1)) * 100)}%`, height: '100%', background: 'var(--bleu)', borderRadius: 4 }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="carte">
              <details open={ajout} onToggle={(e) => setAjout((e.target as HTMLDetailsElement).open)}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Ajouter un autre bailleur</summary>
                <div style={{ marginTop: 10 }}>{formBailleur}</div>
              </details>
            </section>
          </div>

          <section className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
            <h2 style={{ marginTop: 0 }}>Historique</h2>
            {t.mouvements.length === 0 ? <p className="doux">Aucun apport ni remboursement.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Opération</th>{t.bailleurs.length > 1 && <th>Bailleur</th>}<th>Projet / détail</th><th>Mode</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {t.mouvements.map((m) => (
                    <tr key={m.id}>
                      <td>{dateFr(m.jour)}</td>
                      <td>{m.type === 'apport' ? <span className="pastille orange">⬇ Apport</span> : <span className="pastille vert">⬆ Remboursement</span>}</td>
                      {t.bailleurs.length > 1 && <td>{m.bailleur}</td>}
                      <td>
                        {[m.projet, m.reference, m.note].filter(Boolean).join(' · ')}
                        {!m.dansCaisse && <><br /><span className="doux">Hors caisse</span></>}
                        {m.enregistrePar && <><br /><span className="doux">Saisi par {m.enregistrePar}</span></>}
                      </td>
                      <td>{MODES_REGLEMENT.find((x) => x.id === m.mode)?.label ?? m.mode}</td>
                      <td><strong>{fcfa(m.montantFcfa)}</strong></td>
                      <td style={{ whiteSpace: 'nowrap' }}><BoutonModifier type="investissement" id={m.id} libelle={`${m.type === 'apport' ? 'l’apport' : 'le remboursement'} du ${dateFr(m.jour)}`} champs={champsMouvement(m)} apres={charger} />{' '}<BoutonSupprimer type="investissement" id={m.id} libelle={`${m.type === 'apport' ? 'l’apport' : 'le remboursement'} de ${fcfa(m.montantFcfa)} du ${dateFr(m.jour)}`} apres={charger} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <h2>Rapport (PDF)</h2>
          <div className={`carte ${styles.filtres}`}>
            <div className={styles.dates}>
              <label>Du
                <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} />
              </label>
              <label>Au
                <input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} />
              </label>
            </div>
            <div className={styles.raccourcis}>
              <button type="button" onClick={() => { const [d, a] = periodeRaccourci('mois'); setDu(d); setAu(a); }}>Ce mois</button>
              <button type="button" onClick={() => { const [d, a] = periodeRaccourci('annee'); setDu(d); setAu(a); }}>Cette année</button>
              <button type="button" onClick={() => { setDu(t.mouvements.at(-1)?.jour ?? aujourdhui()); setAu(aujourdhui()); }}>Depuis le début</button>
            </div>
            <BoutonsPdf chemin="/rapports/investissements" du={du} au={au} nomFichier={nomFichier} rapport={rapport} onErreur={setErreur} />
          </div>
          {rapport && <VueRapport rapport={rapport} />}
        </>
      )}
    </>
  );
}
