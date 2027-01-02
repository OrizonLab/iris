import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents, requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { dateSeuleEnJourCivil } from '../../commun/dates';
import { texteSansControle } from '../contratsRecurrents/metier';
import { jourFr } from '../contratsRecurrents/facturationCalcul';
import { FactureRattachementRefuse, factureInclude } from './metier';
import { pieceVisible } from './droits';

// Abandon d'un brouillon de facture (lot CR-S2 pour le brouillon d'échéance ; K-1b QN-5, réponse de Nelson du 13-12-2026,
// « QN-5: abandonn avec trace au journal » ; Q6 e B : « abandon d'un brouillon d'échéance, jamais numéroté, avec un motif
// journalisé. — L'échéance est libérée. »). Étendu à tout brouillon de facture, de toute origine, par le lot V1 de #352
// (réponse de Nelson du 02-01-2027 à la carte A, « Oui, tout brouillon, motif au journal » ; cadrage v2 de #352, section 2).
// Lecture retenue, à corriger par Nelson : un statut ABANDONNEE, final, qui étend le cycle des pièces du 19-10-2026 (#221).
// Le brouillon reste en base, sans numéro, avec son journal : aucune suppression (journal en ajout seul ; avis de
// l'expert-comptable sur #352, V4 défavorable). Un brouillon d'échéance libère ses échéances facturées par la base
// (facture_annulee_libere_echeances) : la période redevient à facturer, et le contrat se modifie de nouveau si aucune autre
// facture d'échéance n'existe (B1 du contrôle du cadrage de CR-S2). Un autre brouillon ne compte plus comme facture de son
// origine : la facture au temps passé de l'intervention se refait (FACTURE_VIVANTE et index Facture_temps_passe_unique,
// ./repere.ts), et le repère « déjà facturée » ne le compte plus (lecture retenue de la réponse 2 d'AT-4 du 09-11-2026, à
// confirmer : un brouillon abandonné n'est pas une facture). Le refus du changement de client d'une affaire le compte encore,
// comme une facture annulée (écart déclaré, N9 du contrôle du cadrage de #352).
// - Comptes (choix par défaut, à confirmer ; C2 du contrôle du cadrage de #352, voie (a)) : les deux gardes de CR-S2 restent,
//   pour toute origine (requireGestionContratsRecurrents + requireGestionFactures, qui couvrent aujourd'hui les mêmes comptes),
//   dans leur périmètre (pieceVisible : une pièce hors du périmètre de l'assistante technique lui répond 404).
// - Ordre des refus : garde (403), motif (400), facture introuvable ou hors périmètre (404), avoir (400), pièce qui n'est plus
//   un brouillon (409).
// - Verrous (B3 du contrôle du cadrage de CR-S2, N6 de celui de #352) : la facture d'abord (FOR UPDATE, comme l'émission et la
//   modification du brouillon), puis son origine (FOR SHARE, comme l'émission) : aucun parcours ne prend l'ordre inverse.
// - Journal de la facture seul, aucune entrée au journal de l'origine (C3 de CR-S2, choix par défaut, à confirmer) ; le détail
//   nomme l'origine par sa référence (avis de l'expert-comptable sur #352, § 5).
export const STATUT_ABANDONNEE = 'ABANDONNEE';
export const ACTION_ABANDON_BROUILLON = 'ABANDON_BROUILLON';
// Textes (choix par défaut C6, à confirmer). Motif : 3 à 500 caractères, sans caractère de contrôle (C3).
export const REFUS_MOTIF_ABANDON = 'Indiquez le motif de l’abandon du brouillon (3 à 500 caractères, sans caractère de contrôle).';
export const REFUS_ABANDON_NATURE = 'Un avoir ne s’abandonne pas : seul un brouillon de facture s’abandonne.';
export const REFUS_ABANDON_STATUT = 'Seul un brouillon s’abandonne : une facture émise s’annule par un avoir.';
export const REFUS_DEJA_ABANDONNE = 'Ce brouillon est déjà abandonné.';
// Refus propre au brouillon abandonné, pour les routes qui agissent sur une pièce (N7 du contrôle du cadrage).
export const REFUS_PIECE_ABANDONNEE = 'Ce brouillon a été abandonné : il ne se modifie plus et ne s’émet pas.';
// Renvoi à l'abandon des refus d'une origine annulée, à l'émission seulement (C3 du contrôle du cadrage de #352).
export const SUITE_ORIGINE_ANNULEE_EMISSION = 'Ce brouillon ne s’émettra plus : abandonnez-le.';

const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };

type PieceAbandonnee = {
  origine: string; tempsPasse: boolean; interventionId: string | null; chantierId: string | null; contratMaintenanceId: string | null;
  contratRecurrentId: string | null; locationFinanceeId: string | null;
  intervention: { reference: string } | null; chantier: { nom: string } | null; contratMaintenance: { titre: string } | null;
  locationFinancee: { libelle: string } | null;
};

