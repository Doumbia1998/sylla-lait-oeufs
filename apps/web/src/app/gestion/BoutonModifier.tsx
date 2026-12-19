'use client';

import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';

type Base = { nom: string; label: string; aide?: string };
export type LigneModifiable = { id: number; libelle: string; quantite: number; prixUnitaireFcfa: number };
export type Option = { valeur: string | number | null; label: string };

/** Un champ du formulaire « Modifier ». */
export type Champ =
  | (Base & { genre: 'texte' | 'long' | 'tel'; valeur: string | null | undefined; requis?: boolean })
  | (Base & { genre: 'montant' | 'nombre'; valeur: number | null | undefined; /** Laisser vide = pas de valeur (null). */ facultatif?: boolean })
  | (Base & { genre: 'date'; valeur: string })
  | (Base & { genre: 'dateheure'; valeur: string })
  | (Base & { genre: 'choix'; valeur: string | number | null | undefined; options: Option[] })
  | (Base & { genre: 'case'; valeur: boolean })
  | (Base & { genre: 'lignes'; valeur: LigneModifiable[]; quantitesBloquees?: boolean });

type Props = {
  /** Type d'élément pour l'API : commande, reglement, client, livreur… (comme pour Supprimer). */
  type: string;
  id: number;
  /** Ce qui est modifié, pour le titre : « la dépense du 19/12/2026 ». */
  libelle: string;
  champs: Champ[];
  /** Appelé après l'enregistrement (pour recharger la liste). */
  apres?: () => void;
  petit?: boolean;
};

type Valeur = string | boolean | LigneModifiable[];

