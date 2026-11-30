// Règlements clients (décision A3 du 16-10-2026) : calculs d'affichage et de saisie. Le serveur
// reste seul juge du reste dû : une part peut le dépasser (le surplus devient un trop-perçu, décision
// de Nelson du 17-10-2026), mais il refuse un total différent du montant reçu, et un surplus tant qu'une
// autre facture du même règlement reste due (surplusRefuse, ci-dessous).

export const MOYENS_REGLEMENT = [
  { valeur: 'VIREMENT', libelle: 'Virement' },
  { valeur: 'CHEQUE', libelle: 'Chèque' },
  { valeur: 'CARTE', libelle: 'Carte' },
  { valeur: 'PRELEVEMENT', libelle: 'Prélèvement' },
  { valeur: 'ESPECES', libelle: 'Espèces' },
] as const;

export function libelleMoyen(moyen: string): string {
  return MOYENS_REGLEMENT.find((item) => item.valeur === moyen)?.libelle ?? moyen;
}

// Montant saisi à la française (virgule ou point, deux décimales au plus, espaces de milliers
// tolérés) converti en centimes entiers ; null pour toute autre saisie. Les sommes se font en
// centimes : 0,10 + 0,20 vaut exactement 0,30.
export function centimesSaisis(saisie: string): number | null {
  const resultat = /^(\d{1,10})(?:[,.](\d{1,2}))?$/.exec(saisie.replace(/[\s  ]/g, ''));
  if (!resultat) return null;
  return Number(resultat[1]) * 100 + Number((resultat[2] || '').padEnd(2, '0'));
}

export const centimesDe = (montant: number) => Math.round(montant * 100);

// Règle du surplus, celle du serveur (POST /api/reglements, reglements/routes.ts) : choix de #155, confirmé par Nelson le
// 30-11-2026 (« Surplus d’un reglement, A ») et garanti aussi par la base (migration 20261130210000) ; l'écran l'annonce
// avant l'envoi (#156, point 1). Seules comptent les parts envoyées (non nulles) ; comparaisons en centimes, comme le serveur. Une part
// au-delà du reste dû est en surplus ; une part comprise entre 0 et le reste dû laisse sa facture due ; une part égale au
// reste dû n'est ni l'un ni l'autre. Rend les numéros de la première facture en surplus et de la première facture encore
// due, dans l'ordre des parts (celui de l'envoi), ou null si l'envoi est admis. Une autre règle (paramètre) ne changerait
// que cette fonction, avec le serveur et sa garde en base.
export function surplusRefuse(parts: { numero: string; centimes: number | null; resteDuCentimes: number }[]): { surplus: string; due: string } | null {
  const envoyees = parts.filter((part) => (part.centimes ?? 0) > 0);
  const surplus = envoyees.find((part) => (part.centimes ?? 0) > part.resteDuCentimes);
  const due = envoyees.find((part) => (part.centimes ?? 0) < part.resteDuCentimes);
  return surplus && due ? { surplus: surplus.numero, due: due.numero } : null;
}

// Même texte que le refus du serveur (reglements/routes.ts), au caractère près.
export const messageSurplusRefuse = ({ surplus, due }: { surplus: string; due: string }) =>
  `Le surplus ne peut aller sur la facture ${surplus} tant que la facture ${due} de ce règlement reste due.`;
export const saisieDeCentimes = (centimes: number) => (centimes / 100).toFixed(2).replace('.', ',');

// Répartit un montant sur les factures dans l'ordre reçu (échéance la plus ancienne d'abord),
// chacune jusqu'à son reste dû. Un montant supérieur au total dû est accepté (décision de Nelson
// du 17-10-2026) : le surplus va sur la dernière facture, où il devient un trop-perçu.
export function repartirReglement(montantCentimes: number, factures: { id: string; resteDu: number }[]): Record<string, number> {
  const parts: Record<string, number> = {};
  let reste = Math.max(0, montantCentimes);
  for (const facture of factures) {
    const part = Math.min(reste, Math.max(0, centimesDe(facture.resteDu)));
    parts[facture.id] = part;
    reste -= part;
  }
  const derniere = factures.at(-1);
  if (derniere && reste > 0) parts[derniere.id] += reste;
  return parts;
}

type SoldeAffiche = { type: string; statut: string; montantRegle?: number | null; montantAvoirs?: number | null; resteDu?: number | null };

// Précision affichée sous le statut stocké : elle se déduit des règlements et des avoirs.
export function situationReglement(facture: SoldeAffiche, formatMontant: (montant: number) => string): string {
  if (facture.type !== 'FACTURE' || facture.resteDu === null || facture.resteDu === undefined) return '';
  if (facture.resteDu < 0) return `Trop-perçu : ${formatMontant(-facture.resteDu)}`;
  // Une facture couverte en totalité par ses avoirs est « réglée », en partie « partiellement réglée » (lecture
  // retenue de la réponse de Nelson du 09-11-2026) ; la précision « Soldée par avoir » reste affichée sous « réglée »
  // quand aucun règlement ne la couvre (choix par défaut, à confirmer).
  if (facture.statut === 'REGLEE' && facture.resteDu === 0 && (facture.montantRegle ?? 0) === 0 && (facture.montantAvoirs ?? 0) > 0) return 'Soldée par avoir';
  if (facture.statut === 'EMISE' && ((facture.montantRegle ?? 0) > 0 || (facture.montantAvoirs ?? 0) > 0)) return 'Partiellement réglée';
  return '';
}
