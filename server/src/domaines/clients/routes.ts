import express from 'express';
import { Prisma } from '@prisma/client';
import type { Express } from 'express';
import { prisma, transactionVerifiee } from '../../db';
import { ROLE_TECHNICIEN } from '../../droits/roles';
import { requirePermission } from '../../droits/permissions';
import { perimetreChantiers } from '../../droits/perimetres';
import { type AuthRequest, requireAuth } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { paramId } from '../../http/requete';
import { routeMixte } from '../../http/routes-mixtes';
import { requireGestionClients } from '../../http/gardes';
import {
  ClientSaisieError, type IdentiteFiscaleClient, changementIdentiteFiscale, clientPayload, contactPayload, etatFinalIdentite,
  messageContrainteClient, sitePayload, toucheEtatFinalIdentite, verifierIdentiteFiscaleClient,
} from './metier';
import { listerEquipementsClient, creerEquipementClient, archiverEquipementClient } from './equipements';
import {
  REFUS_CLE_ACTIVATION_CLIENT, REFUS_CREATION_CLIENT_DESACTIVE, RefusCleIdentiteFiscale, RefusClePaysFacturation, estCleIntegration,
  journaliserActivationClient, journaliserIdentiteFiscaleClient, lireSiteFacturationRetenu, suivrePaysFacturation,
} from './journal';

// --- Référentiel Clients natif Iris ---
// Les handlers sont écrits UNE fois puis montés sur deux portes d'entrée (cf. routeMixte
// plus bas) : l'interface, pour une session (lectures avec clients:read ; écritures et parc pour
// l'administration et l'assistante technique, cf. requireGestionClients), et /api/v1, pour une clé
// d'intégration porteuse du bon scope. Un agent et un humain appliquent ainsi exactement
// les mêmes règles de validation — il n'existe pas de « chemin agent » plus permissif.
const clientDetailInclude = {
  contacts: { orderBy: [{ principal: 'desc' as const }, { nom: 'asc' as const }] },
  sites: { orderBy: [{ principal: 'desc' as const }, { nom: 'asc' as const }] },
};

function clientApiError(res: express.Response, error: unknown) {
  if ((error as { code?: string })?.code === 'P2002') {
    return res.status(409).json({ error: 'Ce SIREN, ce siège social ou cette adresse de facturation est déjà pris pour ce client.' });
  }
  if ((error as { code?: string })?.code === 'P2025') {
    return res.status(404).json({ error: 'Enregistrement introuvable.' });
  }
  if (error instanceof ClientSaisieError) return res.status(400).json({ error: error.message });
  if (error instanceof RefusCleIdentiteFiscale || error instanceof RefusClePaysFacturation) return res.status(403).json({ error: error.message });
  // Filet des contraintes de la base (identité fiscale du client, code pays d'un site), si une écriture passait le
  // contrôle de l'API : le refus garde un message clair.
  const contrainte = error instanceof Error ? messageContrainteClient(error.message) : null;
  if (contrainte) return res.status(400).json({ error: contrainte });
  const message = error instanceof Error ? error.message : 'Erreur client.';
  const saisie = message.startsWith('Champ client invalide') || message.includes('obligatoire') || message.includes('SIREN');
  return res.status(saisie ? 400 : 500).json({ error: saisie ? message : 'Erreur client.' });
}

// Recherche plein texte simple sur la raison sociale, le nom commercial et le SIREN.
function clientRecherche(q: string) {
  if (!q) return {};
  return {
    OR: [
      { raisonSociale: { contains: q, mode: 'insensitive' as const } },
      { nomCommercial: { contains: q, mode: 'insensitive' as const } },
      { siren: { contains: q } },
    ],
  };
}

// Un technicien ne consulte que les clients actifs : les fiches désactivées lui sont fermées,
// en liste comme à l'unité (décision de Nelson du 14-10-2026). Une clé d'intégration les lit. Sans
// compte ni clé, clients actifs seulement : la règle se ferme au lieu de s'ouvrir (#672 ; invariant de
// droits, règle 5, choix par défaut, à confirmer ; inatteignable aujourd'hui). Exportée pour ses tests.
export function clientsActifsSeulement(req: express.Request): boolean {
  if ((req as ApiRequest).apiKey) return false;
  const user = (req as AuthRequest).user;
  if (!user) return true;
  return user.role === ROLE_TECHNICIEN;
}

