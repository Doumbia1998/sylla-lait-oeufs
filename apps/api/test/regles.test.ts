import { describe, expect, it } from 'vitest';
import { debutDuMois, jourActuel, lendemain } from '../src/commun/dates';
import { coutPerte } from '../src/pertes/pertes';
import { modifSchema } from '../src/produits/produits';
import { AssistantController, AssistantService, Donnees, reponseIntegree } from '../src/assistant/assistant';

describe('dates', () => {
  it('donne le jour à Bamako', () => {
    expect(jourActuel('Africa/Bamako', new Date('2026-12-16T23:30:00Z'))).toBe('2026-12-16');
  });
  it('calcule le lendemain, y compris en fin de mois', () => {
    expect(lendemain('2026-12-31')).toBe('2027-01-01');
  });
  it('donne le début du mois', () => {
    expect(debutDuMois('2026-12-16')).toBe('2026-12-01');
  });
});

describe('coût des pertes', () => {
  it('ramène le coût d’un plateau à l’œuf', () => {
    // plateau de 30 qui coûte 2 400 FCFA → 80 FCFA l'œuf
    expect(coutPerte(2400, 30, 14)).toBe(1120);
  });
  it('compte une bouteille entière', () => {
    expect(coutPerte(200, 1, 3)).toBe(600);
  });
});

describe('modification d’un produit', () => {
  it('ne remet pas à zéro les champs non envoyés', () => {
    expect(modifSchema.parse({ coutFcfa: 200 })).toEqual({ coutFcfa: 200 });
  });
});

describe('assistant (salutation)', () => {
  const service = {
    repondre: async () => ({ reponse: 'Il reste 12 plateaux.', source: 'claude' }),
    resumeDuMatin: async () => ({ reponse: 'Bonjour !', source: 'integree' }),
  } as unknown as AssistantService;
  const c = new AssistantController(service);
  it('commence chaque réponse par « Mme SYLLA MBS ! »', async () => {
    expect((await c.repondre({ question: 'Stock ?' })).reponse).toBe('Mme SYLLA MBS ! Il reste 12 plateaux.');
    expect((await c.resume()).reponse).toBe('Mme SYLLA MBS ! Bonjour !');
  });
});

describe('assistant (réponses intégrées)', () => {
  const d = {
    jour: '2026-12-17',
    ventesDuJourFcfa: 48600,
    commandesDuJour: 37,
    mois: { ventesFcfa: 712000, coutProduitsFcfa: 468000, pertesFcfa: 21500, margeNetteFcfa: 222500, margePourcent: 31 },
    lotsAEcouler: [{ code: 'L1-1216-A', produit: 'Lait frais 500 ml', quantiteRestante: 14, expireLe: new Date(), valeurFcfa: 4200 }],
    venduAujourdhui: [{ produit: 'Lait frais 500 ml', quantite: 62 }],
    oeufsCasses: { cetteSemaine: 14, semainePrecedente: 7 },
  } as unknown as Donnees;

  it('répond sur le lait à écouler', () => {
    expect(reponseIntegree('Quel lait dépasse la date limite ?', d)).toContain('L1-1216-A');
  });
  it('compare les œufs cassés à la semaine dernière', () => {
    expect(reponseIntegree('Combien d’œufs cassés ?', d)).toContain('2,0 fois plus');
  });
  it('donne la marge du mois', () => {
    expect(reponseIntegree('Mes pertes et ma marge ?', d)).toContain('222 500 FCFA');
  });
  it('donne les ventes du jour', () => {
    expect(reponseIntegree('Combien vendu aujourd’hui ?', d)).toContain('48 600 FCFA');
  });
});
