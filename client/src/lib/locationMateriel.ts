// Location de matériel en propre (lot K-6c) : la société loue elle-même du matériel et facture les loyers, saisis comme un
// abonnement (réponse de Nelson du 25-12-2026 à Q-K6-4, « Oui, comme un abonnement »). Une case de l'abonnement, modifiable
// tant que le contrat n'a pas de facture d'échéance ; ses factures sont en prestation de services (catégorie S, réserve R-K6-1
// de l'expert-comptable) : l'écran de la facture n'offre ni B ni M (`categorieImposee`).
export const LIBELLE_LOCATION_MATERIEL = 'Location de matériel en propre';
// Réserve R-K6-2 (location simple seulement) et recommandation de l'expert sur la désignation du bien loué : texte d'écran,
// aucune garde logicielle n'étant possible sur le contenu du contrat (textes : choix par défaut, à confirmer).
export const AIDE_LOCATION_MATERIEL = 'À cocher si votre société loue elle-même ce matériel au client et facture les loyers. Location simple seulement : le matériel reste la propriété de votre société, sans transfert ni réserve de propriété et sans option d’achat. Les factures sont en prestation de services (catégorie S), quelle que soit la nature des lignes. Désignez le bien loué dans chaque ligne (référence ou numéro de série).';
export const AIDE_LOCATION_MATERIEL_FIGEE = 'La case se fige, comme les autres options, dès que le contrat a une facture d’échéance.';
// Écran de la facture : catégorie imposée d'une facture d'une location de matériel en propre.
export const AIDE_CATEGORIE_IMPOSEE = 'Facture d’une location de matériel en propre : prestation de services (catégorie S), quelle que soit la nature des lignes.';
export const libelleLocationMateriel = (c: { locationMateriel?: boolean | null }) => (c.locationMateriel ? 'Oui' : 'Non');
