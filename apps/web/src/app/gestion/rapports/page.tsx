'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion, jeton } from '@/lib/api-gestion';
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

/** Rapports avec filtre de dates, affichés à l'écran et téléchargeables en PDF. */
export default function Rapports() {
  const [type, setType] = useState<(typeof RAPPORTS)[number]['id']>('ventes');
  const [du, setDu] = useState(aujourdhui);
  const [au, setAu] = useState(aujourdhui);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pdfEnCours, setPdfEnCours] = useState(false);

  const charger = useCallback(() => {
    setErreur(null);
    apiGestion<Rapport>(`/rapports/${type}?du=${du}&au=${au}`).then(setRapport).catch((e) => setErreur(e.message));
  }, [type, du, au]);
  useEffect(charger, [charger]);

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

  async function telechargerPdf(partager: boolean) {
    setPdfEnCours(true);
    setErreur(null);
    try {
      const r = await fetch(`/api/rapports/${type}/pdf?du=${du}&au=${au}`, { headers: { authorization: `Bearer ${jeton() ?? ''}` } });
      if (!r.ok) throw new Error('Le PDF n’a pas pu être préparé. Réessayez.');
      const blob = await r.blob();
      const nom = `sylla-ferme_${type}_${du}${au !== du ? `_au_${au}` : ''}.pdf`;
      const fichier = new File([blob], nom, { type: 'application/pdf' });
      if (partager && navigator.canShare?.({ files: [fichier] })) {
        await navigator.share({ files: [fichier], title: rapport?.titre ?? 'Rapport Sylla Ferme' });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nom;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') setErreur(e.message);
    } finally {
      setPdfEnCours(false);
    }
  }

  const peutPartager = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <>
      <h1>Rapports</h1>

      <div className={styles.onglets} role="tablist">
        {RAPPORTS.map((r) => (
          <button key={r.id} role="tab" aria-selected={type === r.id} onClick={() => setType(r.id)}>
            <strong>{r.label}</strong>
            <span>{r.aide}</span>
          </button>
        ))}
      </div>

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
          <button className="bouton" onClick={() => telechargerPdf(false)} disabled={pdfEnCours || !rapport}>
            {pdfEnCours ? 'Préparation…' : '⬇ Télécharger le PDF'}
          </button>
          {peutPartager && (
            <button className="bouton clair" onClick={() => telechargerPdf(true)} disabled={pdfEnCours || !rapport}>
              Partager (WhatsApp…)
            </button>
          )}
        </div>
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      {rapport && (
        <>
          <p className="doux" style={{ margin: '4px 0 12px' }}>
            {rapport.titre} · {rapport.du === rapport.au ? `journée du ${dateFr(rapport.du)}` : `du ${dateFr(rapport.du)} au ${dateFr(rapport.au)}`}
          </p>
          <div className={styles.chiffres}>
            {rapport.resume.map((k) => (
              <div key={k.libelle} className={`${styles.chiffre} ${k.accent ? styles[k.accent] : ''}`}>
                <span>{k.libelle}</span>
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
