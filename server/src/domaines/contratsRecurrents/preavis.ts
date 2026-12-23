import { finEngagement } from './echeancier';

// Date d'effet au plus tôt (dernier jour du service, inclus) : ordinaire, la veille du même jour préavis mois après la réception,
// le jour étant ramené au dernier jour d'un mois plus court (même règle que la fin d'engagement, finEngagement, question 6
// « A ») ; sans préavis, le jour de la réception ; autre motif légal, le jour de la réception, sans préavis (R-K3-3). La
// rétractation a sa propre règle (R-1000-2, dans la route) : effet entre la veille du début et le jour de la réception.
// Décompte : réponse de Nelson du 23-12-2026 à 06:48:57 UTC, carte « Comment compter un préavis en mois, sachant qu'il fixe aussi
// la date limite de non-reconduction ? », « La veille du même jour » (commentaire 7983657576 de #995 ; « de date à date »
// avant). Fin de mois (réception le 31-01, un mois : le 27-02) : lecture retenue, la règle de la fin d'engagement, à confirmer.
// Seule règle du préavis d'Iris : la résiliation (resiliation.ts) et la date limite de non-reconduction (reconduction.ts, lot
// K-3b-2 ; A1 de l'avis de l'expert-comptable du 23-12-2026) la lisent toutes deux, pour que la date annoncée au client soit celle
// qu'Iris appliquera à une résiliation reçue ce jour-là.
export function dateEffetAuPlusTot(dateDemande: string, nature: string, preavisMois: number): string {
  if (nature !== 'ORDINAIRE' || preavisMois === 0) return dateDemande;
  return finEngagement(dateDemande, preavisMois) as string;
}
