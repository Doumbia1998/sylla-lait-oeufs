// Un rapport = un document simple, affiché tel quel dans l'application et exporté en PDF.

export type TypeColonne = 'texte' | 'fcfa' | 'nombre' | 'date';
export type Cellule = string | number | null;
export type Section = {
  titre: string;
  colonnes: { titre: string; type: TypeColonne }[];
  lignes: Cellule[][];
  total?: Cellule[];
  vide?: string;
};
export type Rapport = {
  titre: string;
  du: string;
  au: string;
  resume: { libelle: string; valeur: number; type: 'fcfa' | 'nombre'; accent?: 'rouge' | 'vert' }[];
  sections: Section[];
  note?: string;
};

export const dateFr = (j: string) => j.split('-').reverse().join('/');
export const fcfaTexte = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
export const somme = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
