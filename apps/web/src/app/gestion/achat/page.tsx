'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { dateFr, MODES_REGLEMENT } from '@/lib/compte';
import { fcfa, telephone } from '@/lib/format';
import type { Article } from '../Articles';
import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { trouves } from '../caisse/Comptes';
import comptes from '../caisse/caisse.module.css';
import { useMiseAJourAuto } from '../Cloche';
import css from '../vente/vente.module.css';

type Fournisseur = { id: number; nom: string; telephone: string; localite: string | null; actif: boolean; derniersPrix: Record<string, number>; situation: { resteAPayerFcfa: number } };
type Achat = {
  id: number;
  code: string;
  collecteLe: string;
  expireLe: string;
  fournisseur: string | null;
  fournisseurId: number | null;
  quantite: number;
  restante: number;
  prixAchatFcfa: number | null;
  nom: string;
  format: string;
};

const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const heure = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Bamako', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const chiffres = (v: string) => v.replace(/\D/g, '');

/** Achat aux fournisseurs : les produits entrent en stock, l'argent donné sort de la caisse. */
export default function PageAchat() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [produits, setProduits] = useState<Article[] | null>(null);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [nouveau, setNouveau] = useState(false);
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState('');
  const [fournisseurId, setFournisseurId] = useState<number | null>(null);
  const [cherche, setCherche] = useState('');
  const [quantites, setQuantites] = useState<Record<number, string>>({});
  const [prix, setPrix] = useState<Record<number, string>>({});
  const [mode, setMode] = useState('plus_tard');
  const [montant, setMontant] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [jour, setJour] = useState(aujourdhui);
  const [achats, setAchats] = useState<Achat[] | null>(null);
  const haut = useRef<HTMLHeadingElement>(null);

  const charger = useCallback(() => {
    apiGestion<Article[]>('/produits/gestion').then(setProduits).catch((e) => setErreur(e.message));
    apiGestion<Fournisseur[]>('/fournisseurs').then((l) => setFournisseurs(l.filter((f) => f.actif))).catch(() => {});
    apiGestion<{ achats: Achat[] }>(`/achats?date=${jour}`).then((r) => setAchats(r.achats)).catch(() => {});
  }, [jour]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  const fournisseur = nouveau ? undefined : fournisseurs.find((f) => f.id === fournisseurId);
  /** Prix saisi, sinon le dernier prix de ce fournisseur, sinon le coût de l'article. */
  const propose = (p: Article) => fournisseur?.derniersPrix[String(p.id)] || p.coutFcfa || 0;
  const prixDe = (p: Article) => (prix[p.id] ? Number(prix[p.id]) : propose(p));
  const quantiteDe = (p: Article) => Number(quantites[p.id] || 0);
  const panier = (produits ?? []).filter((p) => quantiteDe(p) > 0);
  const total = panier.reduce((s, p) => s + quantiteDe(p) * prixDe(p), 0);
  const paye = mode === 'plus_tard' ? 0 : montant ? Number(montant) : total;

  function mettre(p: Article, q: number) {
    setQuantites({ ...quantites, [p.id]: q > 0 ? String(q) : '' });
    setFait(null);
    setErreur(null);
  }

  async function acheter(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setFait(null);
    if (!nouveau && !fournisseur) return setErreur('Choisissez le fournisseur.');
    if (nouveau && (!nom.trim() || !tel.trim())) return setErreur('Mettez le nom et le numéro du fournisseur.');
    const sansPrix = panier.find((p) => !prixDe(p));
    if (sansPrix) return setErreur(`Mettez le prix d'achat de « ${sansPrix.nom} ${sansPrix.format} ».`);
    if (paye > total) return setErreur("Le montant payé dépasse le total de l'achat.");
    setEnvoi(true);
    try {
      const r = await apiGestion<{ fournisseur: string; totalFcfa: number; payeFcfa: number }>('/achats', {
        method: 'POST',
        body: JSON.stringify({
          fournisseurId: fournisseur?.id,
          nouveau: nouveau ? { nom, telephone: tel } : undefined,
          lignes: panier.map((p) => ({ produitId: p.id, quantite: quantiteDe(p), prixAchatFcfa: prixDe(p) })),
          paiement: paye > 0 ? { montantFcfa: paye, mode } : undefined,
        }),
      });
      setFait(`✓ Achat enregistré chez ${r.fournisseur} : ${fcfa(r.totalFcfa)}, ${r.payeFcfa ? `${fcfa(r.payeFcfa)} payés` : 'à payer plus tard'}. Les produits sont dans le stock.`);
      setNouveau(false);
      setNom('');
      setTel('');
      setFournisseurId(null);
      setCherche('');
      setQuantites({});
      setPrix({});
      setMode('plus_tard');
      setMontant('');
      haut.current?.scrollIntoView({ behavior: 'smooth' });
      if (jour !== aujourdhui()) setJour(aujourdhui());
      else charger();
    } catch (e) {
      setErreur(
        e instanceof TypeError
          ? "La connexion a été coupée. Regardez dans « Achats du jour », en bas, si l'achat y est déjà avant de recommencer."
          : e instanceof Error ? e.message : 'Erreur',
      );
      charger();
    } finally {
      setEnvoi(false);
    }
  }

  const totalJour = (achats ?? []).reduce((s, a) => s + a.quantite * (a.prixAchatFcfa ?? 0), 0);

  return (
    <>
      <h1 ref={haut} style={{ scrollMarginTop: 80 }}>Achat</h1>
      {fait && <p role="status" className={css.fait}>{fait}</p>}

      <form onSubmit={acheter}>
        <section className={`carte ${css.etape}`}>
          <h2>1. Le fournisseur</h2>
          {admin && (
            <div className={css.choix}>
              <button type="button" aria-pressed={!nouveau} onClick={() => setNouveau(false)}>Déjà enregistré</button>
              <button type="button" aria-pressed={nouveau} onClick={() => setNouveau(true)}>Nouveau fournisseur</button>
            </div>
          )}
          {nouveau ? (
            <div className={css.deux}>
              <label>Nom
                <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="ex. Ferme Diallo" autoComplete="off" />
              </label>
              <label>Numéro
                <input inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="ex. 76 11 22 33" autoComplete="off" />
              </label>
            </div>
          ) : fournisseur ? (
            <div className={css.choisi}>
              <span>
                <strong>{fournisseur.nom}</strong> · {telephone(fournisseur.telephone)}
                {fournisseur.situation.resteAPayerFcfa > 0 && <><br />La ferme lui doit déjà {fcfa(fournisseur.situation.resteAPayerFcfa)}</>}
              </span>
              <button type="button" className="bouton clair" onClick={() => setFournisseurId(null)}>Changer</button>
            </div>
          ) : (
            <>
              <input type="search" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="🔍 Nom ou numéro…" aria-label="Chercher un fournisseur" autoComplete="off" />
              {trouves(fournisseurs, cherche).length === 0 ? (
                <p className="doux" style={{ margin: 0 }}>{admin ? 'Aucun fournisseur trouvé. Touchez « Nouveau fournisseur » pour l’ajouter.' : 'Aucun fournisseur trouvé. Demandez à un administrateur de l’ajouter.'}</p>
              ) : (
                <ul className={comptes.comptes} style={{ maxHeight: 280 }}>
                  {trouves(fournisseurs, cherche).map((f) => (
                    <li key={f.id}>
                      <button type="button" onClick={() => setFournisseurId(f.id)}>
                        <span className={comptes.nom}>
                          <strong>{f.nom}</strong>
                          <small>{telephone(f.telephone)}{f.localite ? ` · ${f.localite}` : ''}</small>
                        </span>
                        <span aria-hidden="true" className={comptes.fleche}>›</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className={`carte ${css.etape}`}>
          <h2>2. Les produits achetés</h2>
          {produits === null ? <p className="doux">Chargement…</p> : (
            <ul className={css.produits}>
              {produits.map((p) => {
                const q = quantiteDe(p);
                return (
                  <li key={p.id} className={`${css.produit} ${q > 0 ? css.pris : ''}`}>
                    <div className={css.ligne}>
                      <span className={css.infos}>
                        <strong>{p.nom}</strong>
                        <span>{p.format}</span>
                      </span>
                      <span className={css.quantite}>
                        <button type="button" onClick={() => mettre(p, q - 1)} disabled={q === 0} aria-label={`Enlever ${p.nom} ${p.format}`}>−</button>
                        <input inputMode="numeric" value={quantites[p.id] ?? ''} placeholder="0" aria-label={`Quantité de ${p.nom} ${p.format}`} onChange={(e) => mettre(p, Number(chiffres(e.target.value)))} />
                        <button type="button" onClick={() => mettre(p, q + 1)} aria-label={`Ajouter ${p.nom} ${p.format}`}>+</button>
                      </span>
                    </div>
                    {q > 0 && (
                      <div className={css.prix}>
                        <label>Prix d&apos;achat
                          <input inputMode="numeric" value={prix[p.id] ?? ''} placeholder={propose(p) ? String(propose(p)) : 'à mettre'} onChange={(e) => setPrix({ ...prix, [p.id]: chiffres(e.target.value) })} />
                        </label>
                        <strong>{fcfa(q * prixDe(p))}</strong>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {admin && <p className="doux" style={{ margin: 0, fontSize: '0.9em' }}>Un produit manque ? Ajoutez-le avec « Nouvel article » dans <Link href="/gestion/stock">Stock et lots</Link>.</p>}
        </section>

        {admin && (
          <section className={`carte ${css.etape}`}>
            <h2>3. Le paiement</h2>
            <div className={css.choix}>
              <button type="button" className={css.tard} aria-pressed={mode === 'plus_tard'} onClick={() => setMode('plus_tard')}>Payer plus tard</button>
              {MODES_REGLEMENT.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>)}
            </div>
            {mode === 'plus_tard' ? (
              <p className="doux" style={{ margin: 0 }}>Vous paierez avec « Payer un fournisseur » dans la <Link href="/gestion/caisse?op=fournisseur">Caisse</Link>.</p>
            ) : (
              <label style={{ margin: 0 }}>Montant payé maintenant (FCFA)
                <input inputMode="numeric" value={montant} placeholder={total ? `${total} (tout)` : 'tout'} onChange={(e) => setMontant(chiffres(e.target.value))} />
              </label>
            )}
          </section>
        )}
        {erreur && <p className={`erreur ${css.rate}`} role="alert" style={{ marginBottom: 14 }}>{erreur}</p>}

        <div className={css.total}>
          <span>
            <strong>{fcfa(total)}</strong>
            <small>{panier.length ? (paye ? `payé maintenant ${fcfa(paye)}` : 'à payer plus tard') : 'Aucun produit choisi'}</small>
          </span>
          <button className="bouton vert" disabled={envoi || !panier.length}>{envoi ? 'Un instant…' : 'Acheter'}</button>
        </div>
      </form>

      <section style={{ marginTop: 26, display: 'grid', gap: 10 }}>
        <div className={css.enteteListe}>
          <div>
            <h2>{jour === aujourdhui() ? 'Achats du jour' : `Achats du ${dateFr(jour)}`}</h2>
            <span>Total : <strong>{fcfa(totalJour)}</strong></span>
          </div>
          <input type="date" aria-label="Jour des achats" value={jour} max={aujourdhui()} onChange={(e) => e.target.value && setJour(e.target.value)} />
        </div>
        {achats && achats.length === 0 ? <p className="doux carte" style={{ margin: 0 }}>Aucun achat ce jour.</p> : (
          <ul className={css.ventes}>
            {achats?.map((a) => (
              <li key={a.id} className={css.vente}>
                <div className={css.haut}>
                  <span>
                    <strong>{a.quantite} × {a.nom} {a.format}</strong>
                    <br />
                    <span className="doux">{a.fournisseur ?? 'Sans fournisseur'} · {heure(a.collecteLe)} · lot {a.code}</span>
                  </span>
                  <strong style={{ whiteSpace: 'nowrap' }}>{a.prixAchatFcfa ? fcfa(a.quantite * a.prixAchatFcfa) : 'sans prix'}</strong>
                </div>
                <div className={css.actions}>
                  <span className="pastille">reste {a.restante} en stock</span>
                  <BoutonModifier type="lot" id={a.id} libelle={`l'achat (lot ${a.code})`} apres={charger} champs={[
                    { nom: 'quantiteInitiale', label: 'Quantité achetée', genre: 'nombre', valeur: a.quantite, aide: `Déjà sorti : ${a.quantite - a.restante}. Le reste est recalculé.` },
                    { nom: 'prixAchatFcfa', label: "Prix d'achat d'une unité (FCFA)", genre: 'montant', valeur: a.prixAchatFcfa, facultatif: true },
                    { nom: 'fournisseurId', label: 'Fournisseur', genre: 'choix', valeur: a.fournisseurId, options: [{ valeur: null, label: '—' }, ...fournisseurs.map((f) => ({ valeur: f.id, label: f.nom }))] },
                    { nom: 'expireLe', label: 'Expiration', genre: 'dateheure', valeur: a.expireLe },
                  ]} />
                  <BoutonSupprimer type="lot" id={a.id} libelle={`l'achat de ${a.quantite} ${a.nom} ${a.format} (le paiement au fournisseur, s'il y en a un, se supprime dans « Fournisseurs »)`} apres={charger} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
