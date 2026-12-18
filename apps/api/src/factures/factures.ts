import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { ConnecteGuard, utilisateurDe } from '../auth/auth';
import { jourActuel } from '../commun/dates';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';
import { DB, Db } from '../db/client';
import { clients, commandes, factures, lignesCommande, produits, reglements } from '../db/schema';
import { jourEffectif, jourEffectifEntre } from '../commandes/jour-effectif';
import { resteCommandeSite, resteParCommande } from '../rapports/impayes';
import { dateFr, fcfaTexte } from '../rapports/document';
import { propre, tableau } from '../rapports/pdf';
import { ClientGuard } from '../grands-clients/grands-clients';

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
export const factureSchema = z.object({ du: z.string().regex(JOUR), au: z.string().regex(JOUR) });

/** Coordonnées de la ferme imprimées sur les factures. */
export const FERME = {
  nom: 'Sylla Ferme',
  activite: 'Lait et Œufs · Nôno Kené frais',
  adresse: 'Bamako, Mali',
  telephones: '77 77 72 70 · 66 06 38 48',
  site: 'syllaferme.com',
};

const ECHEANCES: Record<string, string> = { jour: 'chaque jour', semaine: 'chaque semaine', mois: 'chaque mois' };

export type ContenuFacture = {
  client: { nom: string; telephone: string; quartier: string | null; echeance: string | null };
  lignes: { produit: string; quantite: number; prixUnitaireFcfa: number; montantFcfa: number }[];
  commandes: { id: number; date: string; montantFcfa: number; resteFcfa: number }[];
  totalFcfa: number;
  payeFcfa: number;
  resteFcfa: number;
  fraisLivraisonFcfa: number;
};

type CommandeFacture = {
  id: number;
  date: string;
  montantFcfa: number;
  resteFcfa: number;
  fraisFcfa: number;
  lignes: { produit: string; quantite: number; prixUnitaireFcfa: number }[];
};

/** Regroupe les commandes d'une période en lignes de facture (un produit au même prix = une ligne). */
export function construireFacture(client: ContenuFacture['client'], cmds: CommandeFacture[]): ContenuFacture {
  const lignes = new Map<string, ContenuFacture['lignes'][number]>();
  for (const c of cmds)
    for (const l of c.lignes) {
      const cle = `${l.produit}|${l.prixUnitaireFcfa}`;
      const x = lignes.get(cle) ?? { produit: l.produit, quantite: 0, prixUnitaireFcfa: l.prixUnitaireFcfa, montantFcfa: 0 };
      x.quantite += l.quantite;
      x.montantFcfa += l.quantite * l.prixUnitaireFcfa;
      lignes.set(cle, x);
    }
  const totalFcfa = cmds.reduce((s, c) => s + c.montantFcfa, 0);
  const resteFcfa = cmds.reduce((s, c) => s + c.resteFcfa, 0);
  return {
    client,
    lignes: [...lignes.values()],
    commandes: cmds.map(({ id, date, montantFcfa, resteFcfa }) => ({ id, date, montantFcfa, resteFcfa })),
    totalFcfa,
    payeFcfa: totalFcfa - resteFcfa,
    resteFcfa,
    fraisLivraisonFcfa: cmds.reduce((s, c) => s + c.fraisFcfa, 0),
  };
}