const listerClients: express.RequestHandler = async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const actif = req.query.actif === 'false' && !clientsActifsSeulement(req) ? false : true;
  try {
    const requete = { where: { actif, ...clientRecherche(q) }, orderBy: { raisonSociale: 'asc' as const }, take: 200 };
    // Réponse allégée des sélecteurs de client (`vue=selecteur`, lot « sélecteur de clients commun ») :
    // l'identifiant et la raison sociale seuls, mêmes clients, même ordre et même limite que la réponse
    // complète, sous le même droit. Sans `vue` (ou avec une autre valeur), la réponse est inchangée.
    const clients = req.query.vue === 'selecteur'
      ? await prisma.client.findMany({ ...requete, select: { id: true, raisonSociale: true } })
      : await prisma.client.findMany({ ...requete, include: clientDetailInclude });
    res.json({ clients });
  } catch (error) {
    clientApiError(res, error);
  }
};

const lireClient: express.RequestHandler = async (req, res) => {
  try {
    const client = await prisma.client.findUnique({ where: { id: paramId(req) }, include: clientDetailInclude });
    if (!client || (!client.actif && clientsActifsSeulement(req))) return res.status(404).json({ error: 'Client introuvable.' });
    res.json(client);
  } catch (error) {
    clientApiError(res, error);
  }
};

const creerClient: express.RequestHandler = async (req, res) => {
  try {
    const data = clientPayload((req.body ?? {}) as Record<string, unknown>, true);
    if (data.actif === false) throw new ClientSaisieError(REFUS_CREATION_CLIENT_DESACTIVE);
    res.status(201).json(await prisma.client.create({ data: data as never, include: clientDetailInclude }));
  } catch (error) {
    clientApiError(res, error);
  }
};

const modifierClient: express.RequestHandler = async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    // Journal des clients (./journal) : une clé d'intégration ne change pas `actif`, refus avant toute validation.
    if (estCleIntegration(req) && Object.prototype.hasOwnProperty.call(body, 'actif')) return res.status(403).json({ error: REFUS_CLE_ACTIVATION_CLIENT });
    const data = clientPayload(body);
    const id = paramId(req);
    const client = await transactionVerifiee(async tx => {
      // Fiche verrouillée : l'identité fiscale (type, SIREN, SIRET, TVA, adresse électronique de facturation) se contrôle sur
      // l'état final, requête et fiche réunies, sans qu'une modification concurrente s'intercale ; l'identité et `actif`
      // sont relus sous ce même verrou pour le journal des clients.
      const [actuel] = await tx.$queryRaw<Array<IdentiteFiscaleClient & { actif: boolean }>>`SELECT "typeClient", "siren", "siret", "tvaIntra", "adresseFacturationElectronique", "actif" FROM "Client" WHERE "id" = ${id} FOR UPDATE`;
      if (!actuel) return null;
      // Une clé d'intégration ne change pas l'identité fiscale (./journal) ; un renvoi des mêmes valeurs ne la change pas.
      const changement = changementIdentiteFiscale(data, actuel);
      if (changement && estCleIntegration(req)) throw new RefusCleIdentiteFiscale();
      if (toucheEtatFinalIdentite(data)) verifierIdentiteFiscaleClient(etatFinalIdentite(data, actuel));
      const maj = await tx.client.update({ where: { id }, data: data as never, include: clientDetailInclude });
      if (changement) await journaliserIdentiteFiscaleClient(tx, req as AuthRequest, id, changement.avant, changement.apres);
      if (typeof data.actif === 'boolean' && data.actif !== actuel.actif) await journaliserActivationClient(tx, req as AuthRequest, id, data.actif);
      return maj;
    });
    if (!client) return res.status(404).json({ error: 'Enregistrement introuvable.' });
    res.json(client);
  } catch (error) {
    clientApiError(res, error);
  }
};

