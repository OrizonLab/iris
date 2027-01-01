import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { dateFrancaise } from '../../commun/dates';
import { getParametres } from '../parametres/metier';
import { journaliserContrat, motifContratValide, verrouillerContratMaintenance } from '../contrats/metier';
import {
  CHAMPS_FIGES, CONTRAT_RECURRENT_FICHE_INCLUDE, CONTRAT_RECURRENT_INCLUDE, SaisieContratRecurrentInvalide, journaliserContratRecurrent,
  aujourdhuiSociete, lireModification, lireRegimeConsommateur, lireSaisieCreation, modificationSansEffet, periodiciteOuTermeChange,
  verrouillerContratRecurrent,
} from './metier';
import { creerLignes, enregistrerRoutesLignesContratsRecurrents, lireLignesCreation } from './lignes';
import { enDate, enregistrerRoutesResiliation } from './resiliation';
import { enregistrerRoutesCorrectionResiliation } from './correctionResiliation';
import { EcheancierHorsLimites, borneSommesDues, dernierJourFacture } from './echeancier';
import {
  REFUS_ANNULATION_FACTUREE, REFUS_CONTRAT_FACTURE, contratAUneEcheanceFacturee, contratAUneFactureEcheance, contratAUneFactureEngagementRestantVivante,
  echeancierAvecFacturation, enregistrerRoutesFacturationEcheances,
} from './facturation';
import { enregistrerRoutesEngagementRestant, refusClotureEngagementRestant } from './engagementRestant';
import { enregistrerRouteBrouillonFacture } from '../factures/routesBrouillon';
import { enregistrerRouteAbandonBrouillon } from '../factures/abandon';
import { enregistrerRoutesAvoirResiliation } from '../factures/avoirResiliation';
import { ficheAvecPrixAffiches, messageRegularisationNegative, regularisationAnnuelleNegative } from './remise';
import { avecAugmentationsDues, enregistrerRouteAugmentations } from './augmentationsPose';
import { enregistrerRoutesFacturationAutomatique } from './facturationAutomatique';
import { enregistrerRoutesReconduction } from './reconduction';
import { enregistrerRoutesConfirmationResiliation } from './confirmationResiliation';
import {
  REFUS_TAUX_AUGMENTATION, REFUS_TAUX_AUGMENTATION_INCHANGE, REFUS_TAUX_AUGMENTATION_MAINTENANCE, lireTauxAugmentation,
} from './augmentation';
import {
  CHAMPS_MODIFIABLES_LOCATION, CHAMPS_PROPRES_LOCATION, REFUS_CHAMPS_LOCATION, REFUS_DOSSIER_EN_DOUBLE, REFUS_LOYER_EXIGE, champVide, REFUS_ECHEANCIER_LOCATION, REFUS_FINANCEUR_FIGE, REFUS_HORS_LOCATION,
  REFUS_RATTACHEMENT_LOCATION, TYPE_LOCATION, dateFinLocation, estDoublonDossier, estLocation, lireModificationLocation,
  lireSaisieLocation, modificationLocationSansEffet,
} from './location';
import { enregistrerRoutesFinanceurs, financeurPourLocation } from './financeurs';
import {
  REFUS_ANNULATION_LOCATION_FACTUREE, REFUS_CLOTURE_LOCATION_SANS_SITE, REFUS_SITE_LIVRAISON_INTROUVABLE, locationAUneFactureVivante, piecesDuFinanceur, siteDuLocataire, siteLivraisonCopie,
} from './locationFactures';
import { REFUS_SITE_COPIE } from '../clients/siteRenseigne';
import {
  RefusCommercialContrat, enregistrerRouteCommercialContrat, lireCommercialCreation,
  signatureDansMoisArrete,
} from './commercial';
import { verrouillerArretesPartage } from '../utilisateurs/finContrat';
import { enregistrerRouteRemplacementContrat, remplacementDeLaFiche, retirerRemplacementAvantAnnulation } from './remplacement';
import { lireSignalSignesContrat } from './signalSignesContrat';

// Registre des contrats récurrents (lot (k), sous-lot K-1a-1). Toutes les routes sont réservées à
// l'administration et à l'assistante technique (réponse de Nelson du 28-11-2026, « l'assistante technique doit
// avoir acces au registre » ; lecture « consulter et gérer », création comprise, confirmée par Nelson le 28-11-2026,
// question 10), en session seulement : aucune clé d'intégration, aucune route /api/v1. Le technicien et les
// autres types de compte reçoivent 403. Lignes de prix depuis le sous-lot K-1a-2, sous la même garde : saisies à la
// création (ici), ajoutées et clôturées par lignes.ts ; seules la fiche et la création les rendent. Échéancier de
// facturation prévisionnel depuis le sous-lot K-1a-4 (echeancier.ts), calculé à chaque lecture, sans rien stocker.
// Remise pour paiement d'avance d'un abonnement et prix de période saisi depuis le correctif des montants du
// 05-12-2026 (remise.ts) : la fiche rend, pour chaque ligne d'abonnement, ses trois chiffres et sa remise affichée. Facture
// d'une échéance depuis le sous-lot K-1b-1 (facturation.ts) : l'échéancier rend le statut de facturation de chaque période,
// et une facture d'échéance fige le contrat (modification, annulation, lignes : gardes de facturation.ts).

