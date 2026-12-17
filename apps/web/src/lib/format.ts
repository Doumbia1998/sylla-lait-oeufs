export function fcfa(n: number | null | undefined): string {
  if (n == null) return 'Prix sur demande';
  return `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
}

/** 76112233 → 76 11 22 33 */
export function telephone(t: string): string {
  const n = t.replace(/^\+223/, '');
  return /^\d{8}$/.test(n) ? n.replace(/(\d{2})(?=\d)/g, '$1 ') : t;
}
