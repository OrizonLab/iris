// Taux de TVA acceptés à la saisie : les taux français décidés par Nelson (nuit du 26 au 27-10-2026,
// point 13 : « Il faut les tva francaise que ce soit l’autoliquidation a 0%, 5,5%, ou 10% ou 20% » ;
// « Catalogue, devis, factures »). Règle légale : elle reste dans le code, sans paramètre (règle
// permanente 1). Réponses de Nelson du 29-10-2026 : la liste vaut pour toute saisie nouvelle ou
// modifiée (fiches du catalogue, lignes de devis, factures, facture au temps passé) ; les pièces déjà
// saisies gardent leur taux ; un avoir suit les taux de la facture qu'il corrige. La réponse « Pas de
// mention pour l'instant » du 29-10-2026, sur le 0 %, est remplacée pour NC-1 par QC2 A (FE-2) : depuis
// le lot FE-2b-1, une ligne à 0 % peut porter un cas de TVA à 0 % choisi dans une liste saisie par
// l'administration, vide à l'installation, et le PDF imprime la mention copiée de ce cas à l'émission
// (domaines/factures/lignesTva.ts ; aucune mention écrite dans le code).
export const TAUX_TVA_FRANCAIS: readonly number[] = [0, 5.5, 10, 20];
export const REFUS_TAUX_TVA = 'Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %.';

// Un nombre, une chaîne ou un Decimal de Prisma : comparé à sa valeur numérique.
export function estTauxTvaFrancais(taux: unknown): boolean {
  if (taux === null || taux === undefined || (typeof taux === 'string' && taux.trim() === '')) return false;
  return TAUX_TVA_FRANCAIS.includes(Number(taux));
}

// Taux écrit à la française dans un message lisible (#572, #588) et, depuis le lot « PDF des factures et des avoirs » (#818),
// sur le PDF des factures et des avoirs (factures/lignesTva.ts, tauxImprime) : « 5,5 », « 20 ». Deux décimales au plus
// suffisent : un taux en a au plus deux (colonnes Decimal(5, 2), lignesAvoirPartiel). Jamais dans un fichier structuré : la
// facturation électronique garde sa propre écriture.
export const tauxFr = (taux: number | string) => Number(taux).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
