import type express from 'express';
import { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { auteurJournalSav } from '../interventions/metier';

// ---------------------------------------------------------------------------
// Journal des clients (réponse 3 de Nelson du 05-12-2026 : « Journal des clients : la désactivation et la
// réactivation ne sont tracées nulle part. Je dit oui à un journal. »). Lecture retenue, à corriger par Nelson si
// besoin : la désactivation et la réactivation d'une fiche y entrent, ainsi que, depuis le lot FE-1c, chaque changement
// de son identité fiscale (fiche FE-1, « chaque changement est journalisé »). Elles s'écrivent dans le journal des
// chantiers, interventions et contrats (ajout seul, horodaté par la base, compte auteur obligatoire, sans purge),
// sous le parent `clientId` et la cible `CLIENT`, dans la transaction de l'écriture : sans la trace, le changement n'a
// pas lieu (#181). Un appel qui ne change ni `actif` ni l'identité fiscale n'écrit rien ; la création d'un client ou
// d'un site n'est pas journalisée.
// ---------------------------------------------------------------------------

// Choix par défaut, à confirmer (règle 5, le plus restrictif) : une clé d'intégration ne désactive ni ne réactive une
// fiche (403), comme elle ne touche pas une main d'œuvre (REFUS_CLE_MAIN_OEUVRE) : le journal exige un compte auteur
// (décision de Nelson du 22-10-2026) et l'identité d'une clé n'est montrée qu'au super administrateur.
export const REFUS_CLE_ACTIVATION_CLIENT = 'Une clé d’intégration ne désactive ni ne réactive une fiche client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.';
// Choix par défaut, à confirmer : un client se crée actif (une création désactivée échapperait au journal).
export const REFUS_CREATION_CLIENT_DESACTIVE = 'Un client se crée actif : désactivez sa fiche ensuite, depuis la fiche.';

// Choix par défaut 13 du cadrage FE-1c, à confirmer (même motif) : une clé d'intégration crée un client avec son identité
// fiscale et un site avec son code pays (la création n'est pas journalisée), mais ne modifie ni le type, ni le SIREN, ni le
// SIRET, ni la TVA, ni l'adresse électronique de facturation d'un client, ni le code pays d'un site (403). Un renvoi des
// mêmes valeurs, après normalisation, reste accepté. Changement de comportement : une clé `clients:write` modifiait le SIREN
// et la TVA avant le lot (docs/MODELE-DROITS-COMPTES.md).
export const REFUS_CLE_IDENTITE_FISCALE = 'Une clé d’intégration ne modifie pas l’identité fiscale d’un client (type, SIREN, SIRET, TVA, adresse électronique de facturation, code pays d’un site) : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.';
export class RefusCleIdentiteFiscale extends Error {
  constructor() { super(REFUS_CLE_IDENTITE_FISCALE); }
}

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

// Changement d'identité fiscale (lot FE-1c), action MODIFICATION_IDENTITE_FISCALE : `avant` et `apres` ne portent que les
// données changées, avec leurs valeurs enregistrées ; pour le code pays d'un site, `{ siteId, codePays }`.
export async function journaliserIdentiteFiscaleClient(tx: Prisma.TransactionClient, req: AuthRequest, clientId: string, avant: Record<string, string | null>, apres: Record<string, string | null>) {
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId,
    cible: 'CLIENT', cibleId: clientId, action: 'MODIFICATION_IDENTITE_FISCALE',
    ...auteurJournalSav(req),
    avant, apres,
    motif: null,
  } });
}
