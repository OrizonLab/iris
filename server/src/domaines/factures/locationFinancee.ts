import { Prisma } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { FactureRattachementRefuse } from './metier';

// ---------------------------------------------------------------------------------------------------------------------------
// Facture hors affaire au financeur d'une location financée (lot K-6d-1 ; réponse de Nelson du 25-12-2026 à Q-K6-3, « Facture
// hors affaire au financeur » ; réserve R-K6-3 de l'avis de l'expert-comptable sur le cadrage de K-6, issue #1049). Le
// brouillon hors affaire se lie, à sa création ou par la modification de son en-tête, à la location dont il vend le matériel
// au financeur ; l'émission copie alors comme lieu (BG-15) le site de livraison de la location, imprimé « Adresse de
// livraison » pour une livraison de biens (catégorie B ou M, lot RI-3 ; ./enTete.ts). Le lien est facultatif (choix par
// défaut 2 de K-6d, à confirmer) : un rappel le propose sur le brouillon d'un client qui finance une location.
// Refus (et mêmes gardes en base pour les trois premiers, migration 20261226000000_location_facture_financeur) : autre origine
// que hors affaire (400) ; location introuvable, d'un autre type ou dont le financeur n'est pas le client de la facture (404,
// sans dire laquelle) ; location annulée (409, brouillon seulement) ; fiche client du financeur devenue celle d'un particulier
// (409, par l'API seule, comme à la création d'une location, contratsRecurrents/financeurs.ts). La location est lue en
// partage : son annulation et la correction de son site, sous son
// verrou exclusif, attendent la fin de la création, de la modification ou de l'émission.
// ---------------------------------------------------------------------------------------------------------------------------

export const REFUS_LOCATION_HORS_AFFAIRE = 'La location financée ne se lie qu’à une facture hors affaire, adressée à son financeur.';
export const REFUS_LOCATION_INTROUVABLE = 'Location financée introuvable pour ce client : la facture doit être adressée au financeur de la location.';
export const REFUS_LOCATION_ANNULEE = 'Une location financée annulée ne reçoit pas de facture.';
export const REFUS_FINANCEUR_PARTICULIER = 'La fiche client de ce financeur est celle d’un particulier : elle ne reçoit pas la facture d’une location financée.';
const REFUS_FORME = 'Choisissez la location financée dans la liste, ou aucune.';

const vide = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

// Identifiant envoyé : une location, ou aucune (null).
export function lireLocationFinanceeId(value: unknown): string | null {
  if (vide(value)) return null;
  if (typeof value !== 'string' || value.length > 100) throw new FactureRattachementRefuse(400, REFUS_FORME);
  return value.trim();
}

export async function exigerLocationDuFinanceur(tx: Prisma.TransactionClient, locationId: string, clientId: string): Promise<void> {
  const [location] = await tx.$queryRaw<Array<{ type: string; statut: string; financeurClientId: string | null; typeClient: string | null }>>(Prisma.sql`
    SELECT c."type", c."statut", f."clientId" AS "financeurClientId", cl."typeClient"
    FROM "ContratRecurrent" c LEFT JOIN "Financeur" f ON f."id" = c."financeurId" LEFT JOIN "Client" cl ON cl."id" = f."clientId"
    WHERE c."id" = ${locationId} FOR SHARE OF c`);
  if (!location || location.type !== 'LOCATION' || location.financeurClientId !== clientId) throw new FactureRattachementRefuse(404, REFUS_LOCATION_INTROUVABLE);
  if (location.statut === 'ANNULE') throw new FactureRattachementRefuse(409, REFUS_LOCATION_ANNULEE);
  if (location.typeClient === TYPE_CLIENT_PARTICULIER) throw new FactureRattachementRefuse(409, REFUS_FINANCEUR_PARTICULIER);
}

// Désignation d'une location dans le journal de la facture : jamais son identifiant.
export async function locationLisible(tx: Prisma.TransactionClient, locationId: string | null): Promise<string> {
  if (!locationId) return '—';
  const location = await tx.contratRecurrent.findUnique({ where: { id: locationId }, select: { libelle: true, numeroDossier: true } });
  return location ? `« ${location.libelle} », dossier n° ${location.numeroDossier ?? '—'}` : '—';
}