const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';
const REFUS_TERMINAL = 'Un contrat récurrent terminé ou annulé ne se modifie plus.';
const REFUS_FIGES = 'Le client, le type et la date de début d’un contrat récurrent sont figés : annulez-le et créez-en un nouveau.';
const CHAMPS_MODIFIABLES = [
  'libelle', 'dateSignature', 'periodiciteFacturationMois', 'terme', 'dureeEngagementMois', 'reconductionTacite', 'tauxRemise',
  'preavisMois', 'dureeReconductionMois', 'regimeConsommateur', 'locationMateriel',
];
const REFUS_RESILIATION_NOTEE = 'Une résiliation est notée : le contrat ne se modifie plus. Annulez d’abord la résiliation.';
const REFUS_TAUX_PAR_SA_ROUTE = 'Le taux d’augmentation annuelle se modifie par sa propre action, avec un motif.';
const REFUS_COMMERCIAL_PAR_SA_ROUTE = 'Le commercial du contrat se change par sa propre action, avec un motif.';
const REFUS_PRIX_SAISI = 'Une ligne du contrat porte un prix de période saisi à la main : la périodicité et le terme ne changent plus. Pour les changer, annulez le contrat et créez-en un autre.';
const REGLAGES_CREATION = {
  engagementMinMois: true, engagementMaxMois: true, tauxRemiseTrimestrielle: true, tauxRemiseSemestrielle: true, tauxRemiseAnnuelle: true,
  tauxAugmentationAbonnements: true,
} as const;

// Réponse d'une écriture refusée sous verrou : statut HTTP et message.
type Refus = { statut: number; message: string };
const refus = (statut: number, message: string): { refus: Refus } => ({ refus: { statut, message } });

