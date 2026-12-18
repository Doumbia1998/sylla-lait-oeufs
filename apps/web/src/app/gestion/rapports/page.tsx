'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, jeton, utilisateurConnecte } from '@/lib/api-gestion';
import { useMiseAJourAuto } from '../Cloche';
import { ApercuPdf } from '@/components/ApercuPdf';
import { fcfa } from '@/lib/format';
import styles from './rapports.module.css';

type TypeColonne = 'texte' | 'fcfa' | 'nombre' | 'date' | 'pourcent';
type Cellule = string | number | null;
type Rapport = {
  titre: string;
  du: string;
  au: string;
  resume: { libelle: string; valeur: number; type: 'fcfa' | 'nombre' | 'pourcent'; accent?: 'rouge' | 'vert' }[];
  sections: { titre: string; colonnes: { titre: string; type: TypeColonne }[]; lignes: Cellule[][]; total?: Cellule[]; vide?: string }[];
  note?: string;
};

const RAPPORTS = [
  { id: 'ventes', label: 'Ventes', aide: 'Ventes par jour et par produit' },
  { id: 'reglements', label: 'Règlements', aide: 'Argent reçu par jour et par mode' },
  { id: 'impayes', label: 'Impayés', aide: 'Global, du jour, du mois, de l’année, par client' },
  { id: 'livreurs', label: 'Livreurs', aide: 'Encaissé, versé et reste à verser' },
  { id: 'marges', label: 'Marges', aide: 'Bénéfice par produit et par jour' },
  { id: 'clients', label: 'Clients potentiels', aide: 'Meilleurs, nouveaux, à relancer' },
  { id: 'depenses', label: 'Dépenses', aide: 'Charbon, courant, salaires… par catégorie' },
  { id: 'stock', label: 'Stock', aide: 'Stock restant par produit, lots qui expirent' },
] as const;

const dateFr = (j: string) => j.split('-').reverse().join('/');
const pourcent = (n: number) => `${n.toLocaleString('fr-FR')}\u00a0%`;
const estNombre = (t: TypeColonne) => t === 'fcfa' || t === 'nombre' || t === 'pourcent';
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());

function cellule(v: Cellule, t: TypeColonne) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return t === 'fcfa' ? fcfa(v) : t === 'pourcent' ? pourcent(v) : v.toLocaleString('fr-FR');
  if (t === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return dateFr(v);
  return v;
}

function Icone({ type }: { type: 'fcfa' | 'nombre' | 'pourcent' }) {
  const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (type === 'pourcent')
    return (
      <svg {...p}>
        <line x1="19" y1="5" x2="5" y2="19" />
        <circle cx="6.5" cy="6.5" r="2.5" />
        <circle cx="17.5" cy="17.5" r="2.5" />
      </svg>
    );
  if (type === 'nombre')
    return (
      <svg {...p}>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    );
  return (
    <svg {...p}>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 12h.01M18 12h.01" />
    </svg>
  );
}

