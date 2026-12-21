import { nombreDecimalNonNegatif } from '../../commun/validation';

// --- Augmentation annuelle des abonnements (lot (k), K-4) ---
// NK-16, réponse de Nelson du 13-12-2026, mot pour mot : « pour les abonnement et non les financement , un pourcentage a
// parametrer sera dans les parametre. Si 0 pas d'augmentation automatique ». Réponses de Nelson du 21-12-2026 (avis de
// l'expert-comptable avant le code, issue #971) : « Copié sur chaque contrat » (10:09:51 UTC), « 1er janvier, après 12 mois
// au moins » (10:09:55 UTC), « Prix en cours + %, centime proche » (10:10:02 UTC).
// K-4a (ce lot) : le taux des paramètres (Parametres.tauxAugmentationAbonnements, 0 à l'installation) et celui de chaque
// abonnement (ContratRecurrent.tauxAugmentation), copié à la création, modifiable avec un motif et journalisé ; un
// changement du paramètre ne touche aucun contrat existant (réserve R-K4-1 de l'avis). Aucune augmentation n'est encore
// calculée ni posée (K-4b).

// Bornes : un pourcentage à deux décimales, d'au moins 0 et de moins de 100, comme les remises pour paiement d'avance
// (CHECK en base ; choix par défaut, à confirmer). 0 : aucune augmentation.
export const TAUX_AUGMENTATION_MAX_EXCLU = 100;
export const REFUS_TAUX_AUGMENTATION = 'Le taux d’augmentation annuelle des abonnements doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus (0 : aucune augmentation).';
export const REFUS_TAUX_AUGMENTATION_MAINTENANCE = 'Le taux d’augmentation annuelle ne s’applique qu’à un abonnement, pas à un contrat de maintenance.';

// Taux saisi : toujours renseigné (vide refusé ; 0 dit « aucune augmentation »). Rend null si la saisie est invalide.
export function lireTauxAugmentation(brut: unknown): number | null {
  if (brut === undefined || brut === null || (typeof brut === 'string' && brut.trim() === '')) return null;
  const taux = nombreDecimalNonNegatif(brut, 2, true);
  return taux === null || taux >= TAUX_AUGMENTATION_MAX_EXCLU ? null : taux;
}

export const REFUS_TAUX_AUGMENTATION_INCHANGE = 'Le taux d’augmentation annuelle du contrat est inchangé.';
