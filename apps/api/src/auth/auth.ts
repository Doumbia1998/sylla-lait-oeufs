import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { Config } from '../config';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { utilisateurs } from '../db/schema';

const scryptAsync = promisify(scrypt) as (mdp: string, sel: Buffer, long: number) => Promise<Buffer>;

/** Identifiant du compte principal, qui se connecte avec ADMIN_PASSWORD. */
export const IDENTIFIANT_PRINCIPAL = 'admin';

export type Role = 'admin' | 'employe' | 'livreur';
/** Personne connectée, lue dans le jeton. id 0 = compte principal. */
export type Utilisateur = { id: number; nom: string; role: Role };

export async function hacherMotDePasse(mdp: string): Promise<string> {
  const sel = randomBytes(16);
  const hash = await scryptAsync(mdp, sel, 64);
  return `scrypt$${sel.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifierMotDePasse(mdp: string, stocke: string): Promise<boolean> {
  const [algo, sel, hash] = stocke.split('$');
  if (algo !== 'scrypt' || !sel || !hash) return false;
  const attendu = Buffer.from(hash, 'base64');
  const calcule = await scryptAsync(mdp, Buffer.from(sel, 'base64'), attendu.length);
  return timingSafeEqual(attendu, calcule);
}

function egal(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const connexionSchema = z.object({
  identifiant: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((v) => v || IDENTIFIANT_PRINCIPAL),
  motDePasse: z.string().min(1),
});

type RequeteAuth = { headers: Record<string, string | undefined>; utilisateur?: Utilisateur };

/** Toute personne de l'équipe connectée, livreurs compris. */
@Injectable()
export class EquipeGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<RequeteAuth>();
    const [type, jeton] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !jeton) throw new UnauthorizedException('Connexion requise');
    let p: { sub?: number; nom?: string; role?: Role };
    try {
      p = await this.jwt.verifyAsync(jeton);
    } catch {
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
    if (p.role !== 'admin' && p.role !== 'employe' && p.role !== 'livreur') {
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
    const id = p.sub ?? 0;
    if (id > 0) {
      // Un compte désactivé ou modifié perd l'accès tout de suite.
      const [u] = await this.db.select().from(utilisateurs).where(eq(utilisateurs.id, id));
      if (!u || !u.actif) throw new UnauthorizedException('Compte désactivé');
      req.utilisateur = { id, nom: u.nom, role: u.role };
    } else {
      req.utilisateur = { id: 0, nom: p.nom ?? 'Administrateur', role: 'admin' };
    }
    return true;
  }
}

/** Administrateurs et employés (pas les livreurs, qui ne voient que leurs livraisons). */
@Injectable()
export class ConnecteGuard implements CanActivate {
  constructor(@Inject(EquipeGuard) private readonly equipe: EquipeGuard) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    await this.equipe.canActivate(ctx);
    const req = ctx.switchToHttp().getRequest<RequeteAuth>();
    if (req.utilisateur?.role === 'livreur') throw new ForbiddenException('Réservé à l’équipe de gestion');
    return true;
  }
}

/** Réservé aux administrateurs (prix, comptes). */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(ConnecteGuard) private readonly connecte: ConnecteGuard) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    await this.connecte.canActivate(ctx);
    const req = ctx.switchToHttp().getRequest<RequeteAuth>();
    if (req.utilisateur?.role !== 'admin') throw new ForbiddenException('Réservé aux administrateurs');
    return true;
  }
}

/** Lit la personne connectée dans la requête (après un des guards). */
export function utilisateurDe(req: unknown): Utilisateur {
  const u = (req as RequeteAuth).utilisateur;
  if (!u) throw new UnauthorizedException('Connexion requise');
  return u;
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Post('connexion')
  async connexion(@Body(new ZodPipe(connexionSchema)) body: z.infer<typeof connexionSchema>) {
    const refus = new UnauthorizedException('Identifiant ou mot de passe incorrect');
    let u: Utilisateur;
    if (body.identifiant === IDENTIFIANT_PRINCIPAL) {
      if (!egal(body.motDePasse, this.config.ADMIN_PASSWORD)) throw refus;
      u = { id: 0, nom: 'Administrateur', role: 'admin' };
    } else {
      const [trouve] = await this.db
        .select()
        .from(utilisateurs)
        .where(eq(utilisateurs.identifiant, body.identifiant));
      if (!trouve || !trouve.actif || !(await verifierMotDePasse(body.motDePasse, trouve.motDePasseHash))) {
        throw refus;
      }
      u = { id: trouve.id, nom: trouve.nom, role: trouve.role };
    }
    const jeton = await this.jwt.signAsync({ sub: u.id, nom: u.nom, role: u.role }, { expiresIn: '30d' });
    return { jeton, utilisateur: u };
  }
}

@Controller('moi')
export class MoiController {
  /** Qui est connecté (pour afficher le nom et les menus selon le rôle). */
  @Get()
  @UseGuards(EquipeGuard)
  moi(@Req() req: unknown) {
    return utilisateurDe(req);
  }
}
