import { Controller, Get, Inject, Injectable, UseGuards } from '@nestjs/common';
import { and, eq, gte, ne, sql } from 'drizzle-orm';
import { ConnecteGuard } from '../auth/auth';
import { Config } from '../config';
import { debutDuMois, jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { DB, Db } from '../db/client';
import { commandes, depenses, lignesCommande, pertes } from '../db/schema';
import { StockService } from '../stock/stock';
import { jourEffectifEntre } from '../commandes/jour-effectif';

@Injectable()
export class TableauDeBordService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(StockService) private readonly stock: StockService,
  ) {}

  async resume() {
    const jour = jourActuel(this.config.TZ_ENTREPRISE);
    const mois = debutDuMois(jour);

    const [duJour] = await this.db
      .select({
        ventes: sql<number>`coalesce(sum(${commandes.totalFcfa}), 0)::int`,
        nombre: sql<number>`count(*)::int`,
      })
      .from(commandes)
      // Une commande compte le jour où elle est livrée (ou le jour prévu si elle ne l'est pas encore).
      .where(and(jourEffectifEntre(this.config.TZ_ENTREPRISE, jour, jour), ne(commandes.statut, 'annulee')));

    // Marge du mois : commandes livrées − coût des produits − pertes.
    const [ventesMois] = await this.db
      .select({
        ventes: sql<number>`coalesce(sum(${lignesCommande.quantite} * ${lignesCommande.prixUnitaireFcfa}), 0)::int`,
        cout: sql<number>`coalesce(sum(${lignesCommande.quantite} * ${lignesCommande.coutUnitaireFcfa}), 0)::int`,
      })
      .from(lignesCommande)
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .where(and(eq(commandes.statut, 'livree'), jourEffectifEntre(this.config.TZ_ENTREPRISE, mois, jour)));

    const [pertesMois] = await this.db
      .select({ total: sql<number>`coalesce(sum(${pertes.coutFcfa}), 0)::int` })
      .from(pertes)
      .where(gte(pertes.creeLe, new Date(`${mois}T00:00:00Z`)));

    const [depensesMois] = await this.db
      .select({ total: sql<number>`coalesce(sum(${depenses.montantFcfa}), 0)::int` })
      .from(depenses)
      .where(gte(depenses.jour, mois));

    const aEcouler = await this.stock.aEcouler(12);
    const margeNette = ventesMois.ventes - ventesMois.cout - pertesMois.total - depensesMois.total;

    return {
      jour,
      ventesDuJourFcfa: duJour.ventes,
      commandesDuJour: duJour.nombre,
      mois: {
        ventesFcfa: ventesMois.ventes,
        coutProduitsFcfa: ventesMois.cout,
        pertesFcfa: pertesMois.total,
        depensesFcfa: depensesMois.total,
        margeNetteFcfa: margeNette,
        margePourcent: ventesMois.ventes ? Math.round((margeNette / ventesMois.ventes) * 100) : 0,
      },
      lotsAEcouler: aEcouler.map((x) => ({
        code: x.lot.code,
        produit: `${x.produit.nom} ${x.produit.format}`,
        quantiteRestante: x.lot.quantiteRestante,
        expireLe: x.lot.expireLe,
        valeurFcfa: (x.produit.prixFcfa ?? 0) * x.lot.quantiteRestante,
      })),
    };
  }
}

@Controller('tableau-de-bord')
@UseGuards(ConnecteGuard)
export class TableauDeBordController {
  constructor(@Inject(TableauDeBordService) private readonly service: TableauDeBordService) {}

  @Get()
  resume() {
    return this.service.resume();
  }
}