export function enregistrerRoutesContratsRecurrents(app: Express): void {
  app.get('/api/contrats-recurrents', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const contrats = await prisma.contratRecurrent.findMany({ include: CONTRAT_RECURRENT_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
      // Date de fin d'une location financée (lot K-6b ; N-2 de #1051), comme la fiche ; null pour un autre type.
      res.json(decimalToNumber(contrats.map((c) => ({ ...c, dateFinLocation: dateFinLocation(c) }))));
    } catch (error) {
      res.status(500).json({ error: 'Lecture des contrats récurrents impossible.' });
    }
  });

  // Taux de remise pour paiement d'avance de la société, qui préremplissent le formulaire d'un abonnement remisable (C5 du
  // contrôle de cohérence ; choix par défaut de droits, confirmé par Nelson le 06-12-2026) : l'assistante technique, qui crée les contrats, ne
  // lit pas les paramètres (GET /api/parametres est réservé à l'administration). Lecture seule, sous la garde du registre,
  // en session seulement ; ne rend que les trois taux et, depuis K-4a, le taux d’augmentation annuelle. Déclarée avant /:id, qu'elle masquerait sinon.
  app.get('/api/contrats-recurrents/remises', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const parametres = await getParametres();
      res.json({
        tauxRemiseTrimestrielle: parametres.tauxRemiseTrimestrielle ?? null,
        tauxRemiseSemestrielle: parametres.tauxRemiseSemestrielle ?? null,
        tauxRemiseAnnuelle: parametres.tauxRemiseAnnuelle ?? null,
        // Taux d'augmentation annuelle de la société, qui préremplit celui d'un nouvel abonnement (lot K-4a).
        tauxAugmentationAbonnements: parametres.tauxAugmentationAbonnements,
      });
    } catch (error) {
      res.status(500).json({ error: 'Lecture des remises de la société impossible.' });
    }
  });

  // Augmentations à venir (K-4b ; augmentationsPose.ts), déclarée avant /:id, qu'elle masquerait sinon.
  enregistrerRouteAugmentations(app);
  enregistrerRouteCommercialContrat(app);
  // Contrat remplacé (sous-lot I-4b-2b ; remplacement.ts), avant /:id.
  enregistrerRouteRemplacementContrat(app);
  // Facturation automatique (lot K-2a) : état et passage lancé à la main, avant /:id.
  enregistrerRoutesFacturationAutomatique(app);
  // Information avant reconduction (lot K-3b-2 ; reconduction.ts), avant /:id.
  enregistrerRoutesReconduction(app);
  // Confirmation de la résiliation notée (lot K-3b-3 ; confirmationResiliation.ts) : liste des résiliations à confirmer, avant /:id.
  enregistrerRoutesConfirmationResiliation(app);

  // Fiche : pour chaque ligne d'abonnement « par mois », le prix mensuel de base, le prix d'une période entière,
  // l'équivalent par mois et la remise affichée, calculés par le serveur (remise.ts, `prixAffichesLigne`).
  app.get('/api/contrats-recurrents/:id', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const contrat = await prisma.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_FICHE_INCLUDE });
      if (!contrat) return res.status(404).json({ error: REFUS_INTROUVABLE });
      // Location financée (lot K-6a) : date de fin, dernier jour de sa durée ; null pour un autre type. Depuis K-6d-1 : factures
      // et avoirs au financeur liés, ceux que le compte voit (locationFactures.ts) ; null pour un autre type.
      const facturesFinanceur = estLocation(contrat) ? await piecesDuFinanceur(prisma, contrat.id, req.user?.role) : null;
      // Signature dans un mois de commission arrêté (sous-lot I-4a, texte T28 de l'avis de l'expert-comptable sur le cadrage d'I-4).
      const signatureMoisArrete = contrat.type === 'MAINTENANCE' ? false : await signatureDansMoisArrete(contrat.dateSignature);
      // Commission déjà comptée et figée à un arrêté (sous-lot I-4b-2a ; R-1136-1 de l'avis de l'expert-comptable sur #1136) : mois
      // de l'arrêté, sans montant ; T28 ne s'affiche plus, T34 le remplace.
      const compte = contrat.type === 'MAINTENANCE' ? null
        : await prisma.ligneContratCommission.findUnique({ where: { contratCompteId: contrat.id }, select: { releve: { select: { arrete: { select: { mois: true } } } } } });
      const commissionCompteeMois = compte?.releve.arrete.mois ?? null;
      // Contrat remplacé et contrats désignables (sous-lot I-4b-2b ; remplacement.ts), sans montant.
      const remplacement = await remplacementDeLaFiche(contrat, compte !== null);
      // Signes que le PDF de ses factures imprimerait « ? » (réserve R-1165-1 ; signalSignesContrat.ts), non bloquant : un échec
      // de ce calcul rend la fiche sans signal plutôt qu'illisible (N2 de l'audit des droits de #1168).
      let signalSignesPdf: string | null = null;
      try {
        signalSignesPdf = await lireSignalSignesContrat(prisma, contrat);
      } catch (error) {
        console.error('Signal des signes du contrat récurrent impossible', error);
      }
      res.json(decimalToNumber({ ...ficheAvecPrixAffiches(contrat), dateFinLocation: dateFinLocation(contrat), facturesFinanceur, signatureMoisArrete, commissionCompteeMois, ...remplacement, signalSignesPdf }));
    } catch (error) {
      res.status(500).json({ error: 'Lecture du contrat récurrent impossible.' });
    }
  });

  // Échéancier de facturation prévisionnel (lot K-1a-4) : périodes, date de facturation prévue, montant HT de chaque ligne
  // et total HT de chaque période, calculés depuis les options et les lignes du contrat (echeancier.ts). Lecture seule,
  // même garde que la fiche, qui rend déjà ces prix. `aujourdhui` est le jour civil de l'entreprise, qui borne un
  // échéancier sans fin connue et sert à l'écran. Depuis K-1b-1, chaque période et chaque ligne portent leur statut de
  // facturation, la facture de la période dans le périmètre du lecteur, et, pour une période facturée, ses montants et sa
  // période figés ; l'échéancier porte l'écart de concordance V-1, s'il existe (facturation.ts). Lu dans un instantané.
  app.get('/api/contrats-recurrents/:id/echeancier', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    let aujourdhui: string | null = null;
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
        if (!contrat) return null;
        // Location financée (lot K-6a) : pas d'échéancier, les loyers sont facturés par le financeur.
        if (estLocation(contrat)) return { location: true as const };
        aujourdhui = await aujourdhuiSociete(tx);
        // Depuis K-4b : lignes comprises les augmentations dues de l'année, et ce que l'écran en dit (avecAugmentationsDues).
        const { contrat: avecAugmentations, augmentation } = await avecAugmentationsDues(tx, contrat, aujourdhui);
        return { ...(await echeancierAvecFacturation(tx, avecAugmentations, aujourdhui, req.user?.role)), augmentation };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      if (!resultat) return res.status(404).json({ error: REFUS_INTROUVABLE });
      if ('location' in resultat) return res.status(409).json({ error: REFUS_ECHEANCIER_LOCATION });
      res.json(decimalToNumber({ aujourdhui, ...resultat }));
    } catch (error) {
      // Le jour de l'entreprise accompagne le refus : la fiche dit encore « À venir » d'une ligne qui n'a pas commencé.
      if (error instanceof EcheancierHorsLimites) return res.status(422).json({ error: error.message, aujourdhui });
      res.status(500).json({ error: 'Calcul de l’échéancier impossible.' });
    }
  });

  app.get('/api/contrats-recurrents/:id/journal-saisies', requireAuth, requireGestionContratsRecurrents, async (req, res) => {
    try {
      const contrat = await prisma.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: { id: true } });
      if (!contrat) return res.status(404).json({ error: REFUS_INTROUVABLE });
      const entrees = await prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contrat.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      res.json(decimalToNumber(entrees));
    } catch (error) {
      res.status(500).json({ error: 'Lecture du journal du contrat récurrent impossible.' });
    }
  });

  // Création : le contrat naît actif, au nom du compte en session, et s'écrit au journal dans la même
  // transaction. Un client désactivé n'ouvre plus de contrat, comme pour un contrat de maintenance.
  app.post('/api/contrats-recurrents', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      await getParametres();
      const resultat = await transactionVerifiee(async (tx) => {
        const reglages = await tx.parametres.findUniqueOrThrow({ where: { id: 'singleton' }, select: REGLAGES_CREATION });
        // Location financée (lot K-6a ; location.ts et financeurs.ts) : saisie, client et financeur lus à part.
        if (body.type === TYPE_LOCATION) {
          const saisie = lireSaisieLocation(body, reglages);
          const client = await tx.client.findFirst({ where: { id: String(body.clientId || ''), actif: true }, select: { id: true, typeClient: true } });
          if (!client) return refus(404, 'Client introuvable.');
          const financeur = await financeurPourLocation(tx, body.financeurId, client);
          if ('refus' in financeur) return refus(financeur.refus.statut, financeur.refus.message);
          // Site de livraison (lot K-6d-1) : un site du client locataire.
          if (saisie.siteLivraisonId && !await siteDuLocataire(tx, saisie.siteLivraisonId, client.id)) return refus(404, REFUS_SITE_LIVRAISON_INTROUVABLE);
          // Commercial du contrat (sous-lot I-4a), facultatif.
          const commercialId = await lireCommercialCreation(tx, req, body, TYPE_LOCATION);
          const cree = await tx.contratRecurrent.create({ data: { ...saisie, clientId: client.id, financeurId: financeur.id, commercialId, createdById: req.user!.id } });
          const fiche = await tx.contratRecurrent.findUniqueOrThrow({ where: { id: cree.id }, include: CONTRAT_RECURRENT_FICHE_INCLUDE });
          await journaliserContratRecurrent(tx, req, 'CREATION', cree.id, null, fiche);
          return { contrat: fiche };
        }
        // Champs propres à une location financée envoyés pour un autre type : refusés en clair (N-5 de #1051), comme à la modification.
        if (CHAMPS_PROPRES_LOCATION.some((champ) => !champVide(body[champ]))) return refus(400, REFUS_CHAMPS_LOCATION);
        const saisie = lireSaisieCreation(body, decimalToNumber(reglages));
        const lignes = lireLignesCreation(body.lignes);
        const client = await tx.client.findFirst({ where: { id: String(body.clientId || ''), actif: true }, select: { id: true, typeClient: true } });
        if (!client) return refus(404, 'Client introuvable.');
        // Régime du client (lot K-3a-1) : imposé ou proposé selon le type du client, lu une fois le client trouvé.
        const regimeConsommateur = lireRegimeConsommateur(body, client.typeClient);
        // Commercial du contrat (sous-lot I-4a), facultatif ; refusé sur un contrat de maintenance.
        const commercialId = await lireCommercialCreation(tx, req, body, saisie.type);
        const cree = await tx.contratRecurrent.create({ data: { ...saisie, regimeConsommateur, clientId: client.id, commercialId, createdById: req.user!.id } });
        // Lignes facultatives à la création (lot K-1a-2), dans la même transaction et dans l'entrée de création ;
        // ensuite, une ligne s'ajoute par un ajout motivé (choix par défaut, à confirmer).
        await creerLignes(tx, cree, lignes, req.user!.id);
        const fiche = await tx.contratRecurrent.findUniqueOrThrow({ where: { id: cree.id }, include: CONTRAT_RECURRENT_FICHE_INCLUDE });
        await journaliserContratRecurrent(tx, req, 'CREATION', cree.id, null, fiche);
        return { contrat: fiche };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.status(201).json(decimalToNumber({ ...ficheAvecPrixAffiches(resultat.contrat), dateFinLocation: dateFinLocation(resultat.contrat) }));
    } catch (error) {
      if (error instanceof SaisieContratRecurrentInvalide) return res.status(400).json({ error: error.message });
      if (error instanceof RefusCommercialContrat) return res.status(error.statut).json({ error: error.message });
      if (estDoublonDossier(error)) return res.status(409).json({ error: REFUS_DOSSIER_EN_DOUBLE });
      res.status(500).json({ error: 'Création du contrat récurrent impossible.' });
    }
  });

  // Modification : libellé, date de signature et options de facturation (périodicité, terme, engagement,
  // reconduction ; depuis K-3a-1, durée de reconduction, préavis et régime du client : metier.ts), avec un motif, tant qu'aucune facture n'est émise sur le contrat (réponse de Nelson du
  // 28-11-2026 à la question 12, « A ») : depuis K-1b-1, refus (409) dès qu'une facture d'échéance existe sur le contrat,
  // brouillon compris, même annulée depuis (K-1b Q6 b, option A ; même garde en base). Le client, le type et la date de
  // début sont figés. La durée d'engagement est
  // bornée par les paramètres en place. Une demande identique à l'existant est refusée. Remise pour paiement d'avance :
  // metier.ts (`lireModification`). Correctif des montants : la périodicité et le terme ne changent plus tant qu'une ligne
  // non retirée porte un prix de période saisi à la main (R1, 409 ; même garde en base) ; un changement de périodicité qui
  // rendrait négative la régularisation de fin d'année d'une ligne à prix annuel est refusé (Q6, option B, 400). Les
  // lignes sont lues sous le verrou du contrat, que leur ajout prend aussi.
  app.patch('/api/contrats-recurrents/:id', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (Object.prototype.hasOwnProperty.call(body, 'financeurId')) return res.status(400).json({ error: REFUS_FINANCEUR_FIGE });
      if (CHAMPS_FIGES.some((champ) => Object.prototype.hasOwnProperty.call(body, champ))) return res.status(400).json({ error: REFUS_FIGES });
      if (Object.prototype.hasOwnProperty.call(body, 'statut')) return res.status(400).json({ error: 'Le statut d’un contrat récurrent se change par sa clôture ou son annulation.' });
      if (Object.prototype.hasOwnProperty.call(body, 'lignes')) return res.status(400).json({ error: 'Les lignes d’un contrat récurrent s’ajoutent et se clôturent par leurs propres actions, avec un motif.' });
      if (Object.prototype.hasOwnProperty.call(body, 'tauxAugmentation')) return res.status(400).json({ error: REFUS_TAUX_PAR_SA_ROUTE });
      if (Object.prototype.hasOwnProperty.call(body, 'commercialId')) return res.status(400).json({ error: REFUS_COMMERCIAL_PAR_SA_ROUTE });
      if (![...CHAMPS_MODIFIABLES, ...CHAMPS_MODIFIABLES_LOCATION].some((champ) => Object.prototype.hasOwnProperty.call(body, champ))) {
        return res.status(400).json({ error: 'Aucune modification : le libellé, la date de signature et les options de facturation se modifient.' });
      }
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      await getParametres();
      const resultat = await transactionVerifiee(async (tx) => {
        // Date de signature envoyée : verrou partagé des arrêtés des commissions d'abord (même ordre que la route du commercial) ; un
        // arrêté en cours attend la correction, ou la correction attend l'arrêté. Depuis la réponse de Nelson du 30-12-2026 (« Correction
        // motivée, sans second compte », commercial.ts), une date dans un mois arrêté se corrige, avec le motif de la modification :
        // une commission déjà comptée reste figée (le calcul ne lit plus le contrat) ; sinon le contrat compte selon la nouvelle date.
        if (Object.prototype.hasOwnProperty.call(body, 'dateSignature')) await verrouillerArretesPartage(tx);
        await verrouillerContratRecurrent(tx, paramId(req));
        // Lu avec les mêmes jointures que la réponse : l'avant et l'après du journal ont la même forme.
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        // Résiliation notée (lot K-3a-2a) : le contrat ne se modifie plus tant qu'elle l'est (choix par défaut, le plus simple,
        // à confirmer ; même garde en base pour les options).
        if (contrat.resiliationEffetLe) return refus(409, REFUS_RESILIATION_NOTEE);
        if (await contratAUneFactureEcheance(tx, contrat.id)) return refus(409, REFUS_CONTRAT_FACTURE);
        if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== contrat.updatedAt.toISOString()) {
          return refus(409, 'Le contrat a été modifié depuis l’ouverture de l’éditeur : actualisez la fiche.');
        }
        const bornes = await tx.parametres.findUniqueOrThrow({ where: { id: 'singleton' }, select: { engagementMinMois: true, engagementMaxMois: true } });
        // Location financée (lot K-6a) : libellé, date de signature, numéro de dossier, loyer, périodicité, terme et durée
        // (location.ts) ; ni ligne, ni facture d'échéance, ni résiliation ne la figent (elle n'en a pas). Une facture au financeur
        // liée (K-6d-1) ne fige que son site de livraison, une fois copié (plus bas).
        if (estLocation(contrat)) {
          const donneesLocation = lireModificationLocation(body, bornes);
          if (modificationLocationSansEffet(donneesLocation, contrat)) return refus(409, 'Le contrat est inchangé.');
          // Le loyer indicatif est celui d'une période : une périodicité changée sans lui changerait son sens en silence (N-3 de
          // #1051 ; choix par défaut, le plus restrictif, à confirmer). Le loyer est alors exigé, vide s'il n'est pas connu.
          if (donneesLocation.periodiciteFacturationMois !== undefined && donneesLocation.periodiciteFacturationMois !== contrat.periodiciteFacturationMois
            && contrat.loyerHt !== null && !Object.prototype.hasOwnProperty.call(body, 'loyerHt')) {
            return refus(400, REFUS_LOYER_EXIGE);
          }
          // Site de livraison (lot K-6d-1 ; locationFactures.ts) : un site du client locataire ; corrigé seulement tant qu'aucune
          // facture émise liée ne l'a copié comme lieu (règle de V-2) ; renseigné depuis vide à tout moment tant que la location
          // est active (REFUS_TERMINAL, plus haut).
          if (donneesLocation.siteLivraisonId !== undefined && donneesLocation.siteLivraisonId !== contrat.siteLivraisonId) {
            if (donneesLocation.siteLivraisonId !== null && !await siteDuLocataire(tx, donneesLocation.siteLivraisonId, contrat.clientId)) {
              return refus(404, REFUS_SITE_LIVRAISON_INTROUVABLE);
            }
            if (contrat.siteLivraisonId !== null && await siteLivraisonCopie(tx, contrat.id)) return refus(409, REFUS_SITE_COPIE);
          }
          const maj = await tx.contratRecurrent.update({ where: { id: contrat.id }, data: donneesLocation, include: CONTRAT_RECURRENT_INCLUDE });
          await journaliserContratRecurrent(tx, req, 'MODIFICATION', contrat.id, contrat, maj, motif);
          return { contrat: maj };
        }
        if (CHAMPS_MODIFIABLES_LOCATION.some((champ) => !(CHAMPS_MODIFIABLES as readonly string[]).includes(champ) && Object.prototype.hasOwnProperty.call(body, champ))) {
          return refus(400, REFUS_CHAMPS_LOCATION);
        }
        // Type du client, pour relire un régime envoyé (lot K-3a-1 : imposé pour un particulier).
        const typeClient = Object.prototype.hasOwnProperty.call(body, 'regimeConsommateur')
          ? (await tx.client.findUniqueOrThrow({ where: { id: contrat.clientId }, select: { typeClient: true } })).typeClient : null;
        const donnees = lireModification(body, contrat, bornes, typeClient);
        if (modificationSansEffet(donnees, contrat)) return refus(409, 'Le contrat est inchangé.');
        if (periodiciteOuTermeChange(donnees, contrat)) {
          const lignes = await tx.contratRecurrentLigne.findMany({
            where: { contratRecurrentId: contrat.id }, orderBy: { ordre: 'asc' },
            select: { designation: true, quantite: true, prixUnitaireHt: true, periodePrix: true, prixPeriodeHt: true, dateDebut: true, dateFin: true },
          });
          // Une ligne retirée sans aucun jour couvert (date de fin la veille de sa date de début) ne compte pas.
          const nonRetirees = lignes.filter((l) => !l.dateFin || l.dateFin.getTime() >= l.dateDebut.getTime());
          if (nonRetirees.some((l) => l.prixPeriodeHt !== null)) return refus(409, REFUS_PRIX_SAISI);
          const periodicite = donnees.periodiciteFacturationMois ?? contrat.periodiciteFacturationMois;
          const enCause = periodicite === contrat.periodiciteFacturationMois ? undefined
            : nonRetirees.find((l) => l.periodePrix === 'AN' && regularisationAnnuelleNegative(l.quantite, l.prixUnitaireHt, periodicite));
          if (enCause) return refus(400, `Ligne « ${enCause.designation} » : ${messageRegularisationNegative(enCause.quantite, enCause.prixUnitaireHt, periodicite)}`);
        }
        const maj = await tx.contratRecurrent.update({ where: { id: contrat.id }, data: donnees, include: CONTRAT_RECURRENT_INCLUDE });
        await journaliserContratRecurrent(tx, req, 'MODIFICATION', contrat.id, contrat, maj, motif);
        return { contrat: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber({ ...resultat.contrat, dateFinLocation: dateFinLocation(resultat.contrat) }));
    } catch (error) {
      if (error instanceof SaisieContratRecurrentInvalide) return res.status(400).json({ error: error.message });
      if (estDoublonDossier(error)) return res.status(409).json({ error: REFUS_DOSSIER_EN_DOUBLE });
      res.status(500).json({ error: 'Modification du contrat récurrent impossible.' });
    }
  });

  // Taux d'augmentation annuelle d'un abonnement (lot K-4a ; réponse de Nelson du 21-12-2026, « Copié sur chaque contrat » ;
  // conséquence affichée de l'option retenue : « modifiable avec un motif ») : à tout moment, même après une facture d'échéance (A4 de la proposition du lot (k),
  // « toujours modifiable ou désactivable » ; le déclencheur contrat_recurrent_facture ne fige que les options de
  // facturation), avec un motif, journalisé (MODIFICATION_TAUX_AUGMENTATION, avant et après sous la forme des autres
  // entrées du contrat). Refus : contrat introuvable (404), contrat de maintenance, terminé ou annulé, ou taux inchangé
  // (409), taux invalide ou motif absent (400). Le contrat signé doit prévoir l'augmentation : l'écran le rappelle (avis de
  // l'expert-comptable du 21-12-2026, R-K4-5) ; l'API ne voit pas le contrat signé. Aucune augmentation n'est posée ici (K-4b).
  app.patch('/api/contrats-recurrents/:id/taux-augmentation', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const taux = lireTauxAugmentation(body.tauxAugmentation);
      if (taux === null) return res.status(400).json({ error: REFUS_TAUX_AUGMENTATION });
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        // Lu avec les mêmes jointures que la réponse : l'avant et l'après du journal ont la même forme.
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (estLocation(contrat)) return refus(409, REFUS_HORS_LOCATION);
        if (contrat.type !== 'ABONNEMENT') return refus(409, REFUS_TAUX_AUGMENTATION_MAINTENANCE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        // Résiliation notée : prix gelé, le taux ne se modifie plus non plus (comme les options ; choix par défaut, à confirmer).
        if (contrat.resiliationEffetLe) return refus(409, REFUS_RESILIATION_NOTEE);
        if (contrat.tauxAugmentation !== null && Number(contrat.tauxAugmentation) === taux) return refus(409, REFUS_TAUX_AUGMENTATION_INCHANGE);
        const maj = await tx.contratRecurrent.update({ where: { id: contrat.id }, data: { tauxAugmentation: taux }, include: CONTRAT_RECURRENT_INCLUDE });
        await journaliserContratRecurrent(tx, req, 'MODIFICATION_TAUX_AUGMENTATION', contrat.id, contrat, maj, motif);
        return { contrat: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.contrat));
    } catch (error) {
      res.status(500).json({ error: 'Modification du taux d’augmentation impossible.' });
    }
  });

  // Clôture (TERMINE) ou annulation (ANNULE), motivées, terminales. Depuis K-1b-1, l'annulation est refusée (409) tant
  // qu'une échéance facturée non annulée existe, brouillon et facture à 0,00 € compris (K-1b Q6 c et f ; même garde en
  // base) ; la clôture reste admise, et un contrat terminé se facture encore (K-1b Q6 d). Aucune cascade vers le contrat
  // de maintenance rattaché.
  app.patch('/api/contrats-recurrents/:id/statut', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const statut = String(req.body?.statut || '');
      if (!['TERMINE', 'ANNULE'].includes(statut)) return res.status(400).json({ error: 'Statut de contrat récurrent invalide : terminé ou annulé.' });
      const motif = motifContratValide(req.body?.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const resultat = await transactionVerifiee(async (tx) => {
        // Annulation : verrou partagé des arrêtés en tête, avant celui du contrat (retirerRemplacementAvantAnnulation, I-4b-2b).
        if (statut === 'ANNULE') await verrouillerArretesPartage(tx);
        await verrouillerContratRecurrent(tx, paramId(req));
        // Lu avec les mêmes jointures que la réponse : l'avant et l'après du journal ont la même forme.
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, 'Un contrat récurrent terminé ou annulé ne change plus de statut.');
        if (statut === 'ANNULE' && await contratAUneEcheanceFacturee(tx, contrat.id)) return refus(409, REFUS_ANNULATION_FACTUREE);
        // Location financée (lot K-6d-1) : pas d'annulation tant qu'une facture au financeur liée vit (même garde en base).
        if (statut === 'ANNULE' && estLocation(contrat) && await locationAUneFactureVivante(tx, contrat.id)) return refus(409, REFUS_ANNULATION_LOCATION_FACTUREE);
        // Location financée sans site de livraison : pas de clôture (réponse de Nelson du 26-12-2026 ; ./locationFactures.ts ;
        // même garde en base). Le site est lu sous le verrou du contrat, que sa pose prend aussi.
        if (statut === 'TERMINE' && estLocation(contrat) && !contrat.siteLivraisonId) return refus(409, REFUS_CLOTURE_LOCATION_SANS_SITE);
        // Facture de l'engagement restant vivante (lot K-3a-3a ; même garde en base).
        if (statut === 'ANNULE' && await contratAUneFactureEngagementRestantVivante(tx, contrat.id)) {
          return refus(409, 'Ce contrat a une facture de l’engagement restant non annulée : abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.');
        }
        // Une ligne ouverte resterait sans fin pour l'échéancier : la clôture attend que toutes aient une date de
        // fin (lot K-1a-2 ; confirmé par Nelson le 29-11-2026, « Contrat clos : oui » ; la base le vérifie aussi,
        // hors concurrence en SQL direct, cf. #713). Compté sous le verrou du contrat, que l'ajout d'une ligne
        // prend aussi. L'annulation reste admise.
        // Contrat résilié (lot K-3a-2a ; « À la main ») : ses lignes ouvertes se clôturent avec lui, plus bas ; sinon, elles
        // doivent l'être d'abord.
        if (statut === 'TERMINE' && !contrat.resiliationEffetLe && await tx.contratRecurrentLigne.count({ where: { contratRecurrentId: contrat.id, dateFin: null } }) > 0) {
          return refus(409, 'Clôturez d’abord les lignes du contrat.');
        }
        // « Clos » veut dire qu'il ne reste rien à facturer (réponse de Nelson du 29-11-2026 à la question 4, « C ») : la
        // clôture attend le dernier jour facturé, celui de la ligne qui finit le plus tard, borné par la fin de l'engagement
        // sans reconduction tacite (question 3a). Comparé au jour civil de l'entreprise ; vérifié par l'API seulement (la base
        // ne connaît pas ce jour). Les lignes sont lues sous le verrou du contrat, que leur ajout et leur clôture prennent aussi.
        if (statut === 'TERMINE') {
          const lignes = await tx.contratRecurrentLigne.findMany({ where: { contratRecurrentId: contrat.id }, select: { dateDebut: true, dateFin: true } });
          // Contrat résilié : la date d'effet borne chaque ligne (finFacturationContrat), ouverte comprise ; la clôture est admise
          // dès ce jour atteint, comme celle de tout contrat (4 « C »).
          const dernier = dernierJourFacture(contrat, lignes);
          const aujourdhui = await aujourdhuiSociete(tx);
          if (dernier && dernier > aujourdhui) {
            return refus(409, `Une ligne se facture encore jusqu’au ${dateFrancaise(new Date(`${dernier}T00:00:00.000Z`))} : le contrat se clôt à partir de cette date.`);
          }
          // Contrat résilié : clôture à partir de la date d'effet (B4 du contrôle du cadrage), même si ses lignes finissent
          // avant ; jusque-là, la résiliation reste annulable.
          if (contrat.resiliationEffetLe && contrat.resiliationEffetLe.toISOString().slice(0, 10) > aujourdhui) {
            return refus(409, `La résiliation prend effet le ${dateFrancaise(contrat.resiliationEffetLe)} : le contrat se clôt à partir de cette date.`);
          }
        }
        // Un contrat de maintenance actif ou suspendu rattaché ne pourrait plus être détaché d'un contrat terminal,
        // ni rattaché à un autre (#710, N1) : la clôture et l'annulation attendent qu'il soit détaché ou clôturé
        // (lot K-1a-3 ; choix par défaut, le plus restrictif, à confirmer). Un contrat de maintenance terminé, ou
        // annulé avec son devis, reste rattaché comme historique. Son statut est relu sous son verrou, pris après
        // celui du contrat récurrent (ordre de tous les parcours du registre).
        if (contrat.contratMaintenance) {
          await verrouillerContratMaintenance(tx, contrat.contratMaintenance.id);
          const maintenance = await tx.contratMaintenance.findUniqueOrThrow({ where: { id: contrat.contratMaintenance.id }, select: { statut: true } });
          if (['ACTIF', 'SUSPENDU'].includes(maintenance.statut)) {
            return refus(409, 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.');
          }
          // L'« avant » du journal porte ce statut, relu sous le verrou, sur lequel la clôture est décidée, et non celui lu
          // avant ce verrou, qu'une clôture concurrente du contrat de maintenance a pu changer (audit des droits de #715, R1).
          contrat.contratMaintenance.statut = maintenance.statut;
        }
        if (statut === 'TERMINE' && contrat.resiliationEffetLe) {
          // Une facture d'échéance (brouillon compris) qui couvre un jour après la date d'effet empêche la clôture : la ligne ne
          // peut pas finir avant sa dernière échéance facturée (garde en base). La part après la date d'effet se crédite d'abord
          // (avoir de résiliation, lot K-3a-2b), ou le brouillon s'abandonne ; une échéance créditée ne compte plus (sa ligne peut
          // finir à la date d'effet, garde garder_ligne_contrat_recurrent_facturee).
          // Facturation jusqu'au terme (lot K-3a-3a) : la borne des sommes dues est le terme ; une période facturée au plus tard au
          // terme reste due, et l'engagement restant non nul doit avoir eu une facture émise (refusClotureEngagementRestant).
          const effet = contrat.resiliationEffetLe;
          const borne = enDate(borneSommesDues(contrat) as string);
          const auDela = await tx.echeanceFacturee.findFirst({
            where: { contratRecurrentId: contrat.id, annulee: false, fin: { gt: borne }, creditee: null }, select: { periodeDebut: true }, orderBy: { periodeDebut: 'asc' },
          });
          if (auDela) {
            return refus(409, contrat.resiliationJusquAuTerme
              ? `La période commençant le ${dateFrancaise(auDela.periodeDebut)} est facturée au-delà du terme de l’engagement (${dateFrancaise(borne)}) : créditez la part après cette date depuis la fiche du contrat avant de clôturer le contrat.`
              : `La période commençant le ${dateFrancaise(auDela.periodeDebut)} est facturée au-delà de la date d’effet de la résiliation (${dateFrancaise(effet)}) : créditez la part après cette date depuis la fiche du contrat, ou abandonnez son brouillon, avant de clôturer le contrat.`);
          }
          const engagement = await refusClotureEngagementRestant(tx, contrat);
          if (engagement) return refus(409, engagement);
          // Les lignes ouvertes prennent pour date de fin la plus tardive de la borne des sommes dues (date d'effet, ou terme avec la
          // facturation jusqu'au terme : N3 du contrôle du cadrage de K-3a-3) et de la veille de leur date de début (aucun jour
          // couvert pour une ligne qui commencerait après), avant le passage à TERMINE (une ligne d'un contrat terminé ne s'écrit
          // plus), chacune avec son entrée de journal, sous le motif de la clôture. Une ligne déjà clôturée garde sa date.
          const ouvertes = await tx.contratRecurrentLigne.findMany({ where: { contratRecurrentId: contrat.id, dateFin: null }, orderBy: { ordre: 'asc' } });
          for (const ligne of ouvertes) {
            const veilleDebut = new Date(ligne.dateDebut.getTime() - 86_400_000);
            const dateFin = veilleDebut.getTime() > borne.getTime() ? veilleDebut : borne;
            const close = await tx.contratRecurrentLigne.update({ where: { id: ligne.id }, data: { dateFin } });
            await journaliserContratRecurrent(tx, req, 'CLOTURE_LIGNE', contrat.id, ligne, close, motif);
          }
        }
        // Contrat remplacé (I-4b-2b) : l'annulation d'un contrat pas encore compté retire sa désignation (remplacement.ts).
        if (statut === 'ANNULE') await retirerRemplacementAvantAnnulation(tx, req, contrat, motif);
        const maj = await tx.contratRecurrent.update({ where: { id: contrat.id }, data: { statut }, include: CONTRAT_RECURRENT_INCLUDE });
        await journaliserContratRecurrent(tx, req, statut === 'TERMINE' ? 'CLOTURE' : 'ANNULATION', contrat.id, contrat, maj, motif);
        return { contrat: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.contrat));
    } catch (error) {
      res.status(500).json({ error: 'Changement de statut du contrat récurrent impossible.' });
    }
  });

  // Rattachement d'un contrat de maintenance (ses visites) au contrat récurrent qui porte son prix et son
  // échéancier (option A, réponses de Nelson du 28-11-2026 à NK-01 et NK-02) : même client, contrat
  // récurrent actif, contrat de maintenance actif (un contrat suspendu se réactive d'abord ; choix par
  // défaut, le plus restrictif, à confirmer), au plus un de chaque côté. Écrit aux deux journaux.
  app.post('/api/contrats-recurrents/:id/rattachement', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const motif = motifContratValide(req.body?.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const contratMaintenanceId = typeof req.body?.contratMaintenanceId === 'string' ? req.body.contratMaintenanceId : '';
      if (!contratMaintenanceId) return res.status(400).json({ error: 'Choisissez le contrat de maintenance à rattacher.' });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { contratMaintenance: { select: { id: true } } } });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        if (estLocation(contrat)) return refus(409, REFUS_RATTACHEMENT_LOCATION);
        await verrouillerContratMaintenance(tx, contratMaintenanceId);
        const maintenance = await tx.contratMaintenance.findUnique({ where: { id: contratMaintenanceId } });
        if (!maintenance) return refus(404, 'Contrat de maintenance introuvable.');
        if (maintenance.contratRecurrentId === contrat.id) return refus(409, 'Ce contrat de maintenance est déjà rattaché à ce contrat récurrent.');
        if (maintenance.contratRecurrentId) return refus(409, 'Ce contrat de maintenance est déjà rattaché à un autre contrat récurrent.');
        if (contrat.contratMaintenance) return refus(409, 'Ce contrat récurrent a déjà un contrat de maintenance rattaché : détachez-le d’abord.');
        if (maintenance.clientId !== contrat.clientId) return refus(409, 'Le contrat de maintenance doit être celui du même client.');
        if (maintenance.statut !== 'ACTIF') return refus(409, 'Seul un contrat de maintenance actif se rattache.');
        const maintenanceApres = await tx.contratMaintenance.update({ where: { id: maintenance.id }, data: { contratRecurrentId: contrat.id } });
        await journaliserContratRecurrent(tx, req, 'RATTACHEMENT_MAINTENANCE', contrat.id,
          { contratMaintenance: null }, { contratMaintenance: { id: maintenance.id, titre: maintenance.titre } }, motif);
        await journaliserContrat(tx, req, 'RATTACHEMENT_CONTRAT_RECURRENT', maintenanceApres, maintenance, motif);
        return { contrat: await tx.contratRecurrent.findUniqueOrThrow({ where: { id: contrat.id }, include: CONTRAT_RECURRENT_INCLUDE }) };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.contrat));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return res.status(409).json({ error: 'Ce contrat de maintenance est déjà rattaché à un autre contrat récurrent.' });
      }
      res.status(500).json({ error: 'Rattachement du contrat de maintenance impossible.' });
    }
  });

  // Détachement : retire le lien, avec un motif, tant que le contrat récurrent est actif ; écrit aux deux
  // journaux. Un contrat de maintenance annulé avec son devis ne se modifie plus (déclencheur
  // contrat_annule_fige) : il reste rattaché.
  app.post('/api/contrats-recurrents/:id/detachement', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const motif = motifContratValide(req.body?.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { contratMaintenance: { select: { id: true } } } });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        if (!contrat.contratMaintenance) return refus(409, 'Aucun contrat de maintenance n’est rattaché à ce contrat récurrent.');
        await verrouillerContratMaintenance(tx, contrat.contratMaintenance.id);
        const maintenance = await tx.contratMaintenance.findUniqueOrThrow({ where: { id: contrat.contratMaintenance.id } });
        if (maintenance.statut === 'ANNULE') return refus(409, 'Ce contrat de maintenance a été annulé avec son devis : il ne se modifie plus.');
        const maintenanceApres = await tx.contratMaintenance.update({ where: { id: maintenance.id }, data: { contratRecurrentId: null } });
        await journaliserContratRecurrent(tx, req, 'DETACHEMENT_MAINTENANCE', contrat.id,
          { contratMaintenance: { id: maintenance.id, titre: maintenance.titre } }, { contratMaintenance: null }, motif);
        await journaliserContrat(tx, req, 'DETACHEMENT_CONTRAT_RECURRENT', maintenanceApres, maintenance, motif);
        return { contrat: await tx.contratRecurrent.findUniqueOrThrow({ where: { id: contrat.id }, include: CONTRAT_RECURRENT_INCLUDE }) };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.contrat));
    } catch (error) {
      res.status(500).json({ error: 'Détachement du contrat de maintenance impossible.' });
    }
  });

  // Référentiel des financeurs d'une location financée (lot K-6a, cf. financeurs.ts).
  enregistrerRoutesFinanceurs(app);
  // Lignes de prix (lot K-1a-2, cf. lignes.ts).
  enregistrerRoutesLignesContratsRecurrents(app);
  enregistrerRoutesFacturationEcheances(app);
  // Résiliation notée et son annulation (lot K-3a-2a, cf. resiliation.ts).
  enregistrerRoutesResiliation(app);
  // Correction motivée de la date d'effet d'une résiliation notée (lot K-3a-4, cf. correctionResiliation.ts).
  enregistrerRoutesCorrectionResiliation(app);
  // Facture de l'engagement restant d'une résiliation jusqu'au terme (lot K-3a-3a, cf. engagementRestant.ts).
  enregistrerRoutesEngagementRestant(app);
  // En-tête du brouillon d'une facture, de toute origine (FE-2c-1, factures/routesBrouillon.ts) : enregistrée ici, à la place
  // qu'elle avait dans les routes de K-1b-1, dont elle garde les contrôles propres à l'échéance.
  enregistrerRouteBrouillonFacture(app);
  enregistrerRouteAbandonBrouillon(app);
  // Avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b, factures/avoirResiliation.ts).
  enregistrerRoutesAvoirResiliation(app);
}
