import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { FactureInvalideError, decimalToNumber } from '../../commun/montants';
import { FactureRattachementRefuse, factureInclude } from './metier';
import { pieceVisible } from './droits';
import { REFUS_PIECE_ABANDONNEE, STATUT_ABANDONNEE } from './abandon';
import { REFUS_CAS_TAUX, REFUS_PLUSIEURS_CAS, detailModificationLigne, exigerCasChoisissables, lireCasLigne, lireUniteLigne, plusieursCas } from './lignesTva';

// Unité et cas de TVA à 0 % d'une ligne d'un brouillon, de toute origine, facture d'échéance comprise (lot FE-2b-1 ; cadrage
// FE-2b v3 du 13-12-2026, § 2.3, critère C7). Rien d'autre ne se modifie ici : les montants, la quantité, le taux, la
// désignation et la nature restent ceux de la création. La route lève, pour ces deux colonnes seulement, la règle de K-1b
// selon laquelle seules les mentions d'un brouillon d'échéance se modifient (PATCH /api/factures/:id/brouillon, inchangée).
// Ordre (contrôle N5, comme contratsRecurrents/facturation.ts) : verrou de la pièce, dans le périmètre du lecteur, et ligne
// de cette pièce (404 sinon) ; statut (409) ; cas sur une ligne à 0 % seulement (400) ; un cas par facture (Q1 A, 409) ; cas
// lu en partage et actif (400) ; ligne inchangée (409). Journal de la facture : MODIFICATION_BROUILLON_LIGNE, avant et après
// dans le détail.
const CHAMPS_LIGNE = ['unite', 'casTvaZeroId'] as const;

class RefusLigne extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}
function refuser(statut: number, message: string): never { throw new RefusLigne(statut, message); }

export function enregistrerRoutesLignesFacture(app: Express): void {
  app.patch('/api/factures/:id/lignes/:ligneId', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const corps = (req.body !== null && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
      const cles = Object.keys(corps);
      if (cles.some((cle) => !(CHAMPS_LIGNE as readonly string[]).includes(cle))) refuser(400, 'Seules l’unité et le cas de TVA à 0 % d’une ligne de brouillon se modifient ici.');
      if (!cles.length) refuser(400, 'Aucune modification : indiquez l’unité ou le cas de TVA à 0 % de la ligne.');
      const unite = 'unite' in corps ? lireUniteLigne(corps.unite) : undefined;
      const casTvaZeroId = 'casTvaZeroId' in corps ? lireCasLigne(corps.casTvaZeroId) : undefined;
      const ligneId = String(req.params.ligneId);
      const facture = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`);
        const piece = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), include: { lignes: { orderBy: { ordre: 'asc' } } } });
        if (!piece) return refuser(404, 'Facture introuvable.');
        const ligne = piece.lignes.find((l) => l.id === ligneId);
        if (!ligne) return refuser(404, 'Ligne introuvable sur cette facture.');
        if (piece.statut === STATUT_ABANDONNEE) refuser(409, REFUS_PIECE_ABANDONNEE);
        if (piece.statut !== 'BROUILLON') refuser(409, 'Seul un brouillon se modifie.');
        const apres = { unite: unite === undefined ? ligne.unite : unite, casTvaZeroId: casTvaZeroId === undefined ? ligne.casTvaZeroId : casTvaZeroId };
        if (apres.casTvaZeroId !== null && !ligne.tauxTva.isZero()) refuser(400, REFUS_CAS_TAUX);
        if (plusieursCas(piece.lignes.map((l) => (l.id === ligne.id ? { ...l, casTvaZeroId: apres.casTvaZeroId } : l)))) refuser(409, REFUS_PLUSIEURS_CAS);
        if (apres.casTvaZeroId !== null && apres.casTvaZeroId !== ligne.casTvaZeroId) await exigerCasChoisissables(tx, [apres.casTvaZeroId]);
        if (apres.unite === ligne.unite && apres.casTvaZeroId === ligne.casTvaZeroId) refuser(409, 'La ligne est inchangée.');
        const ids = [ligne.casTvaZeroId, apres.casTvaZeroId].filter((id): id is string => id !== null);
        const libelles = new Map((await tx.casTvaZero.findMany({ where: { id: { in: ids } }, select: { id: true, libelle: true } })).map((c) => [c.id, c.libelle]));
        const libelle = (id: string | null) => (id === null ? null : libelles.get(id) ?? id);
        await tx.factureLigne.update({ where: { id: ligne.id }, data: apres });
        await tx.journalFacture.create({ data: {
          factureId: piece.id, acteurId: req.user!.id, action: 'MODIFICATION_BROUILLON_LIGNE',
          detail: detailModificationLigne(ligne.ordre, { unite: ligne.unite, cas: libelle(ligne.casTvaZeroId) }, { unite: apres.unite, cas: libelle(apres.casTvaZeroId) }),
        } });
        return tx.facture.findUniqueOrThrow({ where: { id: piece.id }, include: factureInclude });
      });
      res.json(decimalToNumber(facture));
    } catch (error) {
      if (error instanceof RefusLigne || error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      if (error instanceof FactureInvalideError) return res.status(400).json({ error: error.message });
      res.status(500).json({ error: 'Modification de la ligne impossible.' });
    }
  });
}
