'use client';

const CLE = 'jeton-gestion';

export function jeton(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem(CLE);
}
export function enregistrerJeton(j: string) {
  localStorage.setItem(CLE, j);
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