const deux = (n: number) => String(n).padStart(2, '0');
/** ISO → valeur d'un champ date et heure (heure du téléphone). */
function versDateHeure(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}T${deux(d.getHours())}:${deux(d.getMinutes())}`;
}

function enTexte(c: Champ): Valeur {
  switch (c.genre) {
    case 'case':
      return c.valeur;
    case 'lignes':
      return c.valeur.map((l) => ({ ...l }));
    case 'dateheure':
      return versDateHeure(c.valeur);
    default:
      return c.valeur == null ? '' : String(c.valeur);
  }
}

/** Valeur à envoyer à l'API, ou une erreur à afficher. */
function versApi(c: Champ, v: Valeur): { ok: true; valeur: unknown } | { ok: false; erreur: string } {
  switch (c.genre) {
    case 'case':
      return { ok: true, valeur: v as boolean };
    case 'lignes':
      return { ok: true, valeur: (v as LigneModifiable[]).map(({ id, quantite, prixUnitaireFcfa }) => ({ id, quantite, prixUnitaireFcfa })) };
    case 'montant':
    case 'nombre': {
      const t = (v as string).replace(/\s/g, '');
      if (!t) return c.facultatif ? { ok: true, valeur: null } : { ok: false, erreur: `${c.label} : obligatoire.` };
      const n = Number(t);
      if (!Number.isInteger(n) || (c.genre === 'montant' && n < 0)) return { ok: false, erreur: `${c.label} : nombre entier attendu.` };
      return { ok: true, valeur: n };
    }
    case 'choix': {
      const o = c.options.find((x) => String(x.valeur ?? '') === v);
      return { ok: true, valeur: o ? o.valeur : null };
    }
    case 'dateheure': {
      const d = new Date(v as string);
      if (Number.isNaN(d.getTime())) return { ok: false, erreur: `${c.label} : date et heure attendues.` };
      return { ok: true, valeur: d.toISOString() };
    }
    case 'date':
      if (!v) return { ok: false, erreur: `${c.label} : date obligatoire.` };
      return { ok: true, valeur: v };
    default: {
      const t = (v as string).trim();
      if (!t && c.requis) return { ok: false, erreur: `${c.label} : obligatoire.` };
      return { ok: true, valeur: t };
    }
  }
}

const memeValeur = (a: Valeur, b: Valeur) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Bouton « Modifier » visible seulement par l'administrateur, à côté de « Supprimer ».
 * Ouvre une fenêtre avec les champs déjà remplis ; seuls les champs changés sont envoyés.
 */
export function BoutonModifier({ type, id, libelle, champs, apres, petit = true }: Props) {
  const [admin, setAdmin] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [valeurs, setValeurs] = useState<Record<string, Valeur>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [ouvert]);
  if (!admin) return null;

  function ouvrir() {
    setValeurs(Object.fromEntries(champs.map((c) => [c.nom, enTexte(c)])));
    setErreur(null);
    setOuvert(true);
  }

  const changer = (nom: string, v: Valeur) => setValeurs((x) => ({ ...x, [nom]: v }));

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    // La fenêtre est rendue ailleurs dans la page, mais React fait remonter l'événement au formulaire de la ligne.
    e.stopPropagation();
    const corps: Record<string, unknown> = {};
    for (const c of champs) {
      if (memeValeur(valeurs[c.nom], enTexte(c))) continue;
      const r = versApi(c, valeurs[c.nom]);
      if (!r.ok) {
        setErreur(r.erreur);
        return;
      }
      corps[c.nom] = r.valeur;
    }
    if (!Object.keys(corps).length) {
      setOuvert(false);
      return;
    }
    setEnCours(true);
    setErreur(null);
    try {
      await apiGestion(`/modifications/${type}/${id}`, { method: 'PATCH', body: JSON.stringify(corps) });
      setOuvert(false);
      apres?.();
      window.dispatchEvent(new Event('sylla:maj'));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'La modification a échoué. Vérifiez la connexion et réessayez.');
    } finally {
      setEnCours(false);
    }
  }

  function champ(c: Champ) {
    const v = valeurs[c.nom];
    const aide = c.aide ? <span className="doux" style={{ fontWeight: 400, fontSize: '0.85em' }}>{c.aide}</span> : null;
    switch (c.genre) {
      case 'case':
        return (
          <label key={c.nom} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" checked={v as boolean} onChange={(e) => changer(c.nom, e.target.checked)} style={{ width: 'auto', minHeight: 0 }} />
            {c.label}
          </label>
        );
      case 'lignes': {
        const lignes = v as LigneModifiable[];
        const maj = (i: number, p: Partial<LigneModifiable>) => changer(c.nom, lignes.map((l, j) => (j === i ? { ...l, ...p } : l)));
        return (
          <fieldset key={c.nom} style={{ border: '1px solid var(--bord)', borderRadius: 10, padding: 10, margin: 0, display: 'grid', gap: 8 }}>
            <legend style={{ fontWeight: 600, padding: '0 4px' }}>{c.label}</legend>
            {aide}
            {lignes.map((l, i) => (
              <div key={l.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 80px 110px', gap: 8, alignItems: 'end' }}>
                <span style={{ paddingBottom: 10 }}>{l.libelle}</span>
                <label style={{ fontSize: '0.85em' }}>
                  Quantité
                  <input inputMode="numeric" value={l.quantite} disabled={c.quantitesBloquees}
                    onChange={(e) => maj(i, { quantite: Number(e.target.value.replace(/\D/g, '') || 0) })} />
                </label>
                <label style={{ fontSize: '0.85em' }}>
                  Prix (FCFA)
                  <input inputMode="numeric" value={l.prixUnitaireFcfa}
                    onChange={(e) => maj(i, { prixUnitaireFcfa: Number(e.target.value.replace(/\D/g, '') || 0) })} />
                </label>
              </div>
            ))}
            <strong>Total : {lignes.reduce((s, l) => s + l.quantite * l.prixUnitaireFcfa, 0).toLocaleString('fr-FR')} FCFA</strong>
          </fieldset>
        );
      }
      case 'choix':
        return (
          <label key={c.nom}>
            {c.label} {aide}
            <select value={v as string} onChange={(e) => changer(c.nom, e.target.value)}>
              {c.options.map((o) => (
                <option key={String(o.valeur ?? '')} value={String(o.valeur ?? '')}>{o.label}</option>
              ))}
            </select>
          </label>
        );
      case 'long':
        return (
          <label key={c.nom}>
            {c.label} {aide}
            <textarea rows={2} value={v as string} onChange={(e) => changer(c.nom, e.target.value)} />
          </label>
        );
      default: {
        const type = c.genre === 'date' ? 'date' : c.genre === 'dateheure' ? 'datetime-local' : c.genre === 'tel' ? 'tel' : 'text';
        const nombre = c.genre === 'montant' || c.genre === 'nombre';
        return (
          <label key={c.nom}>
            {c.label} {aide}
            <input
              type={type}
              inputMode={nombre ? 'numeric' : undefined}
              value={v as string}
              onChange={(e) => changer(c.nom, nombre ? e.target.value.replace(c.genre === 'nombre' ? /[^\d-]/g : /\D/g, '') : e.target.value)}
            />
          </label>
        );
      }
    }
  }

  return (
    <>
      <button
        type="button"
        className="bouton-modifier"
        style={petit ? { padding: '4px 10px', minHeight: 32 } : undefined}
        onClick={ouvrir}
        title={`Modifier ${libelle}`}
      >
        ✏️ Modifier
      </button>
      {ouvert && (
        createPortal(
        <div
          className="fenetre-fond"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setOuvert(false);
          }}
        >
          <form className="fenetre carte" role="dialog" aria-modal="true" aria-label={`Modifier ${libelle}`} onSubmit={enregistrer}>
            <h2 style={{ margin: 0 }}>Modifier {libelle}</h2>
            {champs.map(champ)}
            {erreur && <p className="erreur" role="alert" style={{ margin: 0 }}>{erreur}</p>}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="bouton clair" onClick={() => setOuvert(false)}>Annuler</button>
              <button className="bouton vert" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </form>
        </div>,
        document.body,
        )
      )}
    </>
  );
}
