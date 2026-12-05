import type express from 'express';
import { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { auteurJournalSav } from '../interventions/metier';

// ---------------------------------------------------------------------------
// Journal des clients (réponse 3 de Nelson du 05-12-2026 : « Journal des clients : la désactivation et la
// réactivation ne sont tracées nulle part. Je dit oui à un journal. »). Lecture retenue, à corriger par Nelson si
// besoin : seules la désactivation et la réactivation d'une fiche y entrent. Elles s'écrivent dans le journal des
// chantiers, interventions et contrats (ajout seul, horodaté par la base, compte auteur obligatoire, sans purge),
// sous le parent `clientId` et la cible `CLIENT`, dans la transaction qui change `actif` : sans la trace, le
// changement n'a pas lieu (#181). Un appel qui ne change pas `actif` n'écrit rien.
// ---------------------------------------------------------------------------

// Choix par défaut, à confirmer (règle 5, le plus restrictif) : une clé d'intégration ne désactive ni ne réactive une
// fiche (403), comme elle ne touche pas une main d'œuvre (REFUS_CLE_MAIN_OEUVRE) : le journal exige un compte auteur
// (décision de Nelson du 22-10-2026) et l'identité d'une clé n'est montrée qu'au super administrateur.
export const REFUS_CLE_ACTIVATION_CLIENT = 'Une clé d’intégration ne désactive ni ne réactive une fiche client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.';
// Choix par défaut, à confirmer : un client se crée actif (une création désactivée échapperait au journal).
export const REFUS_CREATION_CLIENT_DESACTIVE = 'Un client se crée actif : désactivez sa fiche ensuite, depuis la fiche.';

export const estCleIntegration = (req: express.Request) => !!(req as ApiRequest).apiKey;

export async function journaliserActivationClient(tx: Prisma.TransactionClient, req: AuthRequest, clientId: string, actif: boolean) {
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId,
    cible: 'CLIENT', cibleId: clientId, action: actif ? 'REACTIVATION' : 'DESACTIVATION',
    ...auteurJournalSav(req),
    avant: { actif: !actif }, apres: { actif },
    motif: null,
  } });
}