// Désactivation, jamais suppression : un client porte un historique (chantiers, parc
// installé) qu'une suppression rendrait orphelin. Elle s'écrit au journal des clients dans sa transaction, sous le
// verrou de la fiche ; une fiche déjà désactivée est renvoyée telle quelle, sans écriture. Refusée à une clé
// d'intégration (./journal).
const desactiverClient: express.RequestHandler = async (req, res) => {
  try {
    if (estCleIntegration(req)) return res.status(403).json({ error: REFUS_CLE_ACTIVATION_CLIENT });
    const id = paramId(req);
    const client = await transactionVerifiee(async tx => {
      const [actuel] = await tx.$queryRaw<Array<{ actif: boolean }>>`SELECT "actif" FROM "Client" WHERE "id" = ${id} FOR UPDATE`;
      if (!actuel) return null;
      if (!actuel.actif) return tx.client.findUniqueOrThrow({ where: { id } });
      const maj = await tx.client.update({ where: { id }, data: { actif: false } });
      await journaliserActivationClient(tx, req as AuthRequest, id, false);
      return maj;
    });
    if (!client) return res.status(404).json({ error: 'Enregistrement introuvable.' });
    res.json(client);
  } catch (error) {
    clientApiError(res, error);
  }
};

// Drapeaux uniques par client (contact principal ; siège social, site de facturation et site
// principal) : poser le drapeau retire l'ancien. Le retrait et l'écriture du contact ou du site
// sont validés ensemble (#306) : un refus (404, base) ne fait perdre aucun drapeau, et une lecture
// concurrente, comme l'émission d'une facture ou la signature d'un devis qui copie l'adresse de
// facturation, ne voit jamais l'état intermédiaire. Le verrou du client, pris en tête de
// transaction, fait passer l'une après l'autre deux écritures simultanées sur un même client.
// READ COMMITTED explicite, comme ISOLATION_RETRAIT : après l'attente du verrou, chaque requête
// voit l'écriture qui vient d'aboutir (en REPEATABLE READ, l'instantané pris avant l'attente
// l'ignorerait, et la seconde écriture échouerait).
const ISOLATION_CLIENT = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };
const verrouillerClient = (tx: Prisma.TransactionClient, clientId: string) => tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;

const creerContact: express.RequestHandler = async (req, res) => {
  const clientId = String(req.params.clientId);
  try {
    const data = contactPayload((req.body ?? {}) as Record<string, unknown>, true);
    const contact = await transactionVerifiee(async tx => {
      await verrouillerClient(tx, clientId);
      // Un seul contact principal par client : poser le drapeau retire l'ancien.
      if (data.principal) await tx.clientContact.updateMany({ where: { clientId }, data: { principal: false } });
      return tx.clientContact.create({ data: { ...data, clientId } as never });
    }, ISOLATION_CLIENT);
    res.status(201).json(contact);
  } catch (error) {
    clientApiError(res, error);
  }
};

const modifierContact: express.RequestHandler = async (req, res) => {
  const clientId = String(req.params.clientId);
  const id = paramId(req);
  try {
    const data = contactPayload((req.body ?? {}) as Record<string, unknown>);
    const contact = await transactionVerifiee(async tx => {
      await verrouillerClient(tx, clientId);
      // Existence vérifiée avant de retirer le drapeau aux autres contacts. Le clientId de l'URL
      // fait partie des filtres : on ne peut pas modifier le contact d'un autre client en
      // devinant son identifiant.
      if (!await tx.clientContact.findFirst({ where: { id, clientId }, select: { id: true } })) return null;
      if (data.principal) await tx.clientContact.updateMany({ where: { clientId, id: { not: id } }, data: { principal: false } });
      // Un corps sans champ modifiable n'écrit rien (count à 0) : 404, comme avant (#426).
      const maj = await tx.clientContact.updateMany({ where: { id, clientId }, data: data as never });
      if (!maj.count) return null;
      return tx.clientContact.findUnique({ where: { id } });
    }, ISOLATION_CLIENT);
    if (!contact) return res.status(404).json({ error: 'Contact introuvable.' });
    res.json(contact);
  } catch (error) {
    clientApiError(res, error);
  }
};

