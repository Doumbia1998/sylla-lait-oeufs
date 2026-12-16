/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'entreprise. */
export function jourActuel(tz = 'Africa/Bamako', maintenant = new Date()): string {
  // en-CA donne le format AAAA-MM-JJ
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(maintenant);
}

/** Lendemain d'une date AAAA-MM-JJ. */
export function lendemain(jour: string): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Premier jour du mois d'une date AAAA-MM-JJ. */
export function debutDuMois(jour: string): string {
  return `${jour.slice(0, 7)}-01`;
}
