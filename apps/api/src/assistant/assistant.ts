import { Body, Controller, Inject, Injectable, Logger, Post, UseGuards } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { Config } from '../config';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { commandes, lignesCommande, pertes, produits } from '../db/schema';
import { TableauDeBordService } from '../tableau-de-bord/tableau-de-bord';
import { jourEffectifEntre } from '../commandes/jour-effectif';

const questionSchema = z.object({ question: z.string().trim().min(1).max(500) });

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

/** Chiffres utiles à l'assistant, lus dans la base au moment de la question. */
export type Donnees = Awaited<ReturnType<AssistantService['donnees']>>;

const CONSIGNES = `Tu es l'assistant de gestion de Sylla Ferme (lait frais, fenê et œufs, à Bamako).
Tu réponds à l'administrateur, en français simple, en 1 à 4 phrases courtes, comme dans une messagerie.
Tes réponses peuvent être lues à voix haute : pas de tableaux, pas de markdown, écris les montants en FCFA.
Tu t'appuies uniquement sur les chiffres fournis. Si un chiffre manque, dis-le simplement.
Tu peux donner un conseil court et concret (promotion, vente aux boutiques, vérifier une tournée).`;

/**
 * Réponses intégrées, utilisées quand aucune clé Claude n'est configurée
 * (ou si Claude ne répond pas). Elles couvrent les questions les plus courantes.
 */
export function reponseIntegree(question: string, d: Donnees): string {
  const q = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (/(ecoul|expir|perim|date limite|lot)/.test(q)) {
    if (d.lotsAEcouler.length === 0) return 'Aucun lot n’expire dans les 12 prochaines heures. Tout va bien.';
    const liste = d.lotsAEcouler.map((l) => `${l.quantiteRestante} × ${l.produit} (lot ${l.code})`).join(', ');
    const valeur = d.lotsAEcouler.reduce((s, l) => s + l.valeurFcfa, 0);
    return `${d.lotsAEcouler.length} lot${d.lotsAEcouler.length > 1 ? 's' : ''} à écouler dans les 12 heures : ${liste}. Environ ${fcfa(valeur)} en jeu. Conseil : une promotion ou une vente aux boutiques avant ce soir.`;
  }
  if (/(oeuf|casse)/.test(q)) {
    const { cetteSemaine, semainePrecedente } = d.oeufsCasses;
    let tendance = '';
    if (semainePrecedente > 0) {
      const r = cetteSemaine / semainePrecedente;
      tendance = r >= 1.5 ? ` C’est ${r.toFixed(1).replace('.', ',')} fois plus que la semaine dernière.` : r <= 0.7 ? ' C’est moins que la semaine dernière.' : ' C’est proche de la semaine dernière.';
    }
    return `${cetteSemaine} œuf${cetteSemaine > 1 ? 's' : ''} cassé${cetteSemaine > 1 ? 's' : ''} sur les 7 derniers jours.${tendance}`;
  }
  if (/(perte|marge|benefice|mois)/.test(q)) {
    const m = d.mois;
    if (m.ventesFcfa > 0 && m.coutProduitsFcfa === 0) {
      return `Ce mois-ci : ventes livrées ${fcfa(m.ventesFcfa)}, pertes ${fcfa(m.pertesFcfa)}. Je ne connais pas encore le prix d’achat du lait et des œufs vendus, donc je ne peux pas calculer la vraie marge. Indiquez le prix d’achat quand vous enregistrez les collectes dans « Stock et lots ».`;
    }
    return `Ce mois-ci : ventes livrées ${fcfa(m.ventesFcfa)}, coût des produits ${fcfa(m.coutProduitsFcfa)}, pertes ${fcfa(m.pertesFcfa)}. Marge nette : ${fcfa(m.margeNetteFcfa)}, soit ${m.margePourcent} % des ventes.`;
  }
  if (/(vend|vente|commande|aujourd|jour|chiffre)/.test(q)) {
    const detail = d.venduAujourdhui.map((v) => `${v.quantite} × ${v.produit}`).join(', ');
    return `Aujourd’hui : ${fcfa(d.ventesDuJourFcfa)} de ventes, ${d.commandesDuJour} commande${d.commandesDuJour > 1 ? 's' : ''}.${detail ? ` Détail : ${detail}.` : ''}`;
  }
  return 'Je peux vous répondre sur les ventes du jour, le lait à écouler, les œufs cassés, les pertes et la marge du mois. Posez votre question avec un de ces mots.';
}

@Injectable()
export class AssistantService {
  private readonly log = new Logger('Assistant');
  private readonly claude: Anthropic | null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(TableauDeBordService) private readonly tableau: TableauDeBordService,
  ) {
    this.claude = config.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }) : null;
  }

  async donnees() {
    const resume = await this.tableau.resume();
    const jour = resume.jour;

    const venduAujourdhui = await this.db
      .select({
        produit: sql<string>`${produits.nom} || ' ' || ${produits.format}`,
        quantite: sql<number>`sum(${lignesCommande.quantite})::int`,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .where(and(jourEffectifEntre(this.config.TZ_ENTREPRISE, jour, jour), ne(commandes.statut, 'annulee')))
      .groupBy(produits.id);

    const maintenant = Date.now();
    const il7j = new Date(maintenant - 7 * 86400_000);
    const il14j = new Date(maintenant - 14 * 86400_000);
    const casses = async (depuis: Date, jusqua: Date) => {
      const [r] = await this.db
        .select({ n: sql<number>`coalesce(sum(${pertes.quantite}), 0)::int` })
        .from(pertes)
        .innerJoin(produits, eq(produits.id, pertes.produitId))
        .where(and(eq(produits.categorie, 'oeufs'), eq(pertes.raison, 'casse'), gte(pertes.creeLe, depuis), lt(pertes.creeLe, jusqua)));
      return r.n;
    };

    return {
      ...resume,
      venduAujourdhui,
      oeufsCasses: {
        cetteSemaine: await casses(il7j, new Date(maintenant + 1000)),
        semainePrecedente: await casses(il14j, il7j),
      },
    };
  }

  async repondre(question: string): Promise<{ reponse: string; source: 'claude' | 'integree' }> {
    const d = await this.donnees();
    if (!this.claude) return { reponse: reponseIntegree(question, d), source: 'integree' };

    try {
      const r = await this.claude.beta.messages.create({
        model: this.config.ASSISTANT_MODELE,
        max_tokens: 2000,
        output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: CONSIGNES,
        messages: [
          {
            role: 'user',
            content: `Chiffres du logiciel (JSON, montants en FCFA) :\n${JSON.stringify(d)}\n\nQuestion : ${question}`,
          },
        ],
      });
      if (r.stop_reason === 'refusal') throw new Error('refus');
      const texte = r.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      if (!texte) throw new Error('réponse vide');
      return { reponse: texte, source: 'claude' };
    } catch (e) {
      // Si Claude ne répond pas, l'administrateur a quand même une réponse.
      this.log.warn(`Claude indisponible, réponse intégrée : ${e instanceof Error ? e.message : e}`);
      return { reponse: reponseIntegree(question, d), source: 'integree' };
    }
  }
}

@Controller('assistant')
@UseGuards(ConnecteGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Post()
  repondre(@Body(new ZodPipe(questionSchema)) body: z.infer<typeof questionSchema>) {
    return this.service.repondre(body.question);
  }
}
