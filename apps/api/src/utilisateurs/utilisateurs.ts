import {
  BadRequestException,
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
  UseGuards,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, hacherMotDePasse, IDENTIFIANT_PRINCIPAL } from '../auth/auth';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { abonnementsPush, utilisateurs } from '../db/schema';

const identifiant = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, "L'identifiant : 3 à 30 lettres sans accent, chiffres, point ou tiret")
  .refine((v) => v !== IDENTIFIANT_PRINCIPAL, `« ${IDENTIFIANT_PRINCIPAL} » est réservé au compte principal`);
const motDePasse = z.string().min(8, 'Le mot de passe doit faire au moins 8 caractères').max(200);

export const nouvelUtilisateurSchema = z.object({
  nom: z.string().trim().min(2).max(80),
  identifiant,
  motDePasse,
  role: z.enum(['admin', 'employe', 'livreur']).default('employe'),
});
export const modifUtilisateurSchema = z.object({
  nom: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['admin', 'employe', 'livreur']).optional(),
  actif: z.boolean().optional(),
  motDePasse: motDePasse.optional(),
});

const visible = {
  id: utilisateurs.id,
  nom: utilisateurs.nom,
  identifiant: utilisateurs.identifiant,
  role: utilisateurs.role,
  actif: utilisateurs.actif,
  creeLe: utilisateurs.creeLe,
};

@Injectable()
export class UtilisateursService {
  constructor(@Inject(DB) private readonly db: Db) {}

  lister() {
    return this.db.select(visible).from(utilisateurs).orderBy(asc(utilisateurs.nom));
  }

  async creer(d: z.infer<typeof nouvelUtilisateurSchema>) {
    const [existe] = await this.db.select({ id: utilisateurs.id }).from(utilisateurs).where(eq(utilisateurs.identifiant, d.identifiant));
    if (existe) throw new ConflictException(`L'identifiant « ${d.identifiant} » est déjà pris`);
    const [u] = await this.db
      .insert(utilisateurs)
      .values({ nom: d.nom, identifiant: d.identifiant, role: d.role, motDePasseHash: await hacherMotDePasse(d.motDePasse) })
      .returning(visible);
    return u;
  }

  async modifier(id: number, d: z.infer<typeof modifUtilisateurSchema>) {
    const { motDePasse: mdp, ...reste } = d;
    const champs = { ...reste, ...(mdp ? { motDePasseHash: await hacherMotDePasse(mdp) } : {}) };
    if (Object.keys(champs).length === 0) throw new BadRequestException('Rien à modifier');
    const [u] = await this.db.update(utilisateurs).set(champs).where(eq(utilisateurs.id, id)).returning(visible);
    if (!u) throw new NotFoundException('Utilisateur introuvable');
    if (d.actif === false) {
      // Un compte désactivé ne reçoit plus les notifications.
      await this.db.delete(abonnementsPush).where(eq(abonnementsPush.utilisateurId, id));
    }
    return u;
  }
}

@Controller('utilisateurs')
@UseGuards(AdminGuard)
export class UtilisateursController {
  constructor(@Inject(UtilisateursService) private readonly service: UtilisateursService) {}

  @Get()
  lister() {
    return this.service.lister();
  }

  @Post()
  creer(@Body(new ZodPipe(nouvelUtilisateurSchema)) d: z.infer<typeof nouvelUtilisateurSchema>) {
    return this.service.creer(d);
  }

  @Patch(':id')
  modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(modifUtilisateurSchema)) d: z.infer<typeof modifUtilisateurSchema>,
  ) {
    return this.service.modifier(id, d);
  }
}
