import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, ConnecteGuard } from '../auth/auth';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { disponibilites, verificationStockActive } from '../stock/disponibilite';
import { produits } from '../db/schema';

const champsProduit = z.object({
  categorie: z.enum(['lait', 'fene', 'oeufs', 'autre']),
  nom: z.string().trim().min(1),
  format: z.string().trim().min(1),
  prixFcfa: z.number().int().positive().nullable(),
  coutFcfa: z.number().int().min(0),
  conservationHeures: z.number().int().positive(),
  seuilAlerte: z.number().int().min(0),
  piecesParUnite: z.number().int().positive(),
  actif: z.boolean(),
  ordre: z.number().int(),
});

export const produitSchema = champsProduit.extend({
  coutFcfa: champsProduit.shape.coutFcfa.default(0),
  conservationHeures: champsProduit.shape.conservationHeures.default(24),
  seuilAlerte: champsProduit.shape.seuilAlerte.default(0),
  piecesParUnite: champsProduit.shape.piecesParUnite.default(1),
  actif: champsProduit.shape.actif.default(true),
  ordre: champsProduit.shape.ordre.default(0),
});
// Sans valeurs par défaut : une modification ne touche que les champs envoyés.
export const modifSchema = champsProduit.partial();

@Injectable()
export class ProduitsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  lister(tous = false) {
    const q = this.db.select().from(produits).orderBy(asc(produits.ordre), asc(produits.id));
    return tous ? q : q.where(eq(produits.actif, true));
  }

  async creer(d: z.infer<typeof produitSchema>) {
    const tous = await this.db.select({ nom: produits.nom, format: produits.format, ordre: produits.ordre }).from(produits);
    const simple = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
    if (tous.some((p) => simple(p.nom) === simple(d.nom) && simple(p.format) === simple(d.format))) {
      throw new ConflictException(`L'article « ${d.nom} ${d.format} » existe déjà`);
    }
    // Sans ordre choisi, le nouvel article se met à la fin de la liste.
    const ordre = d.ordre || Math.max(0, ...tous.map((p) => p.ordre)) + 1;
    const [p] = await this.db.insert(produits).values({ ...d, ordre }).returning();
    return p;
  }

  async modifier(id: number, d: z.infer<typeof modifSchema>) {
    const [p] = await this.db.update(produits).set(d).where(eq(produits.id, id)).returning();
    if (!p) throw new NotFoundException('Produit introuvable');
    return p;
  }
}

@Controller('produits')
export class ProduitsController {
  constructor(
    @Inject(ProduitsService) private readonly service: ProduitsService,
    @Inject(DB) private readonly db: Db,
  ) {}

  /** Public : catalogue affiché sur le site. Les coûts restent cachés. */
  @Get()
  async catalogue() {
    const liste = await this.service.lister();
    const suivi = await verificationStockActive(this.db);
    const dispo = suivi ? await disponibilites(this.db) : new Map<number, number>();
    // disponible : null = stock non suivi (toutes les commandes sont acceptées).
    return liste.map(({ coutFcfa: _c, seuilAlerte: _s, ...p }) => ({ ...p, disponible: suivi ? (dispo.get(p.id) ?? 0) : null }));
  }

  @Get('gestion')
  @UseGuards(ConnecteGuard)
  tous(@Query('tous') tous?: string) {
    return this.service.lister(tous === '1');
  }

  @Post()
  @UseGuards(AdminGuard)
  creer(@Body(new ZodPipe(produitSchema)) d: z.infer<typeof produitSchema>) {
    return this.service.creer(d);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(modifSchema)) d: z.infer<typeof modifSchema>,
  ) {
    return this.service.modifier(id, d);
  }
}
