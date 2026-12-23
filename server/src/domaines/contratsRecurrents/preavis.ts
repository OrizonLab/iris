import { ajouterJoursCivils } from '../../commun/dates';
import { finEngagement } from './echeancier';

// Date d'effet au plus tôt : ordinaire, de date à date, le même quantième préavis mois après la réception, ou le dernier jour du
// mois s'il n'existe pas (lendemain de la fin d'engagement calculée depuis la réception ; R-1000-3), ou le jour de la réception
// sans préavis ; autre motif légal, le jour de la réception, sans préavis (R-K3-3). La rétractation a sa propre règle (R-1000-2,
// dans la route) : effet entre la veille du début et le jour de la réception.
// Seule règle du préavis d'Iris : la résiliation (resiliation.ts) et la date limite de non-reconduction (reconduction.ts, lot
// K-3b-2 ; A1 de l'avis de l'expert-comptable du 23-12-2026) la lisent toutes deux, pour que la date annoncée au client soit celle
// qu'Iris appliquera à une résiliation reçue ce jour-là. Le décompte (« de date à date » ou « la veille du même jour ») est une
// question posée à Nelson le 23-12-2026 (carte du préavis) ; « de date à date » en attendant (choix par défaut, à confirmer).
export function dateEffetAuPlusTot(dateDemande: string, nature: string, preavisMois: number): string {
  if (nature !== 'ORDINAIRE' || preavisMois === 0) return dateDemande;
  return ajouterJoursCivils(finEngagement(dateDemande, preavisMois) as string, 1);
}
