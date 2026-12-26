// ---------------------------------------------------------------------------------------------------------------------------
// Location de matériel en propre (lot K-6c). La société loue elle-même du matériel et facture les loyers : réponse de Nelson
// du 25-12-2026 à Q-K6-4, « Oui, comme un abonnement » (conséquence affichée : « Les loyers se saisissent comme un abonnement,
// facturés en prestation de services ; la location simple seulement, sans option d'achat. ») ; augmentation annuelle et remise
// comme tout abonnement (N-11, « Oui, comme un abonnement », 25-12-2026). Une case de l'abonnement (`locationMateriel`), et non
// un type : le type LOCATION reste la location financée (location.ts).
// - Catégorie S (réserve R-K6-1 de l'avis de l'expert-comptable sur le cadrage de K-6, #1049 : « Toute facture d'échéance d'une
//   location en propre est en catégorie S, quelle que soit la nature des lignes. ») : les lignes de ses factures (échéance,
//   complément, facturation automatique, engagement restant) naissent en nature PRESTATION, d'où la proposition S, et les
//   catégories B et M sont refusées sur le brouillon (exception à QF-3 A, « on peut choisir B, S ou M sur tout brouillon » :
//   lecture retenue de la conséquence affichée de Q-K6-4, règle fiscale gardée dans le code, à corriger par Nelson si besoin).
//   Même garde en base (garder_categorie_location_materiel). Les écritures suivent la nature PRESTATION des lignes.
// - Location simple (R-K6-2) : ni transfert ni réserve de propriété, ni option d'achat ; aucune garde logicielle possible
//   (contenu du contrat), d'où l'aide de l'écran et la procédure écrite (guide de déploiement, § 7.3, à adopter par la société).
// ---------------------------------------------------------------------------------------------------------------------------

export const LIBELLE_LOCATION_MATERIEL = 'Location de matériel en propre';
export const REFUS_LOCATION_MATERIEL_TYPE = 'La location de matériel en propre ne concerne qu’un abonnement.';
export const REFUS_LOCATION_MATERIEL_VALEUR = 'La location de matériel en propre se coche (oui) ou non.';
export const REFUS_CATEGORIE_LOCATION_MATERIEL = 'Facture d’une location de matériel en propre : la catégorie d’opération est « Prestation de services » (location simple), quelle que soit la nature des lignes.';
export const CATEGORIES_REFUSEES_LOCATION_MATERIEL = ['B', 'M'] as const;

// Nature d'une ligne de facture née d'une ligne du contrat : PRESTATION pour une location de matériel en propre, celle de la
// ligne du contrat sinon.
export const natureLigneFacture = (natureContrat: string, locationMateriel: boolean): string => (locationMateriel ? 'PRESTATION' : natureContrat);

// Catégorie demandée sur le brouillon d'une facture d'une location de matériel : B et M refusées (null, la proposition S, et S
// admises).
export const categorieRefuseeLocationMateriel = (categorie: string | null | undefined): boolean =>
  (CATEGORIES_REFUSEES_LOCATION_MATERIEL as readonly string[]).includes(categorie ?? '');

// Complément du détail du journal de la facture créée (P7 du contrôle avant le lot).
export const detailJournalLocationMateriel = (locationMateriel: boolean): string =>
  (locationMateriel ? ', location de matériel en propre (lignes en prestation de services)' : '');