@Injectable()
export class FacturesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private get tz() {
    return this.config.TZ_ENTREPRISE;
  }

  /**
   * Ce qui reste à payer aujourd'hui sur chaque commande du client.
   * Crédit : les règlements paient d'abord les commandes les plus anciennes.
   */
  async restesActuels(clientId: number) {
    const cmd = await this.db
      .select()
      .from(commandes)
      .where(and(eq(commandes.clientId, clientId), ne(commandes.statut, 'annulee')));
    const regle = (await this.db.select({ m: reglements.montantFcfa }).from(reglements).where(eq(reglements.clientId, clientId))).reduce((s, r) => s + r.m, 0);
    const credit = new Map(
      resteParCommande(
        cmd.filter((x) => x.modePaiement === 'credit').map((x) => ({ id: x.id, clientId, date: jourActuel(this.tz, x.creeLe), montantFcfa: x.totalFcfa })),
        new Map([[clientId, regle]]),
      ).map((r) => [r.id, r.resteFcfa]),
    );
    return new Map(
      cmd.map((x) => [
        x.id,
        x.modePaiement === 'credit'
          ? (credit.get(x.id) ?? 0)
          : x.statutPaiement === 'paye'
            ? 0
            : x.statut === 'livree'
              ? resteCommandeSite(x)
              : x.totalFcfa,
      ]),
    );
  }

  /** Met à jour « déjà payé » et « reste à payer » d'une facture avec les règlements reçus depuis. */
  private actualiser(c: ContenuFacture, restes: Map<number, number>): ContenuFacture {
    const commandesMaj = c.commandes.map((x) => ({ ...x, resteFcfa: Math.min(x.montantFcfa, restes.get(x.id) ?? 0) }));
    const resteFcfa = commandesMaj.reduce((s, x) => s + x.resteFcfa, 0);
    return { ...c, commandes: commandesMaj, resteFcfa, payeFcfa: c.totalFcfa - resteFcfa };
  }

  async lister(clientId: number) {
    const liste = await this.db.select().from(factures).where(eq(factures.clientId, clientId)).orderBy(desc(factures.id));
    const restes = await this.restesActuels(clientId);
    return liste.map((f) => ({
      id: f.id,
      numero: f.numero,
      du: f.du,
      au: f.au,
      totalFcfa: f.totalFcfa,
      resteFcfa: this.actualiser(f.contenu as ContenuFacture, restes).resteFcfa,
      creeLe: f.creeLe,
      creePar: f.creePar,
    }));
  }

  async creer(clientId: number, du: string, au: string, par: string) {
    if (du > au) [du, au] = [au, du];
    const [c] = await this.db.select().from(clients).where(eq(clients.id, clientId));
    if (!c) throw new NotFoundException('Client introuvable');

    const cmd = await this.db
      .select()
      .from(commandes)
      .where(and(eq(commandes.clientId, clientId), ne(commandes.statut, 'annulee'), jourEffectifEntre(this.tz, du, au)))
      .orderBy(asc(commandes.dateLivraison), asc(commandes.id));
    if (!cmd.length) throw new BadRequestException(`Aucune commande de ${c.nom} du ${dateFr(du)} au ${dateFr(au)}.`);

    const restes = await this.restesActuels(clientId);

    const lignes = await this.db
      .select({
        commandeId: lignesCommande.commandeId,
        quantite: lignesCommande.quantite,
        prixUnitaireFcfa: lignesCommande.prixUnitaireFcfa,
        nom: produits.nom,
        format: produits.format,
      })
      .from(lignesCommande)
      .innerJoin(produits, eq(produits.id, lignesCommande.produitId))
      .innerJoin(commandes, eq(commandes.id, lignesCommande.commandeId))
      .where(and(eq(commandes.clientId, clientId), ne(commandes.statut, 'annulee'), jourEffectifEntre(this.tz, du, au)));

    const contenu = construireFacture(
      { nom: c.nom, telephone: c.telephone, quartier: c.quartier, echeance: c.echeance },
      cmd.map((x) => ({
        id: x.id,
        date: jourEffectif(x, this.tz),
        montantFcfa: x.totalFcfa,
        resteFcfa: restes.get(x.id) ?? 0,
        fraisFcfa: x.fraisLivraisonFcfa,
        lignes: lignes.filter((l) => l.commandeId === x.id).map((l) => ({ produit: `${l.nom} ${l.format}`, quantite: l.quantite, prixUnitaireFcfa: l.prixUnitaireFcfa })),
      })),
    );

    // Numéro : FAC-année-compteur. On réessaie si deux factures sont faites au même moment.
    const annee = jourActuel(this.tz).slice(0, 4);
    for (let essai = 0; essai < 5; essai++) {
      const existants = await this.db.select({ numero: factures.numero }).from(factures);
      const max = existants
        .map((f) => f.numero.match(new RegExp(`^FAC-${annee}-(\\d+)$`)))
        .reduce((m, x) => (x ? Math.max(m, Number(x[1])) : m), 0);
      const numero = `FAC-${annee}-${String(max + 1 + essai).padStart(4, '0')}`;
      const r = await this.db
        .insert(factures)
        .values({ numero, clientId, du, au, totalFcfa: contenu.totalFcfa, resteFcfa: contenu.resteFcfa, contenu, creePar: par })
        .onConflictDoNothing()
        .returning({ id: factures.id, numero: factures.numero });
      if (r.length) return { ...r[0], totalFcfa: contenu.totalFcfa, resteFcfa: contenu.resteFcfa };
    }
    throw new BadRequestException('Numéro de facture indisponible, réessayez.');
  }

  async lire(id: number, clientId?: number) {
    const [f] = await this.db
      .select()
      .from(factures)
      .where(and(eq(factures.id, id), clientId ? eq(factures.clientId, clientId) : undefined));
    if (!f) throw new NotFoundException('Facture introuvable');
    return f;
  }

  async pdf(id: number, clientId?: number) {
    const f = await this.lire(id, clientId);
    const contenu = this.actualiser(f.contenu as ContenuFacture, await this.restesActuels(f.clientId));
    return { numero: f.numero, pdf: await factureEnPdf({ ...f, contenu }, this.tz) };
  }
}

