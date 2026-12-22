'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { fcfa } from '@/lib/format';
import { CATEGORIES, type Produit } from '@/lib/types';
import { BoutonModifier } from '../BoutonModifier';
import { useMiseAJourAuto } from '../Cloche';
import { aujourdhui, BoutonsPdf, dateFr, periodeRaccourci, Rapport } from '../rapports/VueRapport';
import rapports from '../rapports/rapports.module.css';
import css from './marges.module.css';

type Cumul = { quantite: number; ventesFcfa: number; coutFcfa: number; sansCoutFcfa: number; margeFcfa: number; tauxPourcent: number };
type Article = {
  id: number;
  nom: string;
  format: string;
  categorie: Produit['categorie'];
  actif: boolean;
  prixFcfa: number | null;
  coutFicheFcfa: number;
  unite: { coutFcfa: number | null; source: 'fiche' | 'lots' | null; margeFcfa: number | null; tauxPourcent: number | null };
  obtenu: Cumul;
  periodes: (Cumul & { cle: string })[];
  pertesFcfa: number;
};
type Marges = {
  du: string;
  au: string;
  global: Cumul & { pertesFcfa: number; depensesFcfa: number; beneficeFcfa: number };
  articles: Article[];
  parMois: boolean;
  periodes: (Cumul & { cle: string; pertesFcfa: number; depensesFcfa: number; beneficeFcfa: number })[];
};

const PERIODES = [
  ['jour', "Aujourd'hui"],
  ['hier', 'Hier'],
  ['semaine', 'Cette semaine'],
  ['mois', 'Ce mois'],
  ['annee', 'Cette année'],
] as const;
const pourcent = (n: number) => `${n.toLocaleString('fr-FR')}\u00a0%`;
const couleur = (n: number) => (n < 0 ? css.rouge : css.vert);
const nomMois = (cle: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${cle}-15T12:00:00Z`));

const nomMoisCourt = (cle: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${cle}-15T12:00:00Z`));
/** Du 1er au dernier jour du mois (ou aujourd'hui pour le mois en cours). */
function datesMois(cle: string): [string, string] {
  const j = aujourdhui();
  const [a, m] = cle.split('-').map(Number);
  return [`${cle}-01`, cle === j.slice(0, 7) ? j : new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)];
}
/** Première année de comptes de la ferme. */
const PREMIERE_ANNEE = 2026;

