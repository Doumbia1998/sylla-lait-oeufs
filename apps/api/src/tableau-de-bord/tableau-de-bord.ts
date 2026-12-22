import { Controller, Get, Inject, Injectable, UseGuards } from '@nestjs/common';
import { and, ne, sql } from 'drizzle-orm';
import { ConnecteGuard } from '../auth/auth';
import { Config } from '../config';
import { debutDuMois, jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { DB, Db } from '../db/client';
import { resultat } from '../bilan/bilan';
import { commandes } from '../db/schema';
import { RapportsService } from '../rapports/rapports';
import { StockService } from '../stock/stock';
import { jourEffectifEntre } from '../commandes/jour-effectif';

@Injectable()
export class TableauDeBordService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(StockService) private readonly stock: StockService,
    @Inject(RapportsService) private readonly rapports: RapportsService,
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

    // Bénéfice du mois : les mêmes règles que le bilan et le menu « Marges ».
    const r = resultat(await this.rapports.donneesResultat(mois, jour));

    const aEcouler = await this.stock.aEcouler(12);

    return {
      jour,
      ventesDuJourFcfa: duJour.ventes,
      commandesDuJour: duJour.nombre,
      mois: {
        ventesFcfa: r.ventes,
        coutProduitsFcfa: r.achats,
        pertesFcfa: r.pertes,
        depensesFcfa: r.depenses,
        margeNetteFcfa: r.resultat,
        margePourcent: r.ventes ? Math.round((r.resultat / r.ventes) * 100) : 0,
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
