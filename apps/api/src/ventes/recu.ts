// Petite facture d'une vente sur place : le PDF (format ticket), son lien et le message WhatsApp.

import { createHmac, timingSafeEqual } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { jourActuel } from '../commun/dates';
import { FERME } from '../factures/factures';
import { dateFr, fcfaTexte } from '../rapports/document';
import { propre } from '../rapports/pdf';

type Ligne = { nom: string; quantite: number; prixUnitaireFcfa: number };
const PAIEMENTS: Record<string, string> = { especes: 'Payé en espèces', orange_money: 'Payé par Orange Money', moov_money: 'Payé par Moov Money', wave: 'Payé par Wave' };

const signature = (id: number, secret: string) => createHmac('sha256', secret).update(`recu:${id}`).digest('hex').slice(0, 24);

/** Code du lien : le numéro de la vente et une signature, pour que personne ne devine la facture d'un autre. */
export const codeRecu = (id: number, secret: string) => `${id}-${signature(id, secret)}`;

/** Numéro de la vente si le code est bon, sinon null. */
export function idDuRecu(code: string, secret: string): number | null {
  const m = code.match(/^(\d{1,9})-([0-9a-f]{24})$/);
  if (!m) return null;
  const id = Number(m[1]);
  return timingSafeEqual(Buffer.from(m[2]), Buffer.from(signature(id, secret))) ? id : null;
}

type Livraison = { fraisLivraisonFcfa?: number; quartierLivre?: string | null };
const aUneLivraison = (v: Livraison) => !!v.fraisLivraisonFcfa || !!v.quartierLivre;
const libelleLivraison = (v: Livraison) => (v.quartierLivre ? `Livraison à ${v.quartierLivre}` : 'Livraison');

/** Lien qui ouvre WhatsApp sur la conversation du client, avec la facture déjà écrite. */
export function lienWhatsapp(v: { id: number; client: string; telephone: string; totalFcfa: number; fraisLivraisonFcfa?: number; quartierLivre?: string | null; paye: boolean; livreur?: string | null; lignes: Ligne[]; factureUrl: string }) {
  const texte = [
    `*${FERME.nom}* · Facture n° ${v.id}`,
    `Bonjour ${v.client}, merci pour votre achat !`,
    '',
    ...v.lignes.map((l) => `• ${l.quantite} × ${l.nom} : ${fcfaTexte(l.quantite * l.prixUnitaireFcfa)}`),
    ...(aUneLivraison(v) ? [`• ${libelleLivraison(v)} : ${v.fraisLivraisonFcfa ? fcfaTexte(v.fraisLivraisonFcfa) : 'offerte'}`] : []),
    '',
    `*Total : ${fcfaTexte(v.totalFcfa + (v.fraisLivraisonFcfa ?? 0))}* (${v.paye ? 'payé' : 'à payer'})`,
    ...(v.livreur ? [`Livreur : ${v.livreur}`] : []),
    '',
    `Votre facture : ${v.factureUrl}`,
  ].join('\n');
  return `https://wa.me/223${v.telephone.replace(/^\+223/, '')}?text=${encodeURIComponent(texte)}`;
}

/** Logo de la ferme (la bouteille et l'œuf de l'application), dessiné dans un carré de côté `cote`. */
function logo(doc: PDFKit.PDFDocument, x: number, y: number, cote: number) {
  doc.save().translate(x, y).scale(cote / 512);
  doc.roundedRect(-14, -14, 540, 540, 124).fill('#fff');
  doc.roundedRect(0, 0, 512, 512, 112).fill('#1e3a8a');
  doc.path('M176 136 h112 v32 q56 32 56 88 v168 q0 32 -32 32 h-160 q-32 0 -32 -32 v-168 q0 -56 56 -88 z').fill('#fff');
  doc.roundedRect(168, 88, 128, 48, 12).fill('#93c5fd');
  doc.ellipse(352, 376, 72, 92).lineWidth(18).fillAndStroke('#fde68a', '#1e3a8a');
  doc.restore();
}

