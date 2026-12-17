import { Body, Controller, Delete, Get, Inject, Injectable, Logger, Post, Req, UseGuards } from '@nestjs/common';
import { and, eq, isNull, ne, or } from 'drizzle-orm';
import webpush from 'web-push';
import { z } from 'zod';
import { EquipeGuard as ConnecteGuard, utilisateurDe } from '../auth/auth';
import { Config } from '../config';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { DB, Db } from '../db/client';
import { abonnementsPush, parametres, utilisateurs } from '../db/schema';

export type Notification = { titre: string; corps: string; url: string; tag?: string };

const abonnementSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
const desabonnementSchema = z.object({ endpoint: z.string().min(1) });

/**
 * Notifications Web Push vers les téléphones de l'équipe (Android, et iPhone
 * quand l'application est ajoutée à l'écran d'accueil). Les clés VAPID sont
 * créées automatiquement au premier besoin et gardées dans la base.
 */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');
  private cles?: Promise<{ publique: string; privee: string }>;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  clesVapid() {
    this.cles ??= this.chargerCles().catch((e) => {
      this.cles = undefined;
      throw e;
    });
    return this.cles;
  }

  private async chargerCles() {
    const lues = await this.db.select().from(parametres);
    const lire = (c: string) => lues.find((p) => p.cle === c)?.valeur;
    let publique = lire('vapid_publique');
    let privee = lire('vapid_privee');
    if (!publique || !privee) {
      const neuves = webpush.generateVAPIDKeys();
      await this.db
        .insert(parametres)
        .values([
          { cle: 'vapid_publique', valeur: neuves.publicKey },
          { cle: 'vapid_privee', valeur: neuves.privateKey },
        ])
        .onConflictDoNothing();
      // Si un autre démarrage les a créées en même temps, on garde celles de la base.
      const relues = await this.db.select().from(parametres);
      publique = relues.find((p) => p.cle === 'vapid_publique')!.valeur;
      privee = relues.find((p) => p.cle === 'vapid_privee')!.valeur;
    }
    return { publique, privee };
  }

  async abonner(utilisateurId: number, a: z.infer<typeof abonnementSchema>) {
    const valeurs = {
      utilisateurId: utilisateurId > 0 ? utilisateurId : null,
      endpoint: a.endpoint,
      p256dh: a.keys.p256dh,
      auth: a.keys.auth,
    };
    await this.db
      .insert(abonnementsPush)
      .values(valeurs)
      .onConflictDoUpdate({ target: abonnementsPush.endpoint, set: valeurs });
  }

  async desabonner(endpoint: string) {
    await this.db.delete(abonnementsPush).where(eq(abonnementsPush.endpoint, endpoint));
  }

  /**
   * Envoie une notification à une liste d'appareils. Renvoie le nombre d'envois réussis.
   * `perdu` est appelé pour un appareil qui n'existe plus (désinstallé, permission retirée).
   */
  async envoyerAux(cibles: { endpoint: string; p256dh: string; auth: string }[], n: Notification, perdu: (endpoint: string) => Promise<unknown>) {
    const { publique, privee } = await this.clesVapid();
    const charge = JSON.stringify(n);
    const options = {
      vapidDetails: { subject: this.config.SITE_URL, publicKey: publique, privateKey: privee },
      TTL: 60 * 60 * 12,
      urgency: 'high' as const,
    };
    const resultats = await Promise.allSettled(
      cibles.map((a) => webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, options)),
    );
    let envoyees = 0;
    for (const [i, r] of resultats.entries()) {
      if (r.status === 'fulfilled') {
        envoyees++;
        continue;
      }
      const code = (r.reason as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await perdu(cibles[i].endpoint);
      else this.log.warn(`Échec d'envoi (${code ?? 'réseau'}) : ${(r.reason as Error).message}`);
    }
    return envoyees;
  }

  /** Envoie à tous les appareils de l'équipe encore actifs. Ne lève jamais d'erreur. */
  async envoyerATous(n: Notification, seulementUtilisateur?: number) {
    try {
      // Les livreurs ne reçoivent que les livraisons qui leur sont attribuées.
      const actifs = or(isNull(abonnementsPush.utilisateurId), and(eq(utilisateurs.actif, true), ne(utilisateurs.role, 'livreur')));
      const filtre =
        seulementUtilisateur === undefined
          ? actifs
          : seulementUtilisateur > 0
            ? eq(abonnementsPush.utilisateurId, seulementUtilisateur)
            : isNull(abonnementsPush.utilisateurId);
      const cibles = await this.db
        .select({ a: abonnementsPush })
        .from(abonnementsPush)
        .leftJoin(utilisateurs, eq(utilisateurs.id, abonnementsPush.utilisateurId))
        .where(and(filtre));
      const envoyees = await this.envoyerAux(
        cibles.map(({ a }) => a),
        n,
        (endpoint) => this.desabonner(endpoint),
      );
      return { appareils: cibles.length, envoyees };
    } catch (e) {
      this.log.error(`Notifications indisponibles : ${(e as Error).message}`);
      return { appareils: 0, envoyees: 0 };
    }
  }
}

@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly service: NotificationsService) {}

  /** Clé publique (publique par nature) : sert aussi aux clients du site pour les alertes de stock. */
  @Get('cle')
  async cle() {
    return { cle: (await this.service.clesVapid()).publique };
  }

  @Post('abonnement')
  @UseGuards(ConnecteGuard)
  async abonner(@Req() req: unknown, @Body(new ZodPipe(abonnementSchema)) a: z.infer<typeof abonnementSchema>) {
    await this.service.abonner(utilisateurDe(req).id, a);
    return { ok: true };
  }

  @Delete('abonnement')
  @UseGuards(ConnecteGuard)
  async desabonner(@Body(new ZodPipe(desabonnementSchema)) d: z.infer<typeof desabonnementSchema>) {
    await this.service.desabonner(d.endpoint);
    return { ok: true };
  }

  /** Envoie une notification d'essai aux appareils de la personne connectée. */
  @Post('essai')
  @UseGuards(ConnecteGuard)
  essai(@Req() req: unknown) {
    const u = utilisateurDe(req);
    return this.service.envoyerATous(
      { titre: 'Sylla Ferme', corps: `Bonjour ${u.nom}, les notifications marchent sur cet appareil.`, url: '/gestion', tag: 'essai' },
      u.id,
    );
  }
}