// Siège social et adresse de facturation sont uniques par client (index partiels
// PostgreSQL). Comme pour le contact principal, poser le drapeau retire l'ancien plutôt
// que de renvoyer un conflit que l'utilisateur devrait résoudre à la main. Toujours appelée
// dans la transaction de l'écriture du site, sous le verrou du client.
async function libererDrapeauxSite(tx: Prisma.TransactionClient, clientId: string, data: Record<string, unknown>, sauf?: string) {
  const exclure = sauf ? { id: { not: sauf } } : {};
  if (data.estSiegeSocial) await tx.clientSite.updateMany({ where: { clientId, ...exclure }, data: { estSiegeSocial: false } });
  if (data.estSiteFacturation) await tx.clientSite.updateMany({ where: { clientId, ...exclure }, data: { estSiteFacturation: false } });
  if (data.principal) await tx.clientSite.updateMany({ where: { clientId, ...exclure }, data: { principal: false } });
}

// Création et modification d'un site : le site de facturation retenu du client est lu avant et après l'écriture, dans sa
// transaction et sous le verrou du client ; une clé ne change pas son pays (403, rien n'est écrit), et ce changement
// s'écrit au journal des clients en session (#801, ./journal).
const creerSite: express.RequestHandler = async (req, res) => {
  const clientId = String(req.params.clientId);
  try {
    const data = sitePayload((req.body ?? {}) as Record<string, unknown>, true);
    const site = await transactionVerifiee(async tx => {
      await verrouillerClient(tx, clientId);
      const retenuAvant = await lireSiteFacturationRetenu(tx, clientId);
      await libererDrapeauxSite(tx, clientId, data);
      const cree = await tx.clientSite.create({ data: { ...data, clientId } as never });
      await suivrePaysFacturation(tx, req, clientId, retenuAvant, await lireSiteFacturationRetenu(tx, clientId));
      return cree;
    }, ISOLATION_CLIENT);
    res.status(201).json(site);
  } catch (error) {
    clientApiError(res, error);
  }
};

const modifierSite: express.RequestHandler = async (req, res) => {
  const clientId = String(req.params.clientId);
  const id = paramId(req);
  try {
    const data = sitePayload((req.body ?? {}) as Record<string, unknown>);
    const site = await transactionVerifiee(async tx => {
      await verrouillerClient(tx, clientId);
      // Existence vérifiée avant de retirer les drapeaux aux autres sites (même filtre par client) ; le code pays est relu
      // sous le verrou du client pour le journal des clients.
      const actuel = await tx.clientSite.findFirst({ where: { id, clientId }, select: { codePays: true } });
      if (!actuel) return null;
      // Le code pays fait partie de l'identité fiscale : une clé d'intégration ne le change pas (./journal).
      const changementPays = typeof data.codePays === 'string' && data.codePays !== actuel.codePays;
      if (changementPays && estCleIntegration(req)) throw new RefusCleIdentiteFiscale();
      const retenuAvant = await lireSiteFacturationRetenu(tx, clientId);
      await libererDrapeauxSite(tx, clientId, data, id);
      // Un corps sans champ modifiable n'écrit rien (count à 0) : 404, comme avant (#426).
      const maj = await tx.clientSite.updateMany({ where: { id, clientId }, data: data as never });
      if (!maj.count) return null;
      if (changementPays) await journaliserIdentiteFiscaleClient(tx, req as AuthRequest, clientId, { siteId: id, codePays: actuel.codePays }, { siteId: id, codePays: data.codePays as string });
      await suivrePaysFacturation(tx, req, clientId, retenuAvant, await lireSiteFacturationRetenu(tx, clientId));
      return tx.clientSite.findUnique({ where: { id } });
    }, ISOLATION_CLIENT);
    if (!site) return res.status(404).json({ error: 'Site introuvable.' });
    res.json(site);
  } catch (error) {
    clientApiError(res, error);
  }
};

