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

// Abandon d'un brouillon de facture d'échéance d'un contrat récurrent (lot CR-S2 ; K-1b QN-5, réponse de Nelson du
// 13-12-2026, « QN-5: abandonn avec trace au journal » ; Q6 e B : « abandon d'un brouillon d'échéance, jamais numéroté,
// avec un motif journalisé. — L'échéance est libérée. »). Lecture retenue, à corriger par Nelson : un statut ABANDONNEE,
// final, qui étend le cycle des pièces du 19-10-2026 (#221). Le brouillon reste en base, sans numéro, avec son journal et
// ses échéances facturées, libérées par la base (facture_annulee_libere_echeances) : la période redevient à facturer, et le
// contrat se modifie de nouveau si aucune autre facture d'échéance n'existe (B1 du contrôle du cadrage). Aucune suppression :
// le journal est en ajout seul et le registre figé (migration 20261215180000_abandon_brouillon_echeance).
// - Comptes : ceux qui créent le brouillon d'échéance (requireGestionContratsRecurrents + requireGestionFactures : choix par
//   défaut C2, à confirmer), dans leur périmètre (pieceVisible : une pièce hors du périmètre de l'assistante technique lui
//   répond 404, B4 du contrôle du cadrage).
// - Ordre des refus : garde (403), motif (400), facture introuvable ou hors périmètre (404), autre pièce qu'un brouillon de
//   facture d'échéance (400), pièce qui n'est plus un brouillon (409).
// - Verrous (B3 du contrôle du cadrage) : la facture d'abord (FOR UPDATE, comme l'émission et la modification du brouillon),
//   puis le contrat récurrent (FOR SHARE, comme l'émission) : aucun parcours ne prend l'ordre inverse.
// - Brouillons d'échéance seuls (choix par défaut C4, à confirmer) : la voie d'un autre brouillon reste une question ouverte
//   (passation, section 3).
export const STATUT_ABANDONNEE = 'ABANDONNEE';
export const ACTION_ABANDON_BROUILLON = 'ABANDON_BROUILLON';
// Textes (choix par défaut C6, à confirmer). Motif : 3 à 500 caractères, sans caractère de contrôle (C3).
export const REFUS_MOTIF_ABANDON = 'Indiquez le motif de l’abandon du brouillon (3 à 500 caractères, sans caractère de contrôle).';
export const REFUS_ABANDON_NATURE = 'Seul un brouillon de facture d’échéance d’un contrat récurrent s’abandonne.';
export const REFUS_ABANDON_STATUT = 'Seul un brouillon s’abandonne : une facture émise s’annule par un avoir.';
export const REFUS_DEJA_ABANDONNE = 'Ce brouillon est déjà abandonné.';
// Refus propre au brouillon abandonné, pour les routes qui agissent sur une pièce (N7 du contrôle du cadrage).
export const REFUS_PIECE_ABANDONNEE = 'Ce brouillon a été abandonné : il ne se modifie plus et ne s’émet pas.';

const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };

export function enregistrerRouteAbandonBrouillon(app: Express): void {
  app.post('/api/factures/:id/abandon', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    const motif = texteSansControle((req.body ?? {}).motif, 3, 500);
    if (!motif) return res.status(400).json({ error: REFUS_MOTIF_ABANDON });
    try {
      const facture = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const piece = await tx.facture.findFirst({
          where: pieceVisible(paramId(req), req.user?.role),
          select: { id: true, type: true, origine: true, statut: true, numero: true, contratRecurrentId: true, echeanceDebut: true, engagementRestant: true, periodeDebut: true, periodeFin: true, contratRecurrent: { select: { libelle: true } }, echeancesFacturees: { select: { periodeDebut: true, periodeFin: true }, orderBy: { periodeDebut: 'asc' }, take: 1 } },
        });
        if (!piece) return refuser(404, 'Facture introuvable.');
        if (piece.type !== 'FACTURE' || piece.origine !== 'CONTRAT_RECURRENT' || !piece.contratRecurrentId) return refuser(400, REFUS_ABANDON_NATURE);
        if (piece.statut === STATUT_ABANDONNEE) return refuser(409, REFUS_DEJA_ABANDONNE);
        if (piece.statut !== 'BROUILLON' || piece.numero !== null) return refuser(409, REFUS_ABANDON_STATUT);
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${piece.contratRecurrentId} FOR SHARE`);
        await tx.facture.update({ where: { id: piece.id }, data: { statut: STATUT_ABANDONNEE } });
        const [echeance] = piece.echeancesFacturees;
        const periode = echeance ? ` du ${jourFr(dateSeuleEnJourCivil(echeance.periodeDebut))} au ${jourFr(dateSeuleEnJourCivil(echeance.periodeFin))}` : '';
        // Facture de l'engagement restant (lot K-3a-3a) : nommée comme telle, avec sa période couverte.
        const objet = piece.engagementRestant
          ? `engagement restant${piece.periodeDebut && piece.periodeFin ? ` du ${jourFr(dateSeuleEnJourCivil(piece.periodeDebut))} au ${jourFr(dateSeuleEnJourCivil(piece.periodeFin))}` : ''}`
          : `échéance${periode}`;
        await tx.journalFacture.create({ data: {
          factureId: piece.id, acteurId: req.user!.id, action: ACTION_ABANDON_BROUILLON,
          detail: `Brouillon abandonné, contrat ${piece.contratRecurrent?.libelle ?? ''}, ${objet} ; motif : ${motif}`,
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