/** Marge globale obtenue, puis la marge de chaque article en détail. */
export default function PageMarges() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [[du, au], setDates] = useState(() => periodeRaccourci('mois'));
  const [m, setM] = useState<Marges | null>(null);
  const [annee, setAnnee] = useState(() => Number(aujourdhui().slice(0, 4)));
  const [mois, setMois] = useState<Marges['periodes'] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(() => {
    if (!admin) return;
    setErreur(null);
    apiGestion<Marges>(`/rapports/marges/detail?du=${du}&au=${au}`).then(setM).catch((e) => setErreur(e.message));
  }, [admin, du, au]);
  const chargerAnnee = useCallback(() => {
    if (!admin) return;
    apiGestion<Marges>(`/rapports/marges/detail?du=${annee}-01-01&au=${annee}-12-31`).then((r) => setMois(r.periodes)).catch(() => {});
  }, [admin, annee]);
  useEffect(charger, [charger]);
  useEffect(chargerAnnee, [chargerAnnee]);
  const toutCharger = useCallback(() => {
    charger();
    chargerAnnee();
  }, [charger, chargerAnnee]);
  useMiseAJourAuto(toutCharger);

  if (admin === false) return <p className="erreur">Les marges sont réservées aux administrateurs.</p>;

  const g = m?.global;
  // Un article vendu à perte réduit la marge globale : la part de chacun se compte sur les articles qui gagnent.
  const gains = (m?.articles ?? []).reduce((s, a) => s + Math.max(0, a.obtenu.margeFcfa), 0);
  const sansCout = m?.articles.filter((a) => a.actif && a.unite.coutFcfa == null) ?? [];
  const rapport = m && ({ titre: 'Rapport des marges', du: m.du, au: m.au, resume: [], sections: [] } satisfies Rapport);

  return (
    <>
      <h1>Marges bénéficiaires</h1>
      <p className="doux">Ce que la ferme gagne sur ses ventes, au total et article par article.</p>

      <div className={`carte ${rapports.filtres}`}>
        <div className={rapports.raccourcis}>
          {PERIODES.map(([id, label]) => {
            const p = periodeRaccourci(id);
            return <button key={id} className={css.periode} aria-pressed={p[0] === du && p[1] === au} onClick={() => setDates(p)}>{label}</button>;
          })}
        </div>
        <div className={rapports.dates}>
          <label>Du
            <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDates([e.target.value, au])} />
          </label>
          <label>Au
            <input type="date" value={au} min={du} onChange={(e) => e.target.value && setDates([du, e.target.value])} />
          </label>
        </div>
        <BoutonsPdf chemin="/rapports/marges" du={du} au={au} nomFichier={`sylla-ferme_marges_${du}${au !== du ? `_au_${au}` : ''}.pdf`} rapport={rapport} onErreur={setErreur} />
      </div>

      <section className={`carte ${css.annee}`}>
        <div className={css.enteteAnnee}>
          <h2>Les mois de {annee}</h2>
          <span>
            <button type="button" aria-label="Année précédente" disabled={annee <= PREMIERE_ANNEE} onClick={() => { setMois(null); setAnnee(annee - 1); }}>‹</button>
            <button type="button" aria-label="Année suivante" disabled={annee >= Number(aujourdhui().slice(0, 4))} onClick={() => { setMois(null); setAnnee(annee + 1); }}>›</button>
          </span>
        </div>
        <p className="doux">Touchez un mois pour voir son détail.</p>
        <div className={css.mois}>
          {(mois ?? []).map((x) => {
            const d = datesMois(x.cle);
            const futur = x.cle > aujourdhui().slice(0, 7);
            return (
              <button key={x.cle} type="button" disabled={futur} aria-pressed={d[0] === du && d[1] === au} onClick={() => setDates(d)}>
                <span>{nomMoisCourt(x.cle)}</span>
                <strong className={x.ventesFcfa ? couleur(x.margeFcfa) : ''}>{futur ? '—' : fcfa(x.margeFcfa)}</strong>
              </button>
            );
          })}
        </div>
      </section>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {!m && !erreur && <p className="doux">Chargement…</p>}

      {m && g && (
        <>
          <section className={css.global} aria-label="Marge globale">
            <div className={`${css.obtenue} ${g.margeFcfa < 0 ? css.negative : ''}`}>
              <span>Marge globale obtenue {m.du === m.au ? `le ${dateFr(m.du)}` : `du ${dateFr(m.du)} au ${dateFr(m.au)}`}</span>
              <strong>{fcfa(g.margeFcfa)}</strong>
              <span>{g.ventesFcfa > g.sansCoutFcfa ? `soit ${pourcent(g.tauxPourcent)} du prix de vente` : 'Aucune vente à compter sur ces dates'}</span>
            </div>
            <dl className={css.calcul}>
              <div><dt>Ventes livrées</dt><dd>{fcfa(g.ventesFcfa)}</dd></div>
              {g.sansCoutFcfa > 0 && <div><dt>− Ventes sans coût connu</dt><dd>{fcfa(g.sansCoutFcfa)}</dd></div>}
              <div><dt>− Coût d&apos;achat des produits vendus</dt><dd>{fcfa(g.coutFcfa)}</dd></div>
              <div className={css.somme}><dt>= Marge globale</dt><dd className={couleur(g.margeFcfa)}>{fcfa(g.margeFcfa)}</dd></div>
              <div><dt>− Pertes (cassés, périmés, tournés)</dt><dd>{fcfa(g.pertesFcfa)}</dd></div>
              <div><dt>− Dépenses</dt><dd>{fcfa(g.depensesFcfa)}</dd></div>
              <div className={css.somme}><dt>= Bénéfice net</dt><dd className={couleur(g.beneficeFcfa)}>{fcfa(g.beneficeFcfa)}</dd></div>
            </dl>
          </section>

          {sansCout.length > 0 && (
            <p className={css.alerte} role="status">
              <strong>Coût d&apos;achat à mettre :</strong> {sansCout.map((a) => `${a.nom} ${a.format}`).join(', ')}. Sans lui, la marge de {sansCout.length > 1 ? 'ces articles' : 'cet article'} ne peut pas être calculée. Touchez « Modifier » sur l&apos;article.
            </p>
          )}

          <h2>Chaque article</h2>
          <ul className={css.articles}>
            {m.articles.map((a) => {
              const part = a.obtenu.margeFcfa > 0 ? (a.obtenu.margeFcfa / gains) * 100 : 0;
              return (
                <li key={a.id} className="carte">
                  <div className={css.entete}>
                    <span>
                      <strong>{a.nom}</strong> {a.format}
                      <br />
                      <span className="doux">{CATEGORIES[a.categorie]}{a.actif ? '' : ' · retiré de la vente'}</span>
                    </span>
                    <span className={css.gain}>
                      <small>Marge obtenue</small>
                      <strong className={a.obtenu.quantite ? couleur(a.obtenu.margeFcfa) : ''}>{fcfa(a.obtenu.margeFcfa)}</strong>
                    </span>
                  </div>
                  {part > 0 && (
                    <div className={css.part}>
                      <span className={css.barre} aria-hidden="true"><span style={{ width: `${Math.min(100, part)}%` }} /></span>
                      <small>{pourcent(Math.round(part))} des gains</small>
                    </div>
                  )}
                  <div className={css.details}>
                    <dl>
                      <div className={css.titre}><dt>Pour 1 vendu, aux prix d&apos;aujourd&apos;hui</dt></div>
                      <div><dt>Prix de vente</dt><dd>{a.prixFcfa == null ? 'Pas fixé' : fcfa(a.prixFcfa)}</dd></div>
                      <div><dt>Coût d&apos;achat{a.unite.source === 'lots' && <small> (moyenne des achats)</small>}</dt><dd>{a.unite.coutFcfa == null ? <span className={css.rouge}>À mettre</span> : fcfa(a.unite.coutFcfa)}</dd></div>
                      <div className={css.somme}><dt>Marge</dt><dd>{a.unite.margeFcfa == null ? '—' : <span className={couleur(a.unite.margeFcfa)}>{fcfa(a.unite.margeFcfa)} · {pourcent(a.unite.tauxPourcent ?? 0)}</span>}</dd></div>
                    </dl>
                    <dl>
                      <div className={css.titre}><dt>Obtenu sur la période</dt></div>
                      {a.obtenu.quantite === 0 ? (
                        <div><dt>Pas de vente sur ces dates</dt></div>
                      ) : (
                        <>
                          <div><dt>Vendus</dt><dd>{a.obtenu.quantite.toLocaleString('fr-FR')}</dd></div>
                          <div><dt>Ventes</dt><dd>{fcfa(a.obtenu.ventesFcfa)}</dd></div>
                          {a.obtenu.sansCoutFcfa > 0 && <div><dt>dont coût inconnu</dt><dd className={css.rouge}>{fcfa(a.obtenu.sansCoutFcfa)}</dd></div>}
                          <div><dt>Coût d&apos;achat</dt><dd>{fcfa(a.obtenu.coutFcfa)}</dd></div>
                          <div className={css.somme}><dt>Marge</dt><dd className={couleur(a.obtenu.margeFcfa)}>{fcfa(a.obtenu.margeFcfa)} · {pourcent(a.obtenu.tauxPourcent)}</dd></div>
                        </>
                      )}
                      {a.pertesFcfa > 0 && <div><dt>Pertes (cassés, périmés…)</dt><dd className={css.rouge}>{fcfa(a.pertesFcfa)}</dd></div>}
                    </dl>
                  </div>
                  {a.periodes.length > 1 && (
                    <details className={css.parPeriode}>
                      <summary>{m.parMois ? 'Mois par mois' : 'Jour par jour'}</summary>
                      <dl>
                        {[...a.periodes].reverse().map((x) => (
                          <div key={x.cle}><dt>{m.parMois ? nomMois(x.cle) : dateFr(x.cle)} · {x.quantite.toLocaleString('fr-FR')} vendu{x.quantite > 1 ? 's' : ''}</dt><dd className={couleur(x.margeFcfa)}>{fcfa(x.margeFcfa)}</dd></div>
                        ))}
                      </dl>
                    </details>
                  )}
                  <BoutonModifier type="produit" id={a.id} libelle={`le prix de ${a.nom} ${a.format}`} apres={toutCharger} champs={[
                    { nom: 'prixFcfa', label: 'Prix de vente (FCFA)', genre: 'montant', valeur: a.prixFcfa, facultatif: true, aide: 'Il change aussi sur le site.' },
                    { nom: 'coutFcfa', label: "Coût d'achat (FCFA)", genre: 'montant', valeur: a.coutFicheFcfa, aide: '0 = la moyenne de vos achats aux fournisseurs est utilisée.' },
                  ]} />
                </li>
              );
            })}
          </ul>

          {m.periodes.length > 1 && (
            <section>
              <h2>{m.parMois ? 'Mois par mois' : 'Jour par jour'}</h2>
              <div className={`carte ${rapports.tableau}`}>
                <table>
                  <thead><tr><th>{m.parMois ? 'Mois' : 'Date'}</th><th className={rapports.nombre}>Ventes</th><th className={rapports.nombre}>Coût d&apos;achat</th><th className={rapports.nombre}>Marge</th><th className={rapports.nombre}>Pertes</th><th className={rapports.nombre}>Dépenses</th><th className={rapports.nombre}>Bénéfice net</th></tr></thead>
                  <tbody>
                    {[...m.periodes].reverse().map((p) => (
                      <tr key={p.cle}>
                        <td>{m.parMois ? nomMois(p.cle) : dateFr(p.cle)}</td>
                        <td className={rapports.nombre}>{fcfa(p.ventesFcfa)}</td>
                        <td className={rapports.nombre}>{fcfa(p.coutFcfa)}</td>
                        <td className={rapports.nombre}><strong className={couleur(p.margeFcfa)}>{fcfa(p.margeFcfa)}</strong></td>
                        <td className={rapports.nombre}>{fcfa(p.pertesFcfa)}</td>
                        <td className={rapports.nombre}>{fcfa(p.depensesFcfa)}</td>
                        <td className={rapports.nombre}><strong className={couleur(p.beneficeFcfa)}>{fcfa(p.beneficeFcfa)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="doux" style={{ fontSize: '0.9em' }}>
            La marge obtenue utilise le prix et le coût réels de chaque vente livrée, sans les frais de livraison. Changer un prix ou un coût aujourd&apos;hui ne change pas les ventes déjà faites, sauf celles dont le coût était inconnu.
          </p>
        </>
      )}
    </>
  );
}