export function enregistrerRoutesClients(app: Express): void {
  // Écritures des clients et lecture du parc : l'administration et l'assistante technique (décision de Nelson
  // du 24-10-2026, point 24 : « gerer les client » ; cf. requireGestionClients) ; écriture du parc à
  // l'administration.
  routeMixte('get', '/clients', 'clients:read', listerClients, [requirePermission('clients:read')]);
  routeMixte('post', '/clients', 'clients:write', creerClient, [requireGestionClients]);
  routeMixte('get', '/clients/:id', 'clients:read', lireClient, [requirePermission('clients:read')]);
  routeMixte('put', '/clients/:id', 'clients:write', modifierClient, [requireGestionClients]);
  routeMixte('delete', '/clients/:id', 'clients:write', desactiverClient, [requireGestionClients]);
  routeMixte('post', '/clients/:clientId/contacts', 'clients:write', creerContact, [requireGestionClients]);
  routeMixte('put', '/clients/:clientId/contacts/:id', 'clients:write', modifierContact, [requireGestionClients]);
  routeMixte('post', '/clients/:clientId/sites', 'clients:write', creerSite, [requireGestionClients]);
  routeMixte('put', '/clients/:clientId/sites/:id', 'clients:write', modifierSite, [requireGestionClients]);
  routeMixte('get', '/clients/:clientId/equipements', 'equipements:read', listerEquipementsClient, [requireGestionClients]);
  routeMixte('post', '/clients/:clientId/equipements', 'equipements:write', creerEquipementClient);
  routeMixte('post', '/clients/:clientId/equipements/:id/archiver', 'equipements:write', archiverEquipementClient);

  // Historique des chantiers d'un client, sans aucun montant : de quoi les retrouver (nom,
  // adresse, période, statut), dans le périmètre de lecture du demandeur (cf. perimetreChantiers) ;
  // un technicien n'y voit que les chantiers dont il est chargé. Seuls les chantiers reliés à la
  // fiche (clientId) y figurent : un chantier qui ne porte que le libellé du client n'y est pas.
  // Réservée à l'interface (pas de porte /api/v1). chantiers:read est exigé par principe, la
  // route listant des chantiers : tous les types de compte le portent aujourd'hui.
  const CHANTIER_HISTORIQUE_CLIENT_SELECT = { id: true, nom: true, adresse: true, statut: true, dateDebut: true, dateFin: true } as const;
  app.get('/api/clients/:id/chantiers', requireAuth, requirePermission('clients:read'), requirePermission('chantiers:read'), async (req, res) => {
    try {
      const client = await prisma.client.findUnique({ where: { id: paramId(req) }, select: { id: true, actif: true } });
      if (!client || (!client.actif && clientsActifsSeulement(req))) return res.status(404).json({ error: 'Client introuvable.' });
      res.json(await prisma.chantier.findMany({
        where: { clientId: client.id, ...perimetreChantiers(req) },
        select: CHANTIER_HISTORIQUE_CLIENT_SELECT,
        orderBy: [{ dateDebut: 'desc' }, { nom: 'asc' }],
      }));
    } catch (error) {
      console.error('Erreur historique des chantiers du client', error);
      res.status(500).json({ error: 'Lecture de l’historique des chantiers impossible.' });
    }
  });

  // Journal des clients (./journal) : désactivations, réactivations, changements d'identité fiscale de la fiche et du pays
  // de son site de facturation (#801), la plus récente d'abord. Lu par les comptes qui gèrent les clients
  // (requireGestionClients : administration et assistante technique ; choix par défaut, le plus restrictif, à confirmer,
  // règle 5), comme le journal d'un contrat par qui gère les contrats.
  // Réservé à l'interface (pas de porte /api/v1).
  app.get('/api/clients/:id/journal-saisies', requireAuth, requireGestionClients, async (req, res) => {
    try {
      const client = await prisma.client.findUnique({ where: { id: paramId(req) }, select: { id: true } });
      if (!client) return res.status(404).json({ error: 'Client introuvable.' });
      res.json(await prisma.journalSaisieChantier.findMany({ where: { clientId: client.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }));
    } catch (error) {
      console.error('Erreur journal du client', error);
      res.status(500).json({ error: 'Lecture du journal du client impossible.' });
    }
  });
}