/** Rapports avec filtre de dates, affichés à l'écran et téléchargeables en PDF. */
export default function Rapports() {
  const [livreur, setLivreur] = useState<boolean | null>(null);
  useEffect(() => setLivreur(utilisateurConnecte()?.role === 'livreur'), []);
  const [type, setType] = useState<(typeof RAPPORTS)[number]['id']>('ventes');
  // Un livreur ne voit que son propre rapport.
  const chemin = livreur ? '/mon-rapport' : `/rapports/${type}`;
  const [du, setDu] = useState(aujourdhui);
  const [au, setAu] = useState(aujourdhui);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pdfEnCours, setPdfEnCours] = useState<false | 'apercu' | 'telecharger' | 'partager'>(false);
  const [apercu, setApercu] = useState<Blob | null>(null);
  const nomFichier = `sylla-ferme_${livreur ? 'mon-rapport' : type}_${du}${au !== du ? `_au_${au}` : ''}.pdf`;

  const charger = useCallback(() => {
    if (livreur === null) return;
    setErreur(null);
    apiGestion<Rapport>(`${chemin}?du=${du}&au=${au}`).then(setRapport).catch((e) => setErreur(e.message));
  }, [livreur, chemin, du, au]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  function raccourci(p: 'jour' | 'hier' | 'semaine' | 'mois' | 'annee') {
    const j = aujourdhui();
    const d = new Date(`${j}T12:00:00Z`);
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    if (p === 'jour') return (setDu(j), setAu(j));
    if (p === 'hier') {
      d.setUTCDate(d.getUTCDate() - 1);
      return (setDu(iso(d)), setAu(iso(d)));
    }
    if (p === 'semaine') {
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return (setDu(iso(d)), setAu(j));
    }
    if (p === 'mois') return (setDu(`${j.slice(0, 7)}-01`), setAu(j));
    setDu(`${j.slice(0, 4)}-01-01`);
    setAu(j);
  }

  async function chargerPdf() {
    const r = await fetch(`/api${chemin}/pdf?du=${du}&au=${au}`, { headers: { authorization: `Bearer ${jeton() ?? ''}` } });
    if (!r.ok) throw new Error('Le PDF n’a pas pu être préparé. Réessayez.');
    return r.blob();
  }

  function enregistrer(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nomFichier;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function partager(blob: Blob) {
    const fichier = new File([blob], nomFichier, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [fichier] })) await navigator.share({ files: [fichier], title: rapport?.titre ?? 'Rapport Sylla Ferme' });
    else enregistrer(blob);
  }

  async function actionPdf(action: 'apercu' | 'telecharger' | 'partager', deja?: Blob) {
    setPdfEnCours(action);
    setErreur(null);
    try {
      const blob = deja ?? (await chargerPdf());
      if (action === 'apercu') setApercu(blob);
      else if (action === 'partager') await partager(blob);
      else enregistrer(blob);
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') setErreur(e.message);
    } finally {
      setPdfEnCours(false);
    }
  }

  const peutPartager = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <>
      <h1>{livreur ? 'Mon rapport' : 'Rapports'}</h1>

      {livreur ? <p className="doux">Vos livraisons, l&apos;argent encaissé, les frais de livraison et ce que vous avez remis à la ferme.</p> : <div className={styles.onglets} role="tablist">
        {RAPPORTS.map((r) => (
          <button key={r.id} role="tab" aria-selected={type === r.id} onClick={() => setType(r.id)}>
            <strong>{r.label}</strong>
            <span>{r.aide}</span>
          </button>
        ))}
      </div>}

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
          <button onClick={() => raccourci('jour')}>Aujourd&apos;hui</button>
          <button onClick={() => raccourci('hier')}>Hier</button>
          <button onClick={() => raccourci('semaine')}>Cette semaine</button>
          <button onClick={() => raccourci('mois')}>Ce mois</button>
          <button onClick={() => raccourci('annee')}>Cette année</button>
        </div>
        <div className={styles.actions}>
          <button className="bouton" onClick={() => actionPdf('apercu')} disabled={!!pdfEnCours || !rapport}>
            {pdfEnCours === 'apercu' ? 'Préparation…' : '👁 Aperçu du PDF'}
          </button>
          <button className="bouton clair" onClick={() => actionPdf('telecharger')} disabled={!!pdfEnCours || !rapport}>
            {pdfEnCours === 'telecharger' ? 'Préparation…' : '⬇ Télécharger'}
          </button>
          {peutPartager && (
            <button className="bouton clair" onClick={() => actionPdf('partager')} disabled={!!pdfEnCours || !rapport}>
              Partager (WhatsApp…)
            </button>
          )}
        </div>
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {apercu && rapport && (
        <ApercuPdf
          pdf={apercu}
          titre={`${rapport.titre} · ${rapport.du === rapport.au ? dateFr(rapport.du) : `${dateFr(rapport.du)} au ${dateFr(rapport.au)}`}`}
          onFermer={() => setApercu(null)}
          onTelecharger={() => enregistrer(apercu)}
          onPartager={peutPartager ? () => actionPdf('partager', apercu) : undefined}
        />
      )}

      {rapport && (
        <>
          <p className="doux" style={{ margin: '4px 0 12px' }}>
            {rapport.titre} · {rapport.du === rapport.au ? `journée du ${dateFr(rapport.du)}` : `du ${dateFr(rapport.du)} au ${dateFr(rapport.au)}`}
          </p>
          <div className={styles.chiffres}>
            {rapport.resume.map((k, i) => (
              <div key={k.libelle} className={`${styles.chiffre} ${i === 0 ? styles.principal : ''} ${k.accent ? styles[k.accent] : ''}`}>
                <span className={styles.icone} aria-hidden="true"><Icone type={k.type} /></span>
                <span className={styles.libelle}>{k.libelle}</span>
                <strong>{k.type === 'fcfa' ? fcfa(k.valeur) : k.type === 'pourcent' ? pourcent(k.valeur) : k.valeur.toLocaleString('fr-FR')}</strong>
              </div>
            ))}
          </div>

          {rapport.sections.map((s) => (
            <section key={s.titre} className={styles.section}>
              <h2>{s.titre}</h2>
              {s.lignes.length === 0 ? (
                <p className="doux carte">{s.vide ?? 'Rien à afficher.'}</p>
              ) : (
                <div className={`carte ${styles.tableau}`}>
                  <table>
                    <thead>
                      <tr>{s.colonnes.map((c) => <th key={c.titre} className={estNombre(c.type) ? styles.nombre : ''}>{c.titre}</th>)}</tr>
                    </thead>
                    <tbody>
                      {s.lignes.map((l, i) => (
                        <tr key={i}>
                          {l.map((v, j) => (
                            <td key={j} className={estNombre(s.colonnes[j].type) ? styles.nombre : ''}>
                              {cellule(v, s.colonnes[j].type)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {s.total && (
                        <tr className={styles.total}>
                          {s.total.map((v, j) => (
                            <td key={j} className={j > 0 && (estNombre(s.colonnes[j].type)) ? styles.nombre : ''}>
                              {j === 0 ? v : cellule(v, s.colonnes[j].type)}
                            </td>
                          ))}
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          {rapport.note && <p className="doux" style={{ fontSize: '0.9em' }}>{rapport.note}</p>}
        </>
      )}
    </>
  );
}
