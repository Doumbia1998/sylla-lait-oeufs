export function fcfa(n: number | null | undefined): string {
  if (n == null) return '[PRIX]';
  return `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
}