/** Facture au format ticket (80 mm de large), facile à lire sur un téléphone et à imprimer. */
export function recuEnPdf(
  v: { id: number; date: Date; client: string; telephone: string; totalFcfa: number; fraisLivraisonFcfa?: number; quartierLivre?: string | null; paiement: string; livreur?: string | null; lignes: Ligne[] },
  tz = 'Africa/Bamako',
): Promise<Buffer> {
  const L = 227;
  const M = 14;
  const large = L - 2 * M;
  // Deux passes : la première mesure la hauteur, la seconde dessine le ticket à la bonne taille.
  const dessiner = (doc: PDFKit.PDFDocument) => {
    const trait = () => {
      doc.moveTo(M, doc.y).lineTo(L - M, doc.y).lineWidth(0.7).stroke('#e0dccd');
      doc.y += 8;
    };
    const deux = (g: string, d: string) => {
      const y = doc.y;
      doc.text(d, M, y, { width: large, align: 'right' });
      doc.text(g, M, y, { width: large - 90 });
      doc.y += 2;
    };
    doc.rect(0, 0, L, 116).fill('#132b6b');
    logo(doc, (L - 46) / 2, 13, 46);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(15).text(FERME.nom, M, 67, { width: large, align: 'center' });
    doc.font('Helvetica').fontSize(8).fillColor('#dbe3f7').text(propre(`${FERME.activite}\nTél. ${FERME.telephones}`), M, 87, { width: large, align: 'center' });
    doc.y = 128;
    doc.fillColor('#1a1f2b').font('Helvetica-Bold').fontSize(12).text(`Facture n° ${v.id}`, M, doc.y, { width: large });
    const heure = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(v.date);
    doc.font('Helvetica').fontSize(9).fillColor('#5a6070').text(`Le ${dateFr(jourActuel(tz, v.date))} à ${heure}`, M, doc.y + 1, { width: large });
    const tel = v.telephone.replace(/^\+223/, '').replace(/(\d{2})(?=\d)/g, '$1 ');
    doc.fillColor('#1a1f2b').text(propre(`Client : ${v.client}${tel ? ` · ${tel}` : ''}`), M, doc.y + 2, { width: large });
    if (v.livreur) doc.text(propre(`Livreur : ${v.livreur}`), M, doc.y + 2, { width: large });
    doc.y += 7;
    trait();
    for (const l of v.lignes) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1a1f2b').text(propre(l.nom), M, doc.y, { width: large });
      doc.font('Helvetica').fontSize(9);
      deux(`${l.quantite} x ${fcfaTexte(l.prixUnitaireFcfa)}`, fcfaTexte(l.quantite * l.prixUnitaireFcfa));
      doc.y += 4;
    }
    trait();
    const frais = v.fraisLivraisonFcfa ?? 0;
    if (aUneLivraison(v)) {
      doc.font('Helvetica').fontSize(9.5).fillColor('#1a1f2b');
      deux('Produits', fcfaTexte(v.totalFcfa));
      deux(propre(libelleLivraison(v)), frais ? fcfaTexte(frais) : 'offerte');
      doc.y += 4;
    }
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#1a1f2b');
    deux('Total', fcfaTexte(v.totalFcfa + frais));
    doc.y += 5;
    const paye = v.paiement in PAIEMENTS;
    const y = doc.y;
    doc.roundedRect(M, y, large, 24, 6).fill(paye ? '#2f7d32' : '#c62828');
    doc
      .fillColor('#fff')
      .fontSize(10)
      .text(propre(paye ? PAIEMENTS[v.paiement] : v.paiement === 'compte' ? (frais ? 'Produits ajoutés à votre compte' : 'Ajouté à votre compte') : 'À payer'), M, y + 7, { width: large, align: 'center' });
    doc.fillColor('#5a6070').font('Helvetica').fontSize(8.5).text(propre(`${v.paiement === 'compte' && frais ? 'Livraison payée à la réception.\n' : ''}Merci pour votre confiance !\n${FERME.adresse} · ${FERME.site}`), M, y + 34, { width: large, align: 'center' });
    return doc.y + 12;
  };
  const options = { margin: 0, info: { Title: `Facture ${v.id} - ${FERME.nom}`, Author: FERME.nom } };
  const mesure = new PDFDocument({ ...options, size: [L, 14000] });
  mesure.resume();
  const hauteur = dessiner(mesure);
  mesure.end();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ ...options, size: [L, hauteur] });
    const morceaux: Buffer[] = [];
    doc.on('data', (b: Buffer) => morceaux.push(b));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);
    dessiner(doc);
    doc.end();
  });
}
