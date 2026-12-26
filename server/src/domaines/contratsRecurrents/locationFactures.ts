import { Prisma } from '@prisma/client';
import { siteCopieParPieceEmise } from '../clients/siteRenseigne';
import { facturesVisibles } from '../factures/droits';

// ---------------------------------------------------------------------------------------------------------------------------
// Location financée et facture au financeur (lot K-6d-1 ; réserve R-K6-3 de l'avis de l'expert-comptable sur le cadrage de
// K-6, issue #1049 : « lien entre le contrat de location et la facture au financeur, avec copie figée du site du locataire »).
// - Site de livraison : un site du client locataire (déclencheur contrat_recurrent_site_livraison), renseigné à la création ou
//   par la modification motivée. Une fois copié comme lieu par une facture émise liée, il ne se corrige plus tant que cette
//   facture n'est pas annulée par son avoir total : même règle que le site d'une intervention ou d'un contrat de maintenance
//   (carte V-2 choisie par Nelson le 15-12-2026, « Oui, avant toute facture émise », puis V-2/R, « Oui, après annulation » ;
//   clients/siteRenseigne.ts, siteCopieParPieceEmise). Le passage de vide à un site reste admis tant que la location est active (une
//   location clôturée ou annulée ne se modifie plus).
// - Annulation : refusée tant qu'une facture liée vit (brouillon, émise ou réglée), comme un contrat dont la facture de
//   l'engagement restant vit, ou un devis dont l'abonnement a une facture (réponse de Nelson du 24-12-2026, « Non, refusée
//   tant qu'une facture vit ») ; même garde en base (garder_annulation_location_facturee). La clôture reste admise.
// - Pièces de la fiche : factures et avoirs liés, filtrés par le périmètre des factures du compte (factures/droits.ts) ; le
//   refus d'annulation ne cite aucun numéro.
// Lus sous le verrou exclusif du contrat (verrouillerContratRecurrent), que l'émission d'une facture liée prend en partage
// (factures/metier.ts, refuserOrigineAnnulee) : correction, annulation et émission se sérialisent.
// ---------------------------------------------------------------------------------------------------------------------------

export const REFUS_SITE_LIVRAISON_INTROUVABLE = 'Site de livraison introuvable parmi les sites du client locataire.';
// Clôture d'une location financée sans site de livraison : refusée (réponse de Nelson du 26-12-2026, 13:28:01 UTC, à la carte
// « Location clôturée sans adresse : que faire, puisque l'émission sera bloquée ? » : « Refuser la clôture sans adresse » ;
// réserve R-1066-1 de l'avis de l'expert-comptable sur #1066). Une location clôturée ne se modifie plus : sans site, les
// factures de son matériel en livraison de biens seraient refusées sans remède (factures/locationFinancee.ts,
// refusLivraisonLocation). Refus de l'API (PATCH /api/contrats-recurrents/:id/statut) et garde en base
// (garder_cloture_location_site, migration 20261226140000_cloture_location_sans_site). L'annulation n'est pas visée.
export const REFUS_CLOTURE_LOCATION_SANS_SITE = 'Une location financée ne se clôture qu’avec son site de livraison : renseignez-le sur la location (« Modifier »), puis clôturez-la. Une location clôturée ne se modifie plus.';
export const REFUS_ANNULATION_LOCATION_FACTUREE = 'Cette location a une facture au financeur non annulée : retirez le lien de son brouillon (écran Factures), ou annulez par un avoir la facture émise. La location peut aussi se clôturer, une fois son site de livraison renseigné.';

export async function siteDuLocataire(tx: Prisma.TransactionClient, siteId: string, clientId: string): Promise<boolean> {
  return (await tx.clientSite.count({ where: { id: siteId, clientId } })) > 0;
}

// Le site actuel a-t-il été copié comme lieu par une facture émise, liée à la location, non annulée ?
export function siteLivraisonCopie(tx: Prisma.TransactionClient, locationId: string): Promise<boolean> {
  return siteCopieParPieceEmise(tx, { locationFinanceeId: locationId });
}

export async function locationAUneFactureVivante(tx: Prisma.TransactionClient, locationId: string): Promise<boolean> {
  return (await tx.facture.count({ where: { locationFinanceeId: locationId, type: 'FACTURE', statut: { notIn: ['ANNULEE', 'ABANDONNEE'] } } })) > 0;
}

// Factures et avoirs liés à la location, ceux que le compte voit, les plus anciens d'abord.
export async function piecesDuFinanceur(tx: Pick<Prisma.TransactionClient, 'facture'>, locationId: string, role: string | undefined | null) {
  return tx.facture.findMany({
    where: { AND: [{ locationFinanceeId: locationId }, facturesVisibles(role)] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, numero: true, type: true, statut: true, dateEmission: true },
  });
}
