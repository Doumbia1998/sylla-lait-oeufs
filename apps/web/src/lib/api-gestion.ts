'use client';

const CLE = 'jeton-gestion';

export function jeton(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem(CLE);
}
export function enregistrerJeton(j: string) {
  localStorage.setItem(CLE, j);
}
export type Utilisateur = { id: number; nom: string; role: 'admin' | 'employe' | 'livreur' };

/** Personne connectée, lue dans le jeton (sans appel au serveur). */
export function utilisateurConnecte(): Utilisateur | null {
  const j = jeton();
  if (!j) return null;
  try {
    const charge = j.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(decodeURIComponent(escape(atob(charge)))) as { sub?: number; nom?: string; role?: string };
    if (p.role !== 'admin' && p.role !== 'employe' && p.role !== 'livreur') return null;
    return { id: p.sub ?? 0, nom: p.nom ?? 'Administrateur', role: p.role };
  } catch {
    return null;
  }
}

export function deconnecter() {
  localStorage.removeItem(CLE);
  window.location.href = '/gestion/connexion';
}

/** Appel à l'API de gestion avec le jeton. Renvoie vers la connexion si la session a expiré. */
export async function apiGestion<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`/api${chemin}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${jeton() ?? ''}`,
      ...(init.headers ?? {}),
    },
  });
  if (r.status === 401) {
    deconnecter();
    throw new Error('Session expirée');
  }
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corps.message ?? `Erreur ${r.status}`);
  return corps as T;
}
