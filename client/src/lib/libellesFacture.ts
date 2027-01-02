// Libellés affichés du statut stocké d'une pièce (facture ou avoir) et de son origine : l'écran n'affiche jamais le
// code (correctif R1 du passage hebdomadaire du 14-11-2026, #540). Un avoir est « émis » (masculin), une facture
// « émise ». Côté serveur, seule une pièce de type FACTURE devient REGLEE ou ANNULEE ; un avoir naît EMISE.
// Un code inconnu reste affiché tel quel, pour ne rien masquer. Libellés : choix d'affichage par défaut, à confirmer.
// « Abandonnée » : brouillon de facture abandonné, sans numéro (lot CR-S2, choix par défaut C1, à confirmer ; toute origine
// depuis le lot V1 de #352).

const STATUTS_FACTURE: Readonly<Record<string, string>> = { BROUILLON: 'Brouillon', EMISE: 'Émise', REGLEE: 'Réglée', ANNULEE: 'Annulée', ABANDONNEE: 'Abandonnée' };
const STATUTS_AVOIR: Readonly<Record<string, string>> = { BROUILLON: 'Brouillon', EMISE: 'Émis' };

export function libelleStatutPiece(type: string, statut: string): string {
  const libelles = type === 'AVOIR' ? STATUTS_AVOIR : STATUTS_FACTURE;
  return Object.hasOwn(libelles, statut) ? libelles[statut] : statut;
}

// Même désignation que le panneau « Origine de la facture » de l'écran Factures. « Contrat récurrent » : facture d'une
// échéance d'un contrat récurrent (K-1b-3, choix 6 de la v3 ; N9 du contrôle de #821).
const ORIGINES_FACTURE: Readonly<Record<string, string>> = {
  CHANTIER: 'Affaire', INTERVENTION: 'Intervention SAV', CONTRAT: 'Contrat de maintenance', HORS_AFFAIRE: 'Hors affaire', CONTRAT_RECURRENT: 'Contrat récurrent',
};

export function libelleOrigineFacture(origine: string): string {
  return Object.hasOwn(ORIGINES_FACTURE, origine) ? ORIGINES_FACTURE[origine] : origine;
}
