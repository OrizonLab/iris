import type express from 'express';
import { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { auteurJournalSav } from '../interventions/metier';
import { SITE_FACTURATION_ORDRE } from '../factures/metier';

// ---------------------------------------------------------------------------
// Journal des clients (réponse 3 de Nelson du 05-12-2026 : « Journal des clients : la désactivation et la
// réactivation ne sont tracées nulle part. Je dit oui à un journal. »). Lecture retenue, à corriger par Nelson si
// besoin : la désactivation et la réactivation d'une fiche y entrent, ainsi que, depuis le lot FE-1c, chaque changement
// de son identité fiscale (fiche FE-1, « chaque changement est journalisé »). Elles s'écrivent dans le journal des
// chantiers, interventions et contrats (ajout seul, horodaté par la base, compte auteur obligatoire, sans purge),
// sous le parent `clientId` et la cible `CLIENT`, dans la transaction de l'écriture : sans la trace, le changement n'a
// pas lieu (#181). Un appel qui ne change ni `actif` ni l'identité fiscale n'écrit rien ; la création d'un client ou
// d'un site n'est pas journalisée, sauf, depuis le lot FE-2a-1, celle d'un site qui change le pays du site de facturation
// retenu du client (#801, plus bas).
// ---------------------------------------------------------------------------

// Choix par défaut, à confirmer (règle 5, le plus restrictif) : une clé d'intégration ne désactive ni ne réactive une
// fiche (403), comme elle ne touche pas une main d'œuvre (REFUS_CLE_MAIN_OEUVRE) : le journal exige un compte auteur
// (décision de Nelson du 22-10-2026) et l'identité d'une clé n'est montrée qu'au super administrateur.
export const REFUS_CLE_ACTIVATION_CLIENT = 'Une clé d’intégration ne désactive ni ne réactive une fiche client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.';
// Choix par défaut, à confirmer : un client se crée actif (une création désactivée échapperait au journal).
export const REFUS_CREATION_CLIENT_DESACTIVE = 'Un client se crée actif : désactivez sa fiche ensuite, depuis la fiche.';

// Choix par défaut 13 du cadrage FE-1c, à confirmer (même motif) : une clé d'intégration crée un client avec son identité
// fiscale et un site avec son code pays (la création n'est pas journalisée ; sauf si elle change le pays du site de
// facturation retenu, refusé depuis FE-2a-1, #801, plus bas), mais ne modifie ni le type, ni le SIREN, ni le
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

// ---------------------------------------------------------------------------
// Pays du site de facturation (lot FE-2a-1, #801 ; point tranché confirmé par Nelson le 06-12-2026 : « une clé d'intégration
// ne peut plus changer le pays du site de facturation d'un client, et en session ce changement est journalisé »). Le site
// retenu est celui que copient l'émission d'une facture et la signature d'un devis (SITE_FACTURATION_ORDRE,
// documents/identiteClient.ts). La création et la modification d'un site le lisent avant et après leur écriture, dans leur
// transaction, sous le verrou du client (clients/routes.ts). Il y a changement quand le client avait déjà un site et que le
// code pays du site retenu après l'écriture diffère de celui du site retenu avant :
//   - une clé `clients:write` reçoit 403, et la transaction est annulée (choix par défaut, à confirmer) ;
//   - en session, une entrée CHANGEMENT_PAYS_FACTURATION, `avant` et `apres` `{ siteId, codePays }`, avec son auteur.
// Le premier site d'un client n'est pas un changement (aucun site avant) : il est permis à une clé, sans entrée. Un changement
// du site retenu sans changement de pays n'est ni refusé ni journalisé. Quand le site retenu reste le même et que seul son
// code change, la règle de FE-1c s'applique seule : refus REFUS_CLE_IDENTITE_FISCALE d'une clé avant toute écriture, entrée
// MODIFICATION_IDENTITE_FISCALE en session, sans seconde entrée.
// ---------------------------------------------------------------------------
export const REFUS_CLE_PAYS_FACTURATION = 'Une clé d’intégration ne change pas le pays du site de facturation d’un client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.';
export class RefusClePaysFacturation extends Error {
  constructor() { super(REFUS_CLE_PAYS_FACTURATION); }
}

export type SiteFacturationRetenu = { id: string; codePays: string } | null;

export function lireSiteFacturationRetenu(tx: Prisma.TransactionClient, clientId: string): Promise<SiteFacturationRetenu> {
  return tx.clientSite.findFirst({ where: { clientId }, orderBy: SITE_FACTURATION_ORDRE, select: { id: true, codePays: true } });
}

// Appelée dans la transaction de l'écriture du site, après elle : refuse (clé) ou journalise (session) un changement.
export async function suivrePaysFacturation(tx: Prisma.TransactionClient, req: express.Request, clientId: string, avant: SiteFacturationRetenu, apres: SiteFacturationRetenu) {
  if (!avant || !apres || avant.codePays === apres.codePays) return;
  // Même site retenu, code changé : seule la règle de FE-1c (clients/routes.ts, modifierSite).
  if (avant.id === apres.id) return;
  if (estCleIntegration(req)) throw new RefusClePaysFacturation();
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId,
    cible: 'CLIENT', cibleId: clientId, action: 'CHANGEMENT_PAYS_FACTURATION',
    ...auteurJournalSav(req as AuthRequest),
    avant: { siteId: avant.id, codePays: avant.codePays }, apres: { siteId: apres.id, codePays: apres.codePays },
    motif: null,
  } });
}