// Origine lue en partage après la facture (même ordre que l'émission, refuserOrigineAnnulee, ./metier.ts).
async function verrouillerOrigine(tx: Prisma.TransactionClient, piece: PieceAbandonnee): Promise<void> {
  if (piece.origine === 'CONTRAT_RECURRENT' && piece.contratRecurrentId) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${piece.contratRecurrentId} FOR SHARE`);
  } else if (piece.origine === 'INTERVENTION' && piece.interventionId) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Intervention" WHERE "id" = ${piece.interventionId} FOR SHARE`);
  } else if (piece.origine === 'CHANTIER' && piece.chantierId) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Chantier" WHERE "id" = ${piece.chantierId} FOR SHARE`);
  } else if (piece.origine === 'CONTRAT' && piece.contratMaintenanceId) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratMaintenance" WHERE "id" = ${piece.contratMaintenanceId} FOR SHARE`);
  } else if (piece.locationFinanceeId) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${piece.locationFinanceeId} FOR SHARE`);
  }
}

// Origine nommée au journal, hors facture d'échéance (dont le détail reste celui de CR-S2).
function origineAuJournal(piece: PieceAbandonnee): string {
  if (piece.origine === 'INTERVENTION') return `intervention ${piece.intervention?.reference ?? ''}${piece.tempsPasse ? ', au temps passé' : ''}`;
  if (piece.origine === 'CHANTIER') return `affaire ${piece.chantier?.nom ?? ''}`;
  if (piece.origine === 'CONTRAT') return `contrat de maintenance ${piece.contratMaintenance?.titre ?? ''}`;
  return `hors affaire${piece.locationFinancee ? `, location financée ${piece.locationFinancee.libelle}` : ''}`;
}

export function enregistrerRouteAbandonBrouillon(app: Express): void {
  app.post('/api/factures/:id/abandon', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    const motif = texteSansControle((req.body ?? {}).motif, 3, 500);
    if (!motif) return res.status(400).json({ error: REFUS_MOTIF_ABANDON });
    try {
      const facture = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const piece = await tx.facture.findFirst({
          where: pieceVisible(paramId(req), req.user?.role),
          select: {
            id: true, type: true, origine: true, statut: true, numero: true, tempsPasse: true, interventionId: true, chantierId: true, contratMaintenanceId: true,
            contratRecurrentId: true, locationFinanceeId: true, echeanceDebut: true, engagementRestant: true, periodeDebut: true, periodeFin: true,
            contratRecurrent: { select: { libelle: true } }, intervention: { select: { reference: true } }, chantier: { select: { nom: true } },
            contratMaintenance: { select: { titre: true } }, locationFinancee: { select: { libelle: true } },
            echeancesFacturees: { select: { periodeDebut: true, periodeFin: true }, orderBy: { periodeDebut: 'asc' }, take: 1 },
          },
        });
        if (!piece) return refuser(404, 'Facture introuvable.');
        if (piece.type !== 'FACTURE') return refuser(400, REFUS_ABANDON_NATURE);
        if (piece.statut === STATUT_ABANDONNEE) return refuser(409, REFUS_DEJA_ABANDONNE);
        if (piece.statut !== 'BROUILLON' || piece.numero !== null) return refuser(409, REFUS_ABANDON_STATUT);
        await verrouillerOrigine(tx, piece);
        await tx.facture.update({ where: { id: piece.id }, data: { statut: STATUT_ABANDONNEE } });
        let objet: string;
        if (piece.origine === 'CONTRAT_RECURRENT' && piece.contratRecurrentId) {
          const [echeance] = piece.echeancesFacturees;
          const periode = echeance ? ` du ${jourFr(dateSeuleEnJourCivil(echeance.periodeDebut))} au ${jourFr(dateSeuleEnJourCivil(echeance.periodeFin))}` : '';
          // Facture de l'engagement restant (lot K-3a-3a) : nommée comme telle, avec sa période couverte.
          const echeanceOuEngagement = piece.engagementRestant
            ? `engagement restant${piece.periodeDebut && piece.periodeFin ? ` du ${jourFr(dateSeuleEnJourCivil(piece.periodeDebut))} au ${jourFr(dateSeuleEnJourCivil(piece.periodeFin))}` : ''}`
            : `échéance${periode}`;
          objet = `contrat ${piece.contratRecurrent?.libelle ?? ''}, ${echeanceOuEngagement}`;
        } else {
          objet = origineAuJournal(piece);
        }
        await tx.journalFacture.create({ data: {
          factureId: piece.id, acteurId: req.user!.id, action: ACTION_ABANDON_BROUILLON,
          detail: `Brouillon abandonné, ${objet} ; motif : ${motif}`,
        } });
        return tx.facture.findUniqueOrThrow({ where: { id: piece.id }, include: factureInclude });
      });
      return res.json(decimalToNumber(facture));
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Abandon du brouillon impossible.' });
    }
  });
}
