import { DynamicModule, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { Pool } from 'pg';
import { FacturesController, FacturesService } from './factures/factures';
import { AssistantController, AssistantService, ResumeMatinService } from './assistant/assistant';
import { VoixController, VoixService } from './assistant/voix';
import { AdminGuard, AuthController, ConnecteGuard, EquipeGuard, MoiController } from './auth/auth';
import { ClientGuard, GrandsClientsController, GrandsClientsService, PortailController } from './grands-clients/grands-clients';
import { FournisseurGuard, FournisseursController, FournisseursService, PortailFournisseurController } from './fournisseurs/fournisseurs';
import { LivreursController, LivreursService } from './livreurs/livreurs';
import { NotificationsController, NotificationsService } from './notifications/notifications';
import { UtilisateursController, UtilisateursService } from './utilisateurs/utilisateurs';
import { CommandesController, CommandesService } from './commandes/commandes';
import { Config } from './config';
import { CONFIG } from './commun/tokens';
import { DB, Db } from './db/client';
import { PertesController, PertesService } from './pertes/pertes';
import { ProduitsController, ProduitsService } from './produits/produits';
import { DepensesController, DepensesService } from './depenses/depenses';
import { InvestissementsController, InvestissementsService } from './investissements/investissements';
import { SuppressionsController, SuppressionsService } from './suppressions/suppressions';
import { ModificationsController, ModificationsService } from './modifications/modifications';
import { MonRapportController, RapportsController, RapportsService } from './rapports/rapports';
import { SanteController } from './sante/sante.controller';
import { AchatsController, AchatsService } from './achats/achats';
import { RecusController, VentesController, VentesService } from './ventes/ventes';
import { AlertesStockController, StockController, StockService } from './stock/stock';
import { TableauDeBordController, TableauDeBordService } from './tableau-de-bord/tableau-de-bord';

const POOL = Symbol('POOL');

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  static avec(config: Config, db: Db, pool: Pool): DynamicModule {
    return {
      module: AppModule,
      imports: [JwtModule.register({ secret: config.JWT_SECRET })],
      controllers: [
        SanteController,
        AuthController,
        MoiController,
        UtilisateursController,
        NotificationsController,
        GrandsClientsController,
        FacturesController,
        PortailController,
        FournisseursController,
        PortailFournisseurController,
        LivreursController,
        ProduitsController,
        CommandesController,
        VentesController,
        RecusController,
        AchatsController,
        StockController,
        AlertesStockController,
        PertesController,
        TableauDeBordController,
        AssistantController,
        VoixController,
        RapportsController,
        MonRapportController,
        SuppressionsController,
        ModificationsController,
        DepensesController,
        InvestissementsController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DB, useValue: db },
        { provide: POOL, useValue: pool },
        EquipeGuard,
        VoixService,
        ConnecteGuard,
        AdminGuard,
        UtilisateursService,
        RapportsService,
        SuppressionsService,
        ModificationsService,
        DepensesService,
        InvestissementsService,
        NotificationsService,
        GrandsClientsService,
        FacturesService,
        ClientGuard,
        FournisseursService,
        FournisseurGuard,
        LivreursService,
        ProduitsService,
        CommandesService,
        VentesService,
        AchatsService,
        StockService,
        PertesService,
        TableauDeBordService,
        AssistantService,
        ResumeMatinService,
      ],
    };
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
