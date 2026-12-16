import type express from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { paramId } from '../../http/requete';
import { auteurJournalSav } from '../interventions/metier';

// ---------------------------------------------------------------------------
// Journal du cycle de vie d'un devis (question de la passation relevée par le lot 6a-3 bis, #315 ; réponse de Nelson du
// 13-12-2026, « ok pour toutes tes recommandations », recommandation « on journalise le cycle de vie d'un devis » ; lecture
// retenue, à corriger par Nelson si besoin : « on journalise les changements de statut (auteur, date, statut avant et
// après), y compris « Marquer envoyé », « Repasser en brouillon » et le passage à « envoyé » par la messagerie »).
//
// Chaque changement effectif du statut d'un devis s'écrit dans le journal des chantiers, interventions et contrats (ajout
// seul, horodaté par la base, compte auteur obligatoire, sans purge), sous le parent `devisId` et la cible `DEVIS`, action
// `CHANGEMENT_STATUT`, avec le statut avant et après et, pour une annulation, son motif. L'entrée s'écrit dans la
// transaction du changement, sous le verrou du devis : sans la trace, le changement n'a pas lieu (#181). Cinq chemins
// changent le statut : la route de statut (« Marquer envoyé », « Repasser en brouillon », « Refuser », « Attendre
// l'acompte »), la signature, l'envoi d'un brouillon (messagerie ou Microsoft 365), le constat de l'acompte et
// l'annulation. La création, la révision et la duplication font naître un brouillon et ne sont pas journalisées ; la
// modification et la conversion ne changent pas le statut (lecture stricte de la décision, choix par défaut, à confirmer).
// ---------------------------------------------------------------------------

// Choix par défaut, à confirmer (règle 5, le plus restrictif) : une clé d'intégration ne change pas le statut d'un devis
// (403, avant toute validation), comme elle ne désactive pas une fiche client (REFUS_CLE_ACTIVATION_CLIENT) : le journal
// exige un compte auteur (décision de Nelson du 22-10-2026). Changement de comportement : une clé `devis:write` changeait
// ce statut par `/api/v1` avant le lot (docs/MODELE-DROITS-COMPTES.md).
export const REFUS_CLE_STATUT_DEVIS = 'Une clé d’intégration ne change pas le statut d’un devis : le journal des devis exige un compte auteur. Réservé aux porteurs du droit d’écrire les devis, en session.';

export const estCleIntegration = (req: express.Request) => !!(req as ApiRequest).apiKey;

export async function journaliserStatutDevis(tx: Prisma.TransactionClient, req: AuthRequest, devisId: string, avant: string, apres: string, motif?: string | null) {
  if (avant === apres) return;
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId: null, devisId,
    cible: 'DEVIS', cibleId: devisId, action: 'CHANGEMENT_STATUT',
    ...auteurJournalSav(req),
    avant: { statut: avant }, apres: { statut: apres },
    motif: motif || null,
  } });
}

// Champs exposés d'une entrée : ni l'identifiant du compte auteur, ni les parents des autres journaux.
const ENTREE_JOURNAL_DEVIS = { id: true, action: true, auteurNom: true, avant: true, apres: true, motif: true, createdAt: true } as const;

// Lecture du journal d'un devis, du plus récent au plus ancien. En session, avec le droit de lecture des devis, comme le
// journal de ses envois (GET /api/devis/:id/envois).
export const lireJournalDevis: express.RequestHandler = async (req, res) => {
  try {
    const devis = await prisma.devis.findUnique({ where: { id: paramId(req) }, select: { id: true } });
    if (!devis) return void res.status(404).json({ error: 'Devis introuvable.' });
    const entrees = await prisma.journalSaisieChantier.findMany({
      where: { devisId: devis.id, cible: 'DEVIS' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: ENTREE_JOURNAL_DEVIS,
    });
    res.json(entrees);
  } catch (error) {
    console.error('Journal du devis :', error);
    res.status(500).json({ error: 'Lecture du journal du devis impossible.' });
  }
};
