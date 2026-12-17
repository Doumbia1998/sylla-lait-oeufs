'use client';

const CLE = 'jeton-portail';

export const jetonPortail = () => (typeof window === 'undefined' ? null : localStorage.getItem(CLE));
export const enregistrerJetonPortail = (j: string) => localStorage.setItem(CLE, j);
export function quitterPortail() {
  localStorage.removeItem(CLE);
  window.location.href = '/portail/connexion';
}

/** Appel à l'API du portail grand client. Renvoie vers la connexion si la session a expiré. */
export async function apiPortail<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`/api/portail${chemin}`, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jetonPortail() ?? ''}`, ...(init.headers ?? {}) },
  });
  if (r.status === 401) {
    quitterPortail();
    throw new Error('Session expirée');
  }
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corps.message ?? `Erreur ${r.status}`);
  return corps as T;
}
