'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import { dateFr, MODES_REGLEMENT } from '@/lib/compte';
import { fcfa } from '@/lib/format';
import { BoutonModifier } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { champMode } from '../champsModifier';

type Depense = {
  id: number;
  jour: string;
  categorie: string;
  montantFcfa: number;
  mode: string;
  beneficiaire: string | null;
  description: string | null;
  enregistrePar: string | null;
};
type Liste = { du: string; au: string; totalFcfa: number; depenses: Depense[] };

const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const ICONES: Record<string, string> = {
  charbon: '🔥',
  electricite: '⚡',
  salaires: '👷',
  transport: '🛵',
  emballages: '📦',
  eau: '💧',
  aliments: '🐄',
  entretien: '🔧',
  loyer: '🏠',
  telephone: '📱',
  autre: '🧾',
};

/** Dépenses de la ferme : charbon, électricité, salaires, transport, emballages… */
export default function Depenses() {
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [du, setDu] = useState(() => `${aujourdhui().slice(0, 7)}-01`);
  const [au, setAu] = useState(aujourdhui);
  const [liste, setListe] = useState<Liste | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState({ jour: aujourdhui(), categorie: 'charbon', montant: '', mode: 'especes', beneficiaire: '', description: '' });

  const charger = useCallback(() => {
    apiGestion<Liste>(`/depenses?du=${du}&au=${au}`).then(setListe).catch((e) => setErreur(e.message));
  }, [du, au]);
  useEffect(charger, [charger]);
  useEffect(() => {
    apiGestion<Record<string, string>>('/depenses/categories').then(setCategories).catch(() => {});
  }, []);

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setMessage(null);
    try {
      await apiGestion('/depenses', {
        method: 'POST',
        body: JSON.stringify({
          jour: f.jour,
          categorie: f.categorie,
          montantFcfa: Number(f.montant),
          mode: f.mode,
          beneficiaire: f.beneficiaire || undefined,
          description: f.description || undefined,
        }),
      });
      setMessage(`Dépense de ${fcfa(Number(f.montant))} enregistrée (${categories[f.categorie] ?? f.categorie}).`);
      setF({ ...f, montant: '', beneficiaire: '', description: '' });
      charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  const parCat = new Map<string, number>();
  for (const d of liste?.depenses ?? []) parCat.set(d.categorie, (parCat.get(d.categorie) ?? 0) + d.montantFcfa);
  const cats = [...parCat.entries()].sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] ?? 1;

  return (
    <>
      <h1>Dépenses</h1>
      <p className="doux">Charbon pour bouillir le lait, courant pour le refroidir, salaires, transport… Tout ce qui sort de la caisse. Le bénéfice net en tient compte.</p>
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: 16 }}>
        <form className="carte" onSubmit={enregistrer} style={{ display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0 }}>Nouvelle dépense</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="radiogroup" aria-label="Catégorie">
            {Object.entries(categories).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={f.categorie === id}
                className={f.categorie === id ? 'bouton' : 'bouton clair'}
                style={{ padding: '6px 10px', minHeight: 36, fontSize: '0.9em' }}
                onClick={() => setF({ ...f, categorie: id })}
              >
                {ICONES[id] ?? '🧾'} {label.split(' (')[0]}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 140px' }}>Montant (FCFA)
              <input inputMode="numeric" required value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value.replace(/\D/g, '') })} placeholder="ex. 5000" />
            </label>
            <label style={{ flex: '1 1 140px' }}>Date
              <input type="date" required value={f.jour} max={aujourdhui()} onChange={(e) => setF({ ...f, jour: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 140px' }}>Payé en
              <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
                {MODES_REGLEMENT.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label style={{ flex: '1 1 160px' }}>À qui (facultatif)
              <input value={f.beneficiaire} onChange={(e) => setF({ ...f, beneficiaire: e.target.value })} placeholder={f.categorie === 'salaires' ? 'Nom de l’employé' : 'ex. vendeur de charbon, EDM'} />
            </label>
          </div>
          <label>Détail (facultatif)
            <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="ex. 2 sacs de charbon, facture de décembre" />
          </label>
          <div><button className="bouton">Enregistrer la dépense</button></div>
        </form>

        <section className="carte">
          <h2 style={{ marginTop: 0 }}>Par catégorie</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: 12 }}>
            <label style={{ flex: '1 1 130px', margin: 0 }}>Du<input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} /></label>
            <label style={{ flex: '1 1 130px', margin: 0 }}>Au<input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} /></label>
          </div>
          <p style={{ margin: '0 0 12px' }}>Total : <strong style={{ fontSize: '1.4em', color: '#b91c1c' }}>{fcfa(liste?.totalFcfa ?? 0)}</strong></p>
          {cats.length === 0 ? <p className="doux">Aucune dépense sur cette période.</p> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {cats.map(([c, m]) => (
                <div key={c}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{ICONES[c] ?? '🧾'} {categories[c]?.split(' (')[0] ?? c}</span>
                    <strong>{fcfa(m)}</strong>
                  </div>
                  <div style={{ height: 8, background: '#fee2e2', borderRadius: 4 }}>
                    <div style={{ width: `${Math.max(3, (m / max) * 100)}%`, height: '100%', background: '#ef4444', borderRadius: 4 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="doux" style={{ marginBottom: 0 }}>Le rapport PDF est dans « Rapports (PDF) » → Dépenses.</p>
        </section>
      </div>

      <section className="carte" style={{ overflowX: 'auto' }}>
        <h2 style={{ marginTop: 0 }}>Détail</h2>
        {liste === null ? <p className="doux">Chargement…</p> : liste.depenses.length === 0 ? <p className="doux">Aucune dépense sur cette période.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Catégorie</th><th>À qui / détail</th><th>Payé en</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {liste.depenses.map((d) => (
                <tr key={d.id}>
                  <td>{dateFr(d.jour)}</td>
                  <td>{ICONES[d.categorie] ?? '🧾'} {categories[d.categorie]?.split(' (')[0] ?? d.categorie}</td>
                  <td>{[d.beneficiaire, d.description].filter(Boolean).join(' · ')}{d.enregistrePar && <><br /><span className="doux">Saisi par {d.enregistrePar}</span></>}</td>
                  <td>{MODES_REGLEMENT.find((m) => m.id === d.mode)?.label ?? d.mode}</td>
                  <td><strong>{fcfa(d.montantFcfa)}</strong></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <BoutonModifier type="depense" id={d.id} libelle={`la dépense du ${dateFr(d.jour)}`} apres={charger} champs={[
                      { nom: 'jour', label: 'Date', genre: 'date', valeur: d.jour },
                      { nom: 'categorie', label: 'Catégorie', genre: 'choix', valeur: d.categorie, options: Object.entries(categories).map(([valeur, label]) => ({ valeur, label })) },
                      { nom: 'montantFcfa', label: 'Montant (FCFA)', genre: 'montant', valeur: d.montantFcfa },
                      champMode(d.mode, 'Payé en'),
                      { nom: 'beneficiaire', label: 'À qui', genre: 'texte', valeur: d.beneficiaire },
                      { nom: 'description', label: 'Détail', genre: 'texte', valeur: d.description },
                    ]} />{' '}
                    <BoutonSupprimer type="depense" id={d.id} libelle={`la dépense de ${fcfa(d.montantFcfa)} du ${dateFr(d.jour)}`} apres={charger} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
