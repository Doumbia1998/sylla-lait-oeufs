'use client';

import { useState } from 'react';
import { jeton } from '@/lib/api-gestion';
import { ApercuPdf } from '@/components/ApercuPdf';
import { fcfa } from '@/lib/format';
import styles from './rapports.module.css';

export type TypeColonne = 'texte' | 'fcfa' | 'nombre' | 'date' | 'pourcent';
export type Cellule = string | number | null;
export type Rapport = {
  titre: string;
  du: string;
  au: string;
  resume: { libelle: string; valeur: number; type: 'fcfa' | 'nombre' | 'pourcent'; accent?: 'rouge' | 'vert' }[];
  sections: { titre: string; colonnes: { titre: string; type: TypeColonne }[]; lignes: Cellule[][]; total?: Cellule[]; vide?: string }[];
  note?: string;
};

export const dateFr = (j: string) => j.split('-').reverse().join('/');
const pourcent = (n: number) => `${n.toLocaleString('fr-FR')}\u00a0%`;
const estNombre = (t: TypeColonne) => t === 'fcfa' || t === 'nombre' || t === 'pourcent';
export const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());

/** Dates du… au… d'un raccourci (aujourd'hui, hier, cette semaine, ce mois, cette année). */
export function periodeRaccourci(p: 'jour' | 'hier' | 'semaine' | 'mois' | 'annee'): [string, string] {
  const j = aujourdhui();
  const d = new Date(`${j}T12:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (p === 'jour') return [j, j];
  if (p === 'hier') {
    d.setUTCDate(d.getUTCDate() - 1);
    return [iso(d), iso(d)];
  }
  if (p === 'semaine') {
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return [iso(d), j];
  }
  if (p === 'mois') return [`${j.slice(0, 7)}-01`, j];
  return [`${j.slice(0, 4)}-01-01`, j];
}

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

/** Boutons Aperçu / Télécharger / Partager du PDF d'un rapport, et la fenêtre d'aperçu. */
export function BoutonsPdf({ chemin, du, au, nomFichier, rapport, onErreur }: { chemin: string; du: string; au: string; nomFichier: string; rapport: Rapport | null; onErreur: (m: string | null) => void }) {
  const [pdfEnCours, setPdfEnCours] = useState<false | 'apercu' | 'telecharger' | 'partager'>(false);
  const [apercu, setApercu] = useState<Blob | null>(null);
  const peutPartager = typeof navigator !== 'undefined' && 'share' in navigator;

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
    onErreur(null);
    try {
      const blob = deja ?? (await chargerPdf());
      if (action === 'apercu') setApercu(blob);
      else if (action === 'partager') await partager(blob);
      else enregistrer(blob);
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') onErreur(e.message);
    } finally {
      setPdfEnCours(false);
    }
  }

  return (
    <>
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
      {apercu && rapport && (
        <ApercuPdf
          pdf={apercu}
          titre={`${rapport.titre} · ${rapport.du === rapport.au ? dateFr(rapport.du) : `${dateFr(rapport.du)} au ${dateFr(rapport.au)}`}`}
          onFermer={() => setApercu(null)}
          onTelecharger={() => enregistrer(apercu)}
          onPartager={peutPartager ? () => actionPdf('partager', apercu) : undefined}
        />
      )}
    </>
  );
}

/** Chiffres clés, tableaux et note d'un rapport. */
export function VueRapport({ rapport }: { rapport: Rapport }) {
  return (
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
                        <td key={j} className={j > 0 && estNombre(s.colonnes[j].type) ? styles.nombre : ''}>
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
  );
}
