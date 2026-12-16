/** Coordonnées affichées sur le site. À modifier ici si elles changent. */
export const ENTREPRISE = {
  nom: 'Nôno Kené frais',
  slogan: 'Lait naturel de la ferme',
  whatsapp: ['77 77 72 70', '66 06 38 48'],
  zones: '[VOS ZONES DE LIVRAISON]',
};

export function lienWhatsapp(numero: string): string {
  return `https://wa.me/223${numero.replace(/\s/g, '')}`;
}