// --- Rappels du brouillon : pour une livraison de biens (catégorie B ou M à l'émission, choisie ou déduite des lignes), seule
// catégorie qui imprime l'adresse de livraison, ou, depuis K-6d-2, pour un brouillon de natures mêlées sans catégorie choisie
// qui porte une ligne d'article (R-1055-1, point 3 ; ./enTete.ts, livraisonDeBiensPossible). Affichés dans la liste et dans
// l'en-tête du brouillon et dans la confirmation de son émission (écran Factures, K-6d-2), sauf quand l'émission serait refusée
// (refusLivraisonLocation, ci-dessous) : l'écran affiche alors le refus, sans confirmation.
// Refus de l'émission sans site (réponse de Nelson du 26-12-2026, 11:14:42 UTC, à la carte CE-1055-1 : « Oui, bloquer dans ce
// seul cas » ; conséquence affichée : « Iris refuse d'émettre une facture de matériel liée à une location sans site de
// livraison ; dans les autres cas, il affiche seulement un rappel. » ; réserve R-1059-2 de l'avis de l'expert-comptable sur
// #1059 : « refuser avant le numéro un brouillon B ou M lié à une location sans site ») : il remplace le choix par défaut 3 de
// K-6d (un signal, pas de refus) pour ce seul cas ; le lien absent reste un rappel. Refus de l'API avant le numéro
// (refusLivraisonLocation, appelé par ./emission.ts) et garde en base (Facture_livraison_location_site_check, migration
// 20261226120000_emission_livraison_sans_site : une facture émise liée à une location, en B ou M, porte un lieu copié).
export const SIGNAL_LIVRAISON_LOCATION = {
  SANS_SITE: 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  // Location clôturée (le lien reste admis, choix par défaut 4) : elle ne se modifie plus (REFUS_TERMINAL de la modification
  // d'un contrat récurrent), son site ne peut plus être renseigné.
  SANS_SITE_CLOTUREE: 'Adresse de livraison absente : la location financée liée est clôturée sans site de livraison et ne se modifie plus : Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_LIEN: 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.',
} as const;
// `livraisonDeBiens` : calculé par l'appelant (./enTete.ts, avecSignaux et livraisonDeBiensPossible), qui importe ce module.
export type BrouillonLivraison = {
  statut: string; origine: string;
  locationFinancee: { siteLivraisonId: string | null; statut: string } | null;
  client: { financeur: { _count: { contratsRecurrents: number } } | null } | null;
};
export function signalLivraisonLocation(piece: BrouillonLivraison, livraisonDeBiens: boolean): string | null {
  if (piece.statut !== 'BROUILLON' || piece.origine !== 'HORS_AFFAIRE' || !livraisonDeBiens) return null;
  if (piece.locationFinancee) {
    if (piece.locationFinancee.siteLivraisonId) return null;
    return piece.locationFinancee.statut === 'ACTIF' ? SIGNAL_LIVRAISON_LOCATION.SANS_SITE : SIGNAL_LIVRAISON_LOCATION.SANS_SITE_CLOTUREE;
  }
  return (piece.client?.financeur?._count.contratsRecurrents ?? 0) > 0 ? SIGNAL_LIVRAISON_LOCATION.SANS_LIEN : null;
}
export const REFUS_EMISSION_SANS_SITE_LIVRAISON = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée sans site de livraison. Renseignez le site de livraison sur la location (écran Contrats récurrents), puis émettez.';
export const REFUS_EMISSION_SANS_SITE_CLOTUREE = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée clôturée sans site de livraison, qui ne se modifie plus.';
// Refus de l'émission (CE-1055-1) : brouillon hors affaire lié à une location sans site, catégorie B ou M à l'émission
// (`livraisonDeBiens`, choisie ou déduite des lignes, calculé par l'appelant : ./enTete.ts, categorieALEmission). Un brouillon
// de natures mêlées sans catégorie n'est pas visé : son émission reste refusée tant que la catégorie n'est pas choisie (RI-2/C).
// Rendu aussi par GET /api/factures (`refusLivraison`, ./enTete.ts, avecSignaux) : l'écran le montre sans demander de confirmer.
export function refusLivraisonLocation(piece: Pick<BrouillonLivraison, 'statut' | 'origine' | 'locationFinancee'>, livraisonDeBiens: boolean): string | null {
  if (piece.statut !== 'BROUILLON' || piece.origine !== 'HORS_AFFAIRE' || !livraisonDeBiens) return null;
  if (!piece.locationFinancee || piece.locationFinancee.siteLivraisonId) return null;
  return piece.locationFinancee.statut === 'ACTIF' ? REFUS_EMISSION_SANS_SITE_LIVRAISON : REFUS_EMISSION_SANS_SITE_CLOTUREE;
}
// Lecture propre au rappel : lien, site de livraison et locations non annulées dont le client est le financeur.
export const SELECTION_SIGNAL_LIVRAISON = {
  categorieOperation: true, lignes: { select: { nature: true } },
  locationFinancee: { select: { siteLivraisonId: true, statut: true } },
} as const;
// À joindre à la lecture du client de la pièce (client.select).
export const SELECTION_FINANCEUR_LIVRAISON = {
  financeur: { select: { _count: { select: { contratsRecurrents: { where: { statut: { not: 'ANNULE' } } } } } } },
} as const;
