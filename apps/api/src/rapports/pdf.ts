import PDFDocument from 'pdfkit';
import { Cellule, dateFr, fcfaTexte, pourcentTexte, Rapport, Section, TypeColonne } from './document';

const BLEU = '#132b6b';
const BLEU_CLAIR = '#e6ecfa';
const GRIS = '#5a6070';
const BORD = '#e0dccd';
const ROUGE = '#c62828';
const VERT = '#2f7d32';
const MARGE = 40;

// Les polices PDF de base ne connaissent pas les espaces fines : on les remplace.
export const propre = (t: string) => t.replace(/[\u202f\u00a0]/g, ' ').replace(/[’]/g, "'");

function texteCellule(v: Cellule, type: TypeColonne): string {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return type === 'fcfa' ? fcfaTexte(v) : type === 'pourcent' ? pourcentTexte(v) : v.toLocaleString('fr-FR');
  if (type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return dateFr(v);
  return v;
}

/** Fabrique le PDF d'un rapport (A4, en-tête Sylla Ferme, résumé puis tableaux). */
export function rapportEnPdf(r: Rapport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGE, bufferPages: true, info: { Title: `${r.titre} - Sylla Ferme`, Author: 'Sylla Ferme' } });
    const morceaux: Buffer[] = [];
    doc.on('data', (b: Buffer) => morceaux.push(b));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);

    const largeur = doc.page.width - 2 * MARGE;
    const bas = () => doc.page.height - MARGE - 20;
    const periode = r.du === r.au ? `Journée du ${dateFr(r.du)}` : `Du ${dateFr(r.du)} au ${dateFr(r.au)}`;

    // En-tête
    doc.rect(0, 0, doc.page.width, 86).fill(BLEU);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(18).text('Sylla Ferme', MARGE, 22);
    doc.font('Helvetica').fontSize(10).fillColor('#dbe3f7').text('Lait et Œufs · Bamako', MARGE, 44);
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#fff').text(propre(r.titre), MARGE, 24, { width: largeur, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor('#dbe3f7').text(periode, MARGE, 44, { width: largeur, align: 'right' });
    doc.y = 106;

    // Résumé : cases de chiffres clés
    const parLigne = 3;
    const ecart = 10;
    const lc = (largeur - ecart * (parLigne - 1)) / parLigne;
    r.resume.forEach((k, i) => {
      const col = i % parLigne;
      if (col === 0 && i > 0) doc.y += 58;
      const x = MARGE + col * (lc + ecart);
      const y = doc.y;
      const teinte = k.accent === 'rouge' ? ROUGE : k.accent === 'vert' ? VERT : BLEU;
      // Le premier chiffre est mis en avant (case colorée), comme dans l'application.
      if (i === 0) doc.roundedRect(x, y, lc, 50, 8).fill(teinte);
      else doc.roundedRect(x, y, lc, 50, 8).fillAndStroke('#fff', BORD);
      doc.fillColor(i === 0 ? '#e8edf9' : GRIS).font('Helvetica').fontSize(8.5).text(propre(k.libelle), x + 10, y + 9, { width: lc - 20, lineBreak: false, ellipsis: true });
      doc
        .fillColor(i === 0 ? '#fff' : k.accent ? teinte : '#1a1f2b')
        .font('Helvetica-Bold')
        .fontSize(14)
          .text(k.type === 'fcfa' ? fcfaTexte(k.valeur) : k.type === 'pourcent' ? propre(pourcentTexte(k.valeur)) : k.valeur.toLocaleString('fr-FR').replace(/\u202f/g, ' '), x + 10, y + 25, { width: lc - 20, lineBreak: false });
      doc.y = y;
    });
    doc.y += 70;

    for (const s of r.sections) tableau(doc, s, largeur, bas);

    if (r.note) {
      if (doc.y > bas() - 30) doc.addPage();
      doc.moveDown(0.5).fillColor(GRIS).font('Helvetica-Oblique').fontSize(8.5).text(propre(r.note), MARGE, doc.y, { width: largeur });
    }

    // Pied de page sur chaque page
    const edite = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Bamako', dateStyle: 'short', timeStyle: 'short' });
    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i++) {
      doc.switchToPage(i);
      // Sans cela, écrire sous la marge du bas créerait une page vide de plus.
      doc.page.margins.bottom = 0;
      const y = doc.page.height - MARGE + 6;
      doc.fillColor(GRIS).font('Helvetica').fontSize(8);
      doc.text(`Sylla Ferme · ${propre(r.titre)} · édité le ${propre(edite)}`, MARGE, y, { width: largeur, align: 'left', lineBreak: false });
      doc.text(`Page ${i + 1} / ${n}`, MARGE, y, { width: largeur, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

export function tableau(doc: PDFKit.PDFDocument, s: Section, largeur: number, bas: () => number) {
  const poids = s.colonnes.map((c) => (c.type === 'texte' ? 2.2 : c.type === 'fcfa' ? 1.45 : c.type === 'date' ? 1.15 : c.type === 'pourcent' ? 0.95 : 1.3));
  const totalPoids = poids.reduce((a, b) => a + b, 0);
  const larg = poids.map((p) => (p / totalPoids) * largeur);
  const pad = 5;
  const aligne = (t: TypeColonne) => (t === 'fcfa' || t === 'nombre' || t === 'pourcent' ? 'right' : 'left');

  const hauteurLigne = (cells: string[], gras: boolean) => {
    doc.font(gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    return Math.max(...cells.map((t, i) => doc.heightOfString(t || ' ', { width: larg[i] - 2 * pad }))) + 2 * pad;
  };
  const dessiner = (cells: string[], y: number, h: number, style: 'titre' | 'ligne' | 'total', fond?: string) => {
    if (fond) doc.rect(MARGE, y, largeur, h).fill(fond);
    let x = MARGE;
    cells.forEach((t, i) => {
      doc
        .fillColor(style === 'titre' ? GRIS : '#1a1f2b')
        .font(style === 'ligne' ? 'Helvetica' : 'Helvetica-Bold')
        .fontSize(8.5)
        .text(t, x + pad, y + pad, { width: larg[i] - 2 * pad, align: aligne(s.colonnes[i].type) });
      x += larg[i];
    });
    doc.moveTo(MARGE, y + h).lineTo(MARGE + largeur, y + h).lineWidth(0.5).strokeColor(BORD).stroke();
  };
  const entete = () => {
    const t = s.colonnes.map((c) => propre(c.titre));
    const h = hauteurLigne(t, true);
    const y = doc.y;
    dessiner(t, y, h, 'titre', BLEU_CLAIR);
    doc.y = y + h;
  };

  if (doc.y > bas() - 80) doc.addPage();
  doc.fillColor(BLEU).font('Helvetica-Bold').fontSize(12).text(propre(s.titre), MARGE, doc.y);
  doc.moveDown(0.4);
  if (s.lignes.length === 0) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(9).text(propre(s.vide ?? 'Rien à afficher.'), MARGE, doc.y);
    doc.moveDown(1.2);
    return;
  }
  entete();
  s.lignes.forEach((l, n) => {
    const cells = l.map((v, i) => propre(texteCellule(v, s.colonnes[i].type)));
    const h = hauteurLigne(cells, false);
    if (doc.y + h > bas()) {
      doc.addPage();
      entete();
    }
    const y = doc.y;
    dessiner(cells, y, h, 'ligne', n % 2 ? '#faf9f5' : undefined);
    doc.y = y + h;
  });
  if (s.total) {
    const cells = s.total.map((v, i) => propre(texteCellule(v, i === 0 ? 'texte' : s.colonnes[i].type)));
    const h = hauteurLigne(cells, true);
    if (doc.y + h > bas()) doc.addPage();
    const y = doc.y;
    dessiner(cells, y, h, 'total', '#f1efe6');
    doc.y = y + h;
  }
  doc.x = MARGE;
  doc.moveDown(1.2);
}