const BLEU = '#132b6b';
const GRIS = '#5a6070';
const BORD = '#e0dccd';
const VERT = '#2f7d32';
const ROUGE = '#c62828';
const MARGE = 40;

/** Facture A4 : en-tête de la ferme, client, produits, total, déjà payé, reste à payer. */
export function factureEnPdf(
  f: { numero: string; du: string; au: string; creeLe: Date; contenu: ContenuFacture },
  tz = 'Africa/Bamako',
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGE, bufferPages: true, info: { Title: `Facture ${f.numero} - Sylla Ferme`, Author: 'Sylla Ferme' } });
    const morceaux: Buffer[] = [];
    doc.on('data', (b: Buffer) => morceaux.push(b));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);
    const c = f.contenu;
    const largeur = doc.page.width - 2 * MARGE;
    const bas = () => doc.page.height - MARGE - 20;
    const le = jourActuel(tz, f.creeLe);

    // En-tête
    doc.rect(0, 0, doc.page.width, 96).fill(BLEU);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(20).text(FERME.nom, MARGE, 22);
    doc.font('Helvetica').fontSize(9.5).fillColor('#dbe3f7').text(propre(`${FERME.activite}\n${FERME.adresse} · Tél. ${FERME.telephones}`), MARGE, 48);
    doc.font('Helvetica-Bold').fontSize(22).fillColor('#fff').text('FACTURE', MARGE, 22, { width: largeur, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor('#dbe3f7').text(`N° ${f.numero}\nDate : ${dateFr(le)}`, MARGE, 52, { width: largeur, align: 'right' });

    // Client et période
    const y0 = 118;
    const demi = (largeur - 14) / 2;
    doc.roundedRect(MARGE, y0, demi, 78, 8).fillAndStroke('#fff', BORD);
    doc.fillColor(GRIS).font('Helvetica').fontSize(8.5).text('FACTURÉ À', MARGE + 12, y0 + 10);
    doc.fillColor('#1a1f2b').font('Helvetica-Bold').fontSize(12).text(propre(c.client.nom), MARGE + 12, y0 + 24, { width: demi - 24 });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#1a1f2b')
      .text(propre([`Tél. ${c.client.telephone.replace(/^\+223/, '').replace(/(\d{2})(?=\d)/g, '$1 ')}`, c.client.quartier].filter(Boolean).join(' · ')), MARGE + 12, doc.y + 2, { width: demi - 24 });
    const x2 = MARGE + demi + 14;
    doc.roundedRect(x2, y0, demi, 78, 8).fillAndStroke('#fff', BORD);
    doc.fillColor(GRIS).font('Helvetica').fontSize(8.5).text('PÉRIODE', x2 + 12, y0 + 10);
    doc.fillColor('#1a1f2b').font('Helvetica-Bold').fontSize(12).text(f.du === f.au ? dateFr(f.du) : `Du ${dateFr(f.du)} au ${dateFr(f.au)}`, x2 + 12, y0 + 24, { width: demi - 24 });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .text(`${c.commandes.length} commande${c.commandes.length > 1 ? 's' : ''}${c.client.echeance ? ` · paiement ${ECHEANCES[c.client.echeance] ?? ''}` : ''}`, x2 + 12, doc.y + 2, { width: demi - 24 });
    doc.y = y0 + 96;

    tableau(
      doc,
      {
        titre: 'Produits livrés',
        colonnes: [
          { titre: 'Désignation', type: 'texte' },
          { titre: 'Quantité', type: 'nombre' },
          { titre: 'Prix unitaire', type: 'fcfa' },
          { titre: 'Montant', type: 'fcfa' },
        ],
        lignes: c.lignes.map((l) => [l.produit, l.quantite, l.prixUnitaireFcfa, l.montantFcfa]),
        total: ['Total', c.lignes.reduce((s, l) => s + l.quantite, 0), '', c.totalFcfa],
      },
      largeur,
      bas,
    );

    // Totaux
    if (doc.y > bas() - 110) doc.addPage();
    const lt = 250;
    const xt = MARGE + largeur - lt;
    let y = doc.y;
    const ligne = (libelle: string, valeur: string, couleur = '#1a1f2b', gras = false) => {
      doc.fillColor(GRIS).font('Helvetica').fontSize(10).text(libelle, xt, y, { width: lt - 120 });
      doc.fillColor(couleur).font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).text(valeur, xt, y, { width: lt, align: 'right' });
      y += 20;
    };
    ligne('Total de la facture', fcfaTexte(c.totalFcfa), '#1a1f2b', true);
    ligne(`Déjà payé (au ${dateFr(jourActuel(tz))})`, fcfaTexte(c.payeFcfa), VERT);
    doc.roundedRect(xt - 10, y - 4, lt + 10, 34, 8).fill(c.resteFcfa > 0 ? ROUGE : VERT);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(12).text(c.resteFcfa > 0 ? 'Reste à payer' : 'Facture payée', xt, y + 6, { width: lt - 120 });
    doc.text(fcfaTexte(c.resteFcfa), xt, y + 6, { width: lt - 4, align: 'right' });
    doc.y = y + 50;
    doc.x = MARGE;

    tableau(
      doc,
      {
        titre: 'Commandes concernées',
        colonnes: [
          { titre: 'N° commande', type: 'texte' },
          { titre: 'Date', type: 'date' },
          { titre: 'Montant', type: 'fcfa' },
          { titre: 'Reste à payer', type: 'fcfa' },
        ],
        lignes: c.commandes.map((x) => [String(x.id), x.date, x.montantFcfa, x.resteFcfa]),
      },
      largeur,
      bas,
    );

    if (doc.y > bas() - 120) doc.addPage();
    const notes = [
      c.fraisLivraisonFcfa > 0 ? `Frais de livraison (${fcfaTexte(c.fraisLivraisonFcfa)}) payés au livreur à la réception, non compris dans cette facture.` : '',
      'Paiement en espèces, Orange Money, Moov Money, Wave, virement ou chèque à l’ordre de Sylla Ferme.',
      'Merci pour votre confiance !',
    ].filter(Boolean);
    doc.fillColor(GRIS).font('Helvetica').fontSize(9).text(propre(notes.join('\n')), MARGE, doc.y, { width: largeur - 200, lineGap: 3 });
    const ys = doc.y + 16;
    doc.fillColor(GRIS).fontSize(9).text('Cachet et signature', MARGE + largeur - 180, ys, { width: 180, align: 'center' });
    doc.roundedRect(MARGE + largeur - 180, ys + 14, 180, 60, 6).lineWidth(0.8).dash(3, { space: 3 }).stroke(BORD).undash();

    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      const yb = doc.page.height - MARGE + 6;
      doc.fillColor(GRIS).font('Helvetica').fontSize(8);
      doc.text(propre(`${FERME.nom} · ${FERME.adresse} · ${FERME.telephones} · ${FERME.site}`), MARGE, yb, { width: largeur, lineBreak: false });
      doc.text(`Facture ${f.numero} · page ${i + 1}/${n}`, MARGE, yb, { width: largeur, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

type Reponse = { setHeader(n: string, v: string): void; end(b: Buffer): void };
const envoyer = (res: Reponse, numero: string, pdf: Buffer) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="facture_${numero}.pdf"`);
  res.end(pdf);
};

/** L'équipe fait et télécharge les factures des grands clients. */
@Controller()
export class FacturesController {
  constructor(@Inject(FacturesService) private readonly service: FacturesService) {}

  @Get('grands-clients/:id/factures')
  @UseGuards(ConnecteGuard)
  lister(@Param('id', ParseIntPipe) id: number) {
    return this.service.lister(id);
  }

  @Post('grands-clients/:id/factures')
  @UseGuards(ConnecteGuard)
  creer(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(factureSchema)) d: z.infer<typeof factureSchema>) {
    return this.service.creer(id, d.du, d.au, utilisateurDe(req).nom);
  }

  @Get('factures/:id/pdf')
  @UseGuards(ConnecteGuard)
  async pdf(@Param('id', ParseIntPipe) id: number, @Res() res: Reponse) {
    const f = await this.service.pdf(id);
    envoyer(res, f.numero, f.pdf);
  }

  /** Le grand client retrouve ses factures sur son portail. */
  @Get('portail/factures')
  @UseGuards(ClientGuard)
  mesFactures(@Req() req: unknown) {
    return this.service.lister((req as { clientId: number }).clientId);
  }

  @Get('portail/factures/:id/pdf')
  @UseGuards(ClientGuard)
  async maFacture(@Req() req: unknown, @Param('id', ParseIntPipe) id: number, @Res() res: Reponse) {
    const f = await this.service.pdf(id, (req as { clientId: number }).clientId);
    envoyer(res, f.numero, f.pdf);
  }
}
