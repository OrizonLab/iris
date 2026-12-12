// Identité à l'émission d'une pièce (lot FE-2a-2) : copies du client, bloc paiement et option pour les débits figés sur une
// facture ou un avoir à son émission, tels que GET /api/factures les rend (server/src/domaines/factures/copiesEmission.ts).
// Logique d'affichage du panneau « Identité à l'émission » de l'écran Factures, sans import de api.ts, testable sous
// tsx --test. Libellés français : type de client (identiteClient.ts), pays par son nom (pays.ts), moyen de paiement
// (reglements.ts), option « Oui », « Non » ou « Non renseignée ». Aucun code brut n'est affiché.
import { libelleTypeClient } from './identiteClient';
import { libellePays } from './pays';
import { libelleMoyen } from './reglements';

// Copies du client : fiche (type, SIREN, SIRET, TVA, adresse électronique de facturation) et site de facturation retenu.
export const CHAMPS_COPIES_CLIENT = [
  'clientTypeClient', 'clientSiren', 'clientSiret', 'clientTvaIntra', 'clientAdresseFacturationElectronique',
  'clientSiteAdresse', 'clientSiteComplementAdresse', 'clientSiteCodePostal', 'clientSiteVille', 'clientSiteCodePays',
] as const;

export type CopiesEmission = Partial<Record<typeof CHAMPS_COPIES_CLIENT[number], string | null>> & {
  paiementMoyenAttendu?: string | null; paiementIban?: string | null; paiementBic?: string | null; optionDebitsEmission?: string | null;
};

// Pièce de la liste des factures, avec ses copies (absentes ou nulles pour un brouillon et pour une pièce émise avant le lot).
export type PieceAvecCopies = CopiesEmission & { id: string; numero: string | null; type: string; statut: string };

export const MOYEN_VIREMENT = 'VIREMENT';
export const NON_RENSEIGNE = 'Non renseigné';
export const NON_RENSEIGNEE = 'Non renseignée';
export const AUCUN_BLOC_PAIEMENT_AVOIR = 'Aucun bloc paiement sur un avoir.';

const renseigne = (valeur: string | null | undefined): valeur is string => typeof valeur === 'string' && valeur.trim() !== '';

// Le bouton « Identité à l'émission » ne s'affiche que pour une pièce émise qui porte les copies du client (choix par défaut 3
// du cadrage, à confirmer) : toute pièce émise depuis le lot, et tout avoir d'une telle facture. Une pièce émise avant le lot
// n'en porte aucune, même si elle porte l'option pour les débits (facture d'échéance de K-1b), et un avoir d'une telle pièce
// non plus : ni l'une ni l'autre n'affiche le bouton.
export function porteDesCopies(piece: PieceAvecCopies): boolean {
  return piece.statut !== 'BROUILLON' && CHAMPS_COPIES_CLIENT.some((champ) => renseigne(piece[champ]));
}

// Option pour les débits copiée : OUI, NON ou NON_RENSEIGNE ; une valeur absente (pièce sans copie) ou inconnue ne se lit pas
// comme un réglage.
export function libelleOptionDebitsEmission(valeur: string | null | undefined): string {
  if (valeur === 'OUI') return 'Oui';
  if (valeur === 'NON') return 'Non';
  if (valeur === 'NON_RENSEIGNE') return NON_RENSEIGNEE;
  return 'Non copiée';
}

export type LigneIdentite = { libelle: string; valeur: string };
export type SectionsIdentite = { client: LigneIdentite[]; paiement: LigneIdentite[] | null; optionDebits: string };

// Lignes du panneau, dans l'ordre de la fiche client puis de l'adresse imprimée. Une valeur vide se lit « Non renseigné(e) ».
// Le complément d'adresse ne s'affiche que s'il est copié. Paiement : null pour un avoir, qui n'en porte pas (FE-2a-2 Q4,
// option A) ; pour une facture, le moyen, puis l'IBAN et le BIC pour un virement seulement.
export function sectionsIdentiteEmission(piece: PieceAvecCopies): SectionsIdentite {
  const ou = (valeur: string | null | undefined, vide: string) => (renseigne(valeur) ? valeur : vide);
  const localite = [piece.clientSiteCodePostal, piece.clientSiteVille].filter(renseigne).join(' ');
  const client: LigneIdentite[] = [
    { libelle: 'Type de client', valeur: libelleTypeClient(piece.clientTypeClient) },
    { libelle: 'SIREN', valeur: ou(piece.clientSiren, NON_RENSEIGNE) },
    { libelle: 'SIRET', valeur: ou(piece.clientSiret, NON_RENSEIGNE) },
    { libelle: 'TVA intracommunautaire', valeur: ou(piece.clientTvaIntra, NON_RENSEIGNEE) },
    { libelle: 'Adresse électronique de facturation', valeur: ou(piece.clientAdresseFacturationElectronique, NON_RENSEIGNEE) },
    { libelle: 'Adresse', valeur: ou(piece.clientSiteAdresse, NON_RENSEIGNEE) },
    ...(renseigne(piece.clientSiteComplementAdresse) ? [{ libelle: 'Complément d’adresse', valeur: piece.clientSiteComplementAdresse }] : []),
    { libelle: 'Code postal et ville', valeur: localite || NON_RENSEIGNE },
    { libelle: 'Pays', valeur: libellePays(piece.clientSiteCodePays) },
  ];
  let paiement: LigneIdentite[] | null = null;
  if (piece.type !== 'AVOIR') {
    paiement = [{ libelle: 'Moyen de paiement attendu', valeur: renseigne(piece.paiementMoyenAttendu) ? libelleMoyen(piece.paiementMoyenAttendu) : NON_RENSEIGNE }];
    if (piece.paiementMoyenAttendu === MOYEN_VIREMENT) {
      paiement.push({ libelle: 'IBAN', valeur: ou(piece.paiementIban, NON_RENSEIGNE) }, { libelle: 'BIC', valeur: ou(piece.paiementBic, NON_RENSEIGNE) });
    }
  }
  return { client, paiement, optionDebits: libelleOptionDebitsEmission(piece.optionDebitsEmission) };
}

// Titre du panneau : la pièce par son type et son numéro.
export function titreIdentiteEmission(piece: Pick<PieceAvecCopies, 'type' | 'numero'>): string {
  return `Identité à l’émission — ${piece.type === 'AVOIR' ? 'Avoir' : 'Facture'} ${piece.numero ?? ''}`.trim();
}
