import express from 'express';
import type { Express } from 'express';
import crypto from 'crypto';
import { prisma, transactionVerifiee } from '../../db';
import { requirePermission } from '../../droits/permissions';
import { voitPrixAchatDevis, ecritPrixAchatDevis } from '../../droits/visibilite';
import { type AuthRequest, requireAuth } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { requireAdmin } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { routeMixte } from '../../http/routes-mixtes';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, dateIsoStricte } from '../../commun/dates';
import { decimalToNumber } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais } from '../../commun/tva';
import { getParametres } from '../parametres/metier';
import { formaterAdresseFacturation } from '../factures/metier';
import { figerIdentiteEmetteur } from '../documents/identite';
import { exigerIdentiteClient } from '../documents/identiteClient';
import { type CatalogueFamily, catalogueFamily, catalogueModels } from '../catalogue/metier';
import {
  DevisSaisieError, DevisConflitError, DevisIntrouvableError, lireTauxAcompteSaisi, lireAcompteExigeSaisi, devisPayload, NATURE_DEVIS_PAR_FAMILLE, devisPourLecteur, resoudreLignesDevis,
  devisInclude, abonnementDevisInclude, copieLigneDevis, verrouillerDevis, acompteDevisPayload, nouveauNumeroDevis, totauxDevis,
  refusClientDesactive, clientDuDevisActif,
} from './metier';
import {
  TempsPasseConflitError, TempsPasseSaisieError, exigerCoherenceTempsPasse, exigerQuantiteTempsPasse, reglagesTempsPasseDeLaSociete, reglagesTempsPasseDuDevis,
  dureeTempsPasse, type ReglagesTempsPasseDevis,
} from './tempsPasse';
import { exigerForfaitHorsTempsPasse } from './forfaitMainOeuvre';
import { contenuDevisEtAbonnementSigne, copieAbonnementDevis, donneesAbonnementDevis, exigerAbonnementCopiable, exigerAcompteSurPrixUniques, lireAbonnementDevis, remplacerAbonnementDevis } from './abonnement';
import { annulerDevisEnCascade } from './annulation';
import { DEVIS_A_ENVOYER, lireDemandeEnvoi, lireEnvois, propositionDestinataire, repondreEnvoi, texteEnvoiDevis } from '../documents/envois';
import { envoyerDocument, propositionMicrosoft365 } from '../documents/envoiMicrosoft365';
import { produirePdf, repondrePdf } from '../documents/productionPdf';
import { lireDevisPdf, rendreFichierDevisPdf } from './productionPdf';
import { envoiDevis } from './envois';
import { REFUS_CLE_STATUT_DEVIS, estCleIntegration, journaliserStatutDevis, lireJournalDevis } from './journal';
import { convertirDevis, limiteConversions } from './conversion';
import { devisErreur } from './erreurs';
import { commercialDuplicata, exigerCommercialSignature, exigerDevisDuCommercial, journaliserCommercialDevis, lireCommercialDevis } from './commercial';

// La quantité de la ligne au temps passé suit le minimum et le pas que le devis fige (./tempsPasse.ts).
function exigerLigneAuPas(payload: ReturnType<typeof devisPayload>, reglages: ReglagesTempsPasseDevis) {
  payload.references.forEach((reference, index) => {
    if (reference.tempsPasse) exigerQuantiteTempsPasse(payload.lignesCalculees[index].quantite, reglages);
  });
}

// Client désactivé (#438) : création, duplication, révision et changement de client refusés (choix par défaut de #744).
// Les actions sur un devis existant (conversion, signature, envoi, statut) ont leur propre message
// (refusClientDesactive, ./metier, décision de Nelson du 04-12-2026) ; la constatation de l'acompte et l'annulation
// restent permises (réponses de Nelson du 05-12-2026).
const REFUS_DEVIS_CLIENT_DESACTIVE = 'Ce client est désactivé : il ne reçoit plus de nouveau devis. Réactivez d’abord sa fiche.';

// Un devis au temps passé (décisions de Nelson des 24 et 25-10-2026) fige le pas du réglage de la
// société à sa création, comme le taux d'acompte, et il est refusé (409) tant que ce réglage est vide,
// sans rien écrire ni consommer de numéro. Depuis le lot « facture au temps passé », il fige aussi le
// temps minimum facturé, sa ligne au temps passé vaut ce minimum puis des multiples du pas (400 sinon),
// et un pas réglé avant ce lot, hors de 15, 30, 45 ou 60 minutes, est refusé (409). Le prix de sa ligne au temps passé est fixé par le serveur
// depuis la main d'œuvre (./tempsPasse.ts), et les totaux sont calculés sur les lignes ainsi résolues.
// L'écriture passe par une transaction vérifiée : la cohérence du marqueur et de la ligne au temps
// passé est contrôlée par la base à la validation (migration 20261025120000_devis_temps_passe).
const creerDevis: express.RequestHandler = async (req, res) => { try {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const payload = devisPayload(body);
  lireTauxAcompteSaisi(body);
  lireAcompteExigeSaisi(body);
  const client = await prisma.client.findUnique({ where: { id: payload.clientId }, select: { actif: true } });
  if (!client) throw new DevisSaisieError('Client introuvable.');
  // Client désactivé (#438, décision de Nelson du 30-11-2026 : « Devis pour un client desactivé : A refusée ») : aucun
  // devis ne naît pour lui, comme sa conversion en intervention ou en contrat ; refus avant la numérotation.
  if (!client.actif) throw new DevisConflitError(REFUS_DEVIS_CLIENT_DESACTIVE);
  const auTempsPasse = payload.auTempsPasse ?? false;
  exigerCoherenceTempsPasse(auTempsPasse, payload.references);
  exigerForfaitHorsTempsPasse(auTempsPasse, payload.references);
  const reglagesTempsPasse = await reglagesTempsPasseDuDevis(prisma, auTempsPasse);
  exigerLigneAuPas(payload, reglagesTempsPasse);
  const lignes = await resoudreLignesDevis(prisma, payload, [], ecritPrixAchatDevis(req));
  const totaux = totauxDevis(lignes);
  const parametres = await getParametres();
  const { acompteExige, tauxAcompte } = acompteDevisPayload(body, parametres.tauxAcompteDefaut);
  // Abonnement du devis (lot K-5a-1, ./abonnement.ts) : lu, contrôlé et sa copie du catalogue résolue avant la
  // numérotation, comme les lignes à prix unique : un refus ne consomme aucun numéro.
  const abonnement = lireAbonnementDevis(body, parametres, !!(req as ApiRequest).apiKey);
  exigerAcompteSurPrixUniques(lignes.length, acompteExige);
  const donneesAbonnement = abonnement ? await donneesAbonnementDevis(prisma, abonnement, null) : null;
  // Commercial du devis (sous-lot I-1c, ./commercial.ts) : contrôlé avant la numérotation, comme le reste de la saisie.
  const commercialId = await lireCommercialDevis(prisma, req, body, null);
  const numero = await nouveauNumeroDevis();
  const devis = await transactionVerifiee(tx => tx.devis.create({
    data: { dossierId: crypto.randomUUID(), numero, version: 1, clientId: payload.clientId, objet: payload.objet, commercialId, ...totaux, acompteExige, tauxAcompte, auTempsPasse, ...reglagesTempsPasse,
      lignes: { create: lignes }, ...(donneesAbonnement ? { abonnement: { create: donneesAbonnement } } : {}) },
    include: devisInclude,
  }));
  res.status(201).json(devisPourLecteur(req, decimalToNumber(devis)));
} catch (error) { devisErreur(res, error); } };
const listerDevis: express.RequestHandler = async (req, res) => { try { res.json(devisPourLecteur(req, decimalToNumber(await prisma.devis.findMany({ include: devisInclude, orderBy: { createdAt: 'desc' } })))); } catch (error) { devisErreur(res, error); } };
const modifierDevis: express.RequestHandler = async (req, res) => { try {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const payload = devisPayload(body);
  lireTauxAcompteSaisi(body);
  lireAcompteExigeSaisi(body);
  // Taux par défaut lu avant la transaction, comme pour la duplication : le client global y réclamerait une seconde
  // connexion du pool (#240, #250). Fenêtre de lecture : un changement de ce taux entre cette lecture et la
  // transaction n'est pas vu par la modification en cours ; un taux déjà exigé est gardé, et les réglages du temps
  // passé, eux, sont lus sous le verrou.
  const parametres = await getParametres();
  const { tauxAcompteDefaut } = parametres;
  // Abonnement du devis (lot K-5a-1) : sans la clé, celui en place est gardé ; null le retire ; sinon il est remplacé.
  const abonnement = lireAbonnementDevis(body, parametres, !!(req as ApiRequest).apiKey);
  const devis = await transactionVerifiee(async tx => {
    if (!await verrouillerDevis(tx, paramId(req))) throw new DevisIntrouvableError();
    const precedent = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) }, include: { signature: true, conversions: true, lignes: true, abonnement: abonnementDevisInclude } });
    exigerDevisDuCommercial(req, precedent);
    if (precedent.signature) throw new DevisConflitError('Ce devis est signé : créez une nouvelle révision brouillon pour le modifier.');
    if (precedent.conversions.length) throw new DevisConflitError('Ce devis est déjà converti : il ne peut plus être modifié.');
    if (!['BROUILLON', 'ENVOYE'].includes(precedent.statut)) throw new DevisConflitError('Seuls les devis brouillon ou envoyés, non signés, peuvent être modifiés.');
    const client = await tx.client.findUnique({ where: { id: payload.clientId }, select: { actif: true } });
    if (!client) throw new DevisSaisieError('Client introuvable.');
    // Un devis ne passe pas sur un client désactivé (#438) ; il garde celui qu'il avait, même désactivé depuis (choix par
    // défaut, à confirmer : comme le changement de client d'un chantier).
    if (!client.actif && payload.clientId !== precedent.clientId) throw new DevisConflitError(REFUS_DEVIS_CLIENT_DESACTIVE);
    // Sans « auTempsPasse » dans le corps, le devis garde son marqueur. Un devis déjà au temps passé
    // garde son pas et son minimum figés (vide pour un devis antérieur au lot « facture au temps
    // passé ») ; celui qui y passe prend les réglages du moment, refusés si le pas est vide ou n'est
    // plus admis ; celui qui en sort les perd. Les réglages sont lus dans cette transaction, sur sa
    // connexion.
    const auTempsPasse = payload.auTempsPasse ?? precedent.auTempsPasse;
    exigerCoherenceTempsPasse(auTempsPasse, payload.references);
    exigerForfaitHorsTempsPasse(auTempsPasse, payload.references);
    const reglagesTempsPasse = await reglagesTempsPasseDuDevis(tx, auTempsPasse, precedent);
    exigerLigneAuPas(payload, reglagesTempsPasse);
    const acompte = acompteDevisPayload(body, tauxAcompteDefaut, precedent);
    const lignes = await resoudreLignesDevis(tx, payload, precedent.lignes, ecritPrixAchatDevis(req));
    exigerAcompteSurPrixUniques(lignes.length, acompte.acompteExige);
    // Commercial (sous-lot I-1c) : sans la clé, le devis garde le sien ; un changement s'écrit au journal du devis.
    const commercialId = await lireCommercialDevis(tx, req, body, precedent);
    await tx.devis.update({
      where: { id: precedent.id },
      data: { clientId: payload.clientId, objet: payload.objet, commercialId, ...totauxDevis(lignes), ...acompte, auTempsPasse, ...reglagesTempsPasse,
        lignes: { deleteMany: {}, create: lignes } },
    });
    await journaliserCommercialDevis(tx, req, precedent.id, precedent.commercialId, commercialId);
    await remplacerAbonnementDevis(tx, precedent.id, abonnement, precedent.abonnement);
    return tx.devis.findUniqueOrThrow({ where: { id: precedent.id }, include: devisInclude });
  });
  res.json(devisPourLecteur(req, decimalToNumber(devis)));
} catch (error) { devisErreur(res, error); } };
const creerRevision: express.RequestHandler = async (req, res) => { try {
  const devis = await transactionVerifiee(async tx => {
    if (!await verrouillerDevis(tx, paramId(req))) throw new DevisIntrouvableError();
    const precedent = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) }, include: devisInclude });
    exigerDevisDuCommercial(req, precedent);
    if (!precedent.signature) throw new DevisConflitError('Seul un devis signé peut ouvrir une nouvelle révision.');
    if (precedent.conversions.length) throw new DevisConflitError('Ce devis est déjà converti : il ne peut plus être révisé.');
    const versionPlusRecente = await tx.devis.findFirst({ where: { dossierId: precedent.dossierId, version: { gt: precedent.version } }, select: { id: true } });
    if (versionPlusRecente) throw new DevisConflitError('Seule la dernière version du dossier peut être révisée.');
    // Une révision est un devis nouveau : elle ne naît pas pour un client désactivé (#438 ; choix par défaut, le plus
    // restrictif, à confirmer).
    if (!await tx.client.findFirst({ where: { id: precedent.clientId, actif: true }, select: { id: true } })) throw new DevisConflitError(REFUS_DEVIS_CLIENT_DESACTIVE);
    const version = ((await tx.devis.aggregate({ where: { dossierId: precedent.dossierId }, _max: { version: true } }))._max.version ?? 0) + 1;
    return tx.devis.create({ data: {
      dossierId: precedent.dossierId, numero: precedent.numero, version, clientId: precedent.clientId, objet: precedent.objet,
      // Le commercial du devis signé aussi (sous-lot I-1c), même désactivé depuis : il se change sur la révision brouillon.
      commercialId: precedent.commercialId,
      totalHt: precedent.totalHt, totalTva: precedent.totalTva, totalTtc: precedent.totalTtc,
      acompteExige: precedent.acompteExige, tauxAcompte: precedent.tauxAcompte,
      // Une révision reprend le devis signé à l'identique : marqueur, pas et minimum figés du temps
      // passé compris (un devis antérieur au lot « facture au temps passé » garde son minimum vide).
      auTempsPasse: precedent.auTempsPasse, pasTempsPasseMinutes: precedent.pasTempsPasseMinutes, tempsMinimumMinutes: precedent.tempsMinimumMinutes,
      acompteRecuLe: precedent.acompteRecuLe, acompteMontant: precedent.acompteMontant,
      acompteReference: precedent.acompteReference, acompteConstateParId: precedent.acompteConstateParId,
      lignes: { create: precedent.lignes.map(copieLigneDevis) },
      // Son abonnement aussi (lot K-5a-1), à l'identique.
      abonnement: copieAbonnementDevis(precedent.abonnement),
    }, include: devisInclude });
  });
  res.status(201).json(devisPourLecteur(req, decimalToNumber(devis)));
} catch (error) { devisErreur(res, error); } };
const signerDevis: express.RequestHandler = async (req, res) => { try {
  const signataire = typeof req.body?.signataire === 'string' ? req.body.signataire.trim() : '';
  if (signataire.length < 2 || signataire.length > 200 || req.body?.confirme !== true) throw new DevisSaisieError('Le signataire et sa confirmation explicite sont obligatoires.');
  const signature = await transactionVerifiee(async tx => {
    if (!await verrouillerDevis(tx, paramId(req))) throw new DevisIntrouvableError();
    const devis = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) }, include: { lignes: { orderBy: { ordre: 'asc' } }, signature: true, conversions: true, abonnement: abonnementDevisInclude } });
    exigerDevisDuCommercial(req, devis);
    if (devis.signature) throw new DevisConflitError('Ce devis est déjà signé.');
    if (devis.conversions.length) throw new DevisConflitError('Ce devis est déjà converti : il ne peut plus être signé.');
    if (devis.statut === 'ANNULE' || devis.statut === 'REFUSE') throw new DevisConflitError('Ce devis ne peut plus être signé dans son état actuel.');
    if (!await clientDuDevisActif(tx, devis.clientId)) throw new DevisConflitError(refusClientDesactive('il ne peut pas être signé'));
    // Commercial du devis (sous-lot I-1c ; réponse de Nelson du 27-12-2026, « Oui, obligatoire pour signer ») : exigé tant que
    // le réglage de la société l'est, et encore commercial actif s'il est choisi (./commercial.ts).
    await exigerCommercialSignature(tx, devis);
    // Début de l'abonnement d'un particulier (lot K-5a-2 ; avis de l'expert-comptable sur #1034, R-1034-3) : le devis le date
    // avant sa signature (réponse de Nelson du 25-12-2026, 00:31:52 UTC, « Date de début obligatoire »).
    if (devis.abonnement && !devis.abonnement.dateDebutPrevue && (await tx.client.findUnique({ where: { id: devis.clientId }, select: { typeClient: true } }))?.typeClient === 'PARTICULIER') {
      throw new DevisSaisieError('Pour un client particulier, indiquez la date de début de l’abonnement avant de faire signer le devis.');
    }
    // L'abonnement du devis entre dans le contenu signé quand il en porte un (lot K-5a-1, ./abonnement.ts).
    const empreinte = crypto.createHash('sha256').update(JSON.stringify(contenuDevisEtAbonnementSigne(devis)), 'utf8').digest('hex');
    // Lot 6a-2 : le devis signé, figé, s'imprimera depuis ces copies, et non depuis la société et
    // la fiche client vivantes. Sans identité complète, la signature est refusée sans rien écrire.
    const identiteEmetteurId = await figerIdentiteEmetteur(tx, 'd’enregistrer la signature d’un devis');
    // Lot 6a-2 bis : le client doit lui aussi être identifié (nom et adresse de facturation, plus le SIREN d'un client
    // « B2B France » ou « Entité publique » depuis FE-2d-2, réponse Q1 A). Sa fiche et son site
    // sont relus ici, sous le verrou du devis et avant toute écriture du devis ; un refus annule la
    // transaction, copie de l'identité de la société comprise. La société passe en premier.
    const { raisonSociale, siteFacturation } = await exigerIdentiteClient(tx, devis.clientId, 'd’enregistrer la signature d’un devis');
    // Le fuseau, qui date le devis imprimé, est lu sous le verrou partagé de la société pris ci-dessus.
    const { fuseauHoraire } = await tx.companySettings.findUniqueOrThrow({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
    // Une date de début passée ne se signe pas (avis de l'expert-comptable sur #1040, V-1040-1) : des périodes antérieures à
    // l'accord du client deviendraient facturables dès la conversion. Comparée au jour civil de la société, dans ce fuseau.
    // Réponse de Nelson du 25-12-2026 (17:48:33 UTC) à V-1040-1 : « Oui, refusée à la signature ». Un refus annule la
    // transaction, copies des identités comprises.
    const debutAbonnement = devis.abonnement?.dateDebutPrevue?.toISOString().slice(0, 10);
    if (debutAbonnement && debutAbonnement < aujourdHuiEntreprise(fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) {
      throw new DevisSaisieError(`La date de début de l’abonnement, le ${debutAbonnement.split('-').reverse().join('-')}, est passée : modifiez-la avant de faire signer le devis.`);
    }
    const auteur = (req as AuthRequest).user;
    if (!auteur) throw new DevisConflitError('Une session humaine active est obligatoire pour signer un devis.');
    await journaliserStatutDevis(tx, req as AuthRequest, devis.id, devis.statut, 'ACCEPTE');
    await tx.devis.update({ where: { id: devis.id }, data: { statut: 'ACCEPTE' } });
    return tx.devisSignature.create({
      data: { devisId: devis.id, enregistreParId: auteur.id, signataire, empreinte, identiteEmetteurId, clientRaisonSociale: raisonSociale, clientAdresse: formaterAdresseFacturation(siteFacturation), fuseauHoraire: fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT },
      select: { id: true, signataire: true, empreinte: true, signeLe: true, enregistreParId: true },
    });
  });
  res.status(201).json(signature);
} catch (error) { devisErreur(res, error); } };

// PDF du devis (lot 6a-2), lu puis rendu par devis/productionPdf.ts (lot 6b-1a). Toutes les lectures se
// font dans un même instantané (REPEATABLE READ) : un devis modifié pendant l'impression ne mêle jamais
// ses anciens totaux à ses nouvelles lignes, ni l'identité à un autre logo. Le rendu suit la transaction.
const imprimerDevis: express.RequestHandler = async (req, res) => { try {
  repondrePdf(res, await produirePdf(tx => lireDevisPdf(tx, paramId(req)), rendreFichierDevisPdf, { isolationLevel: 'RepeatableRead' }));
} catch (error) { devisErreur(res, error); } };

// Envoi du devis par la messagerie de l'utilisateur (lot 6a-3) : destinataire, objet et texte
// proposés, et envois déjà préparés, du plus récent au plus ancien. La raison sociale de l'objet est
// celle du PDF : un devis non signé exige donc, comme son PDF, l'identité complète de la société.
// Une même photo de la base pour le devis, l'identité et le journal. microsoft365 : l'envoi par
// Microsoft 365 est proposé (lot 6b-1b, documents/envoiMicrosoft365.ts).
const lireEnvoisDevis: express.RequestHandler = async (req, res) => { try {
  const lu = await transactionVerifiee(async tx => {
    const devis = await tx.devis.findUnique({ where: { id: paramId(req) }, include: DEVIS_A_ENVOYER });
    if (!devis) return null;
    const { objet, corps } = await texteEnvoiDevis(tx, devis);
    return { proposition: { destinataire: await propositionDestinataire(tx, devis.clientId), objet, corps, microsoft365: await propositionMicrosoft365(tx) }, envois: await lireEnvois(tx, { devisId: devis.id }) };
  }, { isolationLevel: 'RepeatableRead' });
  if (!lu) return void res.status(404).json({ error: 'Devis introuvable.' });
  res.json(lu);
} catch (error) { devisErreur(res, error); } };

// Enregistre l'envoi, sous le verrou du devis (./envois.ts) : préparé par la messagerie (l'écran
// télécharge le PDF avant cet appel), ou fait par Microsoft 365 (lot 6b-1b). Un brouillon passe
// « envoyé » (décision de Nelson du 23-10-2026, lot 6a-3 bis) ; un refus n'écrit rien, statut compris.
const envoyerDevis: express.RequestHandler = async (req, res) => { try {
  repondreEnvoi(res, await envoyerDocument(req as AuthRequest, lireDemandeEnvoi(req.body), envoiDevis(paramId(req), req as AuthRequest)));
} catch (error) { devisErreur(res, error); } };

// Cycle de vie d'un devis. `ANNULE` ne figure dans aucune liste de destinations : on n'y
// entre que par la route d'annulation, qui exige un motif et vérifie le chantier lié — et
// on n'en sort jamais. `EN_ATTENTE_ACOMPTE` est le choix explicite fait après acceptation :
// ouvrir le chantier tout de suite, ou attendre l'acompte. Un devis accepté qui exige un acompte
// peut y passer tant qu'il n'est pas converti et que son acompte n'est pas constaté (#578) ; il ne
// repasse « accepté » qu'acompte constaté. Depuis la décision de Nelson du
// 17-11-2026 (« L'acompte ne bloque que le chantier »), ce statut ne retient que le chantier :
// une intervention ou un contrat se créent sans attendre l'acompte.
const TRANSITIONS_DEVIS: Record<string, string[]> = {
  BROUILLON: ['ENVOYE'],
  ENVOYE: ['REFUSE', 'BROUILLON'],
  ACCEPTE: ['EN_ATTENTE_ACOMPTE'],
  EN_ATTENTE_ACOMPTE: ['ACCEPTE'],
  REFUSE: [],
  ANNULE: [],
};

// Un devis converti est figé : il ne peut plus qu'être annulé, par sa propre route, avec ce qu'il a
// créé (lot 4 suite) ; la route de statut ne le change plus. Seule la constatation de l'acompte repasse
// « accepté » un devis converti en intervention ou en contrat depuis l'attente d'acompte, pour l'ouverture
// de son chantier (décision de Nelson du 17-11-2026, « L'acompte ne bloque que le chantier »).
function refusStatutFige(devis: { statut: string; conversions: { cibleType: string }[] }): string | null {
  if (devis.statut === 'ANNULE') return 'Ce devis est annulé : son statut ne peut plus changer.';
  if (devis.conversions.some(c => c.cibleType === 'CHANTIER')) return 'Le chantier de ce devis est déjà ouvert : seule une annulation peut revenir dessus.';
  if (devis.conversions.length) return 'Ce devis est déjà converti : son statut ne change plus.';
  return null;
}
const changerStatutDevis: express.RequestHandler = async (req, res) => { try {
  // Journal du cycle de vie (./journal.ts) : une clé d'intégration est refusée avant toute validation.
  if (estCleIntegration(req)) return void res.status(403).json({ error: REFUS_CLE_STATUT_DEVIS });
  const statut = String((req.body ?? {}).statut || '');
  // Sous le verrou du devis : un changement de statut concurrent d'une conversion attend sa fin
  // et lit alors le chantier ouvert (statut figé), au lieu d'écraser le statut d'un devis converti.
  const maj = await transactionVerifiee(async tx => {
    if (!await verrouillerDevis(tx, paramId(req))) return null;
    const devis = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) }, include: { conversions: true } });
    exigerDevisDuCommercial(req, devis);
    const fige = refusStatutFige(devis);
    if (fige) throw new DevisSaisieError(fige);
    if (!TRANSITIONS_DEVIS[devis.statut]?.includes(statut)) throw new DevisSaisieError(`Transition ${devis.statut} → ${statut} interdite.`);
    // Passer en attente d'acompte n'a de sens que si le devis en exige un.
    if (statut === 'EN_ATTENTE_ACOMPTE' && !devis.acompteExige) throw new DevisSaisieError('Ce devis n’exige pas d’acompte.');
    // Acompte déjà constaté : plus rien à attendre. Sinon, converti ensuite en intervention ou en contrat (admis depuis
    // l'attente d'acompte, décision de Nelson du 17-11-2026), le devis ne repasserait plus « accepté » (statut figé,
    // constatation déjà faite) et son chantier ne s'ouvrirait jamais (#578).
    if (statut === 'EN_ATTENTE_ACOMPTE' && devis.acompteRecuLe) throw new DevisSaisieError('L’acompte de ce devis a déjà été constaté.');
    if (statut === 'ACCEPTE' && devis.statut === 'EN_ATTENTE_ACOMPTE' && !devis.acompteRecuLe) throw new DevisSaisieError('L’acompte de ce devis n’a pas encore été constaté.');
    if (!await clientDuDevisActif(tx, devis.clientId)) throw new DevisConflitError(refusClientDesactive('son statut ne peut pas changer'));
    await journaliserStatutDevis(tx, req as AuthRequest, devis.id, devis.statut, statut);
    return tx.devis.update({ where: { id: devis.id }, data: { statut }, include: devisInclude });
  });
  if (!maj) return void res.status(404).json({ error: 'Devis introuvable.' });
  res.json(devisPourLecteur(req, decimalToNumber(maj)));
} catch (error) { devisErreur(res, error); } };

export function enregistrerRoutesDevis(app: Express): void {
  // Taux préremplis de l'abonnement d'un devis (lot K-5b) : la saisie d'un devis propose la remise pour paiement d'avance de
  // la périodicité et l'augmentation annuelle de la société, comme la création d'un contrat récurrent, dont la route des
  // remises (GET /api/contrats-recurrents/remises) est réservée à la gestion des contrats récurrents. Mêmes quatre taux, à qui
  // écrit les devis, en session seulement (aucune route /api/v1) ; le choix 4 de K-5a-1 (#1034) les rend déjà lisibles par
  // « devis:write » une fois le devis enregistré (choix par défaut, à confirmer). Lecture seule.
  app.get('/api/devis/taux-abonnement', requireAuth, requirePermission('devis:write'), async (_req, res) => {
    try {
      const parametres = await getParametres();
      res.json({
        tauxRemiseTrimestrielle: parametres.tauxRemiseTrimestrielle ?? null,
        tauxRemiseSemestrielle: parametres.tauxRemiseSemestrielle ?? null,
        tauxRemiseAnnuelle: parametres.tauxRemiseAnnuelle ?? null,
        tauxAugmentationAbonnements: parametres.tauxAugmentationAbonnements,
      });
    } catch {
      res.status(500).json({ error: 'Lecture des taux de l’abonnement impossible.' });
    }
  });
  // Fiches actives du catalogue, pour composer un devis : réservé aux porteurs du droit devis
  // (jamais le technicien, qui ne l'a jamais). La recherche porte sur la référence et la
  // désignation ; 50 fiches au plus, triées par désignation (choix par défaut, à confirmer).
  // Devis au temps passé : une main d'œuvre expose aussi son prix à l'heure sous contrat, et son
  // drapeau, pour le choix du tarif. Depuis la ligne au jour ou à la demi-journée (lot « budget et
  // heures prévues du chantier », troisième PR), elle expose aussi ses forfaits jour et ses prix de la
  // demi-journée, hors contrat et sous contrat (prix de vente, vides pour une demi-journée non réglée),
  // pour le choix du forfait et du tarif ; jamais ses heures par jour, que le serveur copie seul en
  // minutes prévues. `mainOeuvre=1` ne propose que les mains d'œuvre actives (prestations), toutes, sans
  // la limite de 50 fiches : l'écran du devis les liste sans recherche (choix par défaut, à confirmer).
  app.get('/api/devis/catalogue', requireAuth, requirePermission('devis:write'), async (req, res) => {
    try {
      const recherche = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
      const famille = req.query.famille === undefined ? null : catalogueFamily(String(req.query.famille));
      if (req.query.famille !== undefined && !famille) return void res.status(400).json({ error: 'Famille de catalogue inconnue.' });
      const mainsOeuvreSeules = req.query.mainOeuvre === '1';
      if (mainsOeuvreSeules && famille && famille !== 'prestations') return void res.status(400).json({ error: 'Une main d’œuvre est une prestation du catalogue.' });
      const filtre = { actif: true, ...(recherche ? { OR: [{ reference: { contains: recherche, mode: 'insensitive' as const } }, { nom: { contains: recherche, mode: 'insensitive' as const } }] } : {}) };
      const familles = mainsOeuvreSeules ? (['prestations'] as CatalogueFamily[]) : famille ? [famille] : (['prestations', 'articles', 'equipements'] as CatalogueFamily[]);
      const voitPrixAchat = voitPrixAchatDevis(req);
      const fiches = (await Promise.all(familles.map(async (f) => {
        const lignes = await (catalogueModels[f] as unknown as { findMany: (args: unknown) => Promise<Record<string, unknown>[]> })
          .findMany({ where: mainsOeuvreSeules ? { ...filtre, estMainOeuvre: true } : filtre, orderBy: { nom: 'asc' }, take: mainsOeuvreSeules ? undefined : 50 });
        return lignes.map((fiche) => ({
          famille: f, id: fiche.id, reference: fiche.reference, nom: fiche.nom,
          unite: (fiche.unite as string | undefined) ?? null, nature: NATURE_DEVIS_PAR_FAMILLE[f],
          prixVenteHt: fiche.prixVenteHt, tauxTva: fiche.tauxTva,
          ...(fiche.estMainOeuvre === true ? {
            estMainOeuvre: true, prixHeureSousContratHt: fiche.prixHeureSousContratHt,
            prixJourHorsContratHt: fiche.prixJourHorsContratHt, prixJourSousContratHt: fiche.prixJourSousContratHt,
            prixDemiJourneeHorsContratHt: fiche.prixDemiJourneeHorsContratHt ?? null, prixDemiJourneeSousContratHt: fiche.prixDemiJourneeSousContratHt ?? null,
          } : {}),
          ...(voitPrixAchat ? { prixAchatHt: fiche.prixAchatHt ?? null } : {}),
        }));
      }))).flat().sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr')).slice(0, mainsOeuvreSeules ? undefined : 50);
      res.json(decimalToNumber(fiches));
    } catch {
      res.status(500).json({ error: 'Lecture du catalogue impossible.' });
    }
  });

  routeMixte('get', '/devis', 'devis:read', listerDevis, [requirePermission('devis:read')]);
  routeMixte('post', '/devis', 'devis:write', creerDevis, [requirePermission('devis:write')]);
  routeMixte('patch', '/devis/:id', 'devis:write', modifierDevis, [requirePermission('devis:write')]);
  routeMixte('post', '/devis/:id/revisions', 'devis:write', creerRevision, [requirePermission('devis:write')]);
  // La signature engage une personne identifiée : aucune clé d'intégration ne peut l'émettre.
  app.post('/api/devis/:id/signature', requireAuth, requirePermission('devis:write'), signerDevis);
  // PDF du devis (lot 6a-2) : porteurs du droit de lecture des devis, en session seulement (celui des
  // factures suit factures/droits.ts : l'administration, et l'assistante technique pour les pièces de son poste).
  app.get('/api/devis/:id/document.pdf', requireAuth, requirePermission('devis:read'), imprimerDevis);
  // Envoi par la messagerie et journal des envois (lot 6a-3) : en session seulement, comme le PDF ;
  // la lecture avec le droit de lecture des devis, l'enregistrement avec le droit de les écrire.
  app.get('/api/devis/:id/envois', requireAuth, requirePermission('devis:read'), lireEnvoisDevis);
  app.post('/api/devis/:id/envois', requireAuth, requirePermission('devis:write'), envoyerDevis);
  // Journal du cycle de vie d'un devis (./journal.ts) : en session seulement, avec le droit de lecture des devis, comme le
  // journal de ses envois ; même nom que les lectures des autres parents du journal commun.
  app.get('/api/devis/:id/journal-saisies', requireAuth, requirePermission('devis:read'), lireJournalDevis);

  routeMixte('put', '/devis/:id/statut', 'devis:write', changerStatutDevis, [requirePermission('devis:write')]);

  routeMixte('post', '/devis/:id/convertir', 'devis:write', convertirDevis, [requirePermission('devis:write')]);

  // Devis qui peuvent ouvrir leur chantier : mêmes conditions que la conversion ci-dessus (accepté,
  // signé, acompte constaté s'il est exigé, dernière version non annulée de son dossier, pas encore
  // de chantier ni deux conversions, ou trois avec un abonnement, aucune autre version du dossier convertie,
  // référence d'affaire portée par aucun chantier, au moins une ligne à prix unique). Un devis déjà converti en
  // intervention, en contrat ou en abonnement y reste, pour une conversion de plus (lot 4 suite, lot K-5a-2).
  // Ils alimentent le formulaire « Ouvrir le chantier d'une affaire » de l'Administration. Réservé à l'interface, comme le formulaire. Un devis d'un client désactivé n'y figure
  // pas : sa conversion est refusée (décision de Nelson du 04-12-2026).
  // Le commercial du devis (sous-lot I-1c) est rendu pour être proposé d'office à l'ouverture (Administration > Ouvrir le chantier
  // d'une affaire) : le chantier le reprend, sauf autre choix de l'administration ou de l'assistante technique.
  app.get('/api/devis/a-convertir', requireAuth, requirePermission('devis:read'), requirePermission('devis:write'), async (_req, res) => { try {
    const candidats = await prisma.devis.findMany({
      where: { statut: 'ACCEPTE', signature: { isNot: null }, conversions: { none: { cibleType: 'CHANTIER' } }, OR: [{ acompteExige: false }, { acompteRecuLe: { not: null } }], client: { actif: true }, lignes: { some: {} } },
      select: { id: true, dossierId: true, numero: true, version: true, objet: true, totalHt: true, client: { select: { id: true, raisonSociale: true } }, commercial: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const versions = await prisma.devis.groupBy({
      by: ['dossierId'], where: { dossierId: { in: candidats.map(d => d.dossierId) }, statut: { not: 'ANNULE' } }, _max: { version: true },
    });
    const derniere = new Map(versions.map(v => [v.dossierId, v._max.version]));
    const conversionsDuDossier = new Map<string, { devisId: string; cibleType: string }[]>();
    for (const c of await prisma.devisConversion.findMany({ where: { dossierId: { in: candidats.map(d => d.dossierId) } }, select: { dossierId: true, devisId: true, cibleType: true } })) {
      conversionsDuDossier.set(c.dossierId, [...(conversionsDuDossier.get(c.dossierId) ?? []), c]);
    }
    const encoreConvertible = (d: { id: string; dossierId: string }) => {
      const conversions = conversionsDuDossier.get(d.dossierId) ?? [];
      return conversions.length < limiteConversions([...conversions.map(c => c.cibleType), 'CHANTIER']) && conversions.every(c => c.devisId === d.id);
    };
    const referencesPrises = new Set((await prisma.chantier.findMany({
      where: { numeroDevis: { in: candidats.map(d => d.numero) } }, select: { numeroDevis: true },
    })).map(c => c.numeroDevis));
    res.json(decimalToNumber(candidats.filter(d => derniere.get(d.dossierId) === d.version
      && encoreConvertible(d) && !referencesPrises.has(d.numero))));
  } catch (error) { devisErreur(res, error); } });

  // --- Constatation de l'acompte ---
  // Tant que le module paiements (phase 9) n'existe pas, la réception d'un acompte se
  // constate à la main : date, montant et référence du règlement, par un administrateur.
  // Le rapprochement bancaire alimentera ces mêmes champs plus tard sans changer la règle.
  // Réservée aux administrateurs : constater un encaissement débloque l'ouverture d'un
  // chantier, ce n'est pas un geste que celui qui a vendu l'affaire se rend à lui-même.
  // Permise pour un client désactivé (réponse 1 de Nelson du 05-12-2026 : « un argent déjà reçu doit pouvoir
  // s'enregistrer ») : elle peut repasser « accepté » un devis en attente d'acompte, mais la conversion reste refusée
  // tant que le client est désactivé (refusClientDesactive, ./metier).
  app.post('/api/devis/:id/acompte', requireAuth, requireAdmin, async (req, res) => { try {
    // Sous le verrou du devis, comme son statut, qu'il peut faire passer à « accepté ».
    const maj = await transactionVerifiee(async tx => {
      if (!await verrouillerDevis(tx, paramId(req))) return null;
      const devis = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) } });
      if (devis.statut === 'ANNULE') throw new DevisSaisieError('Ce devis est annulé.');
      if (!devis.acompteExige) throw new DevisSaisieError('Ce devis n’exige pas d’acompte.');
      if (devis.acompteRecuLe) throw new DevisSaisieError('L’acompte de ce devis a déjà été constaté.');

      const recuLe = dateIsoStricte((req.body ?? {}).recuLe);
      if (!recuLe) throw new DevisSaisieError('La date de réception doit être valide au format JJ-MM-AAAA.');
      const montant = nombreDecimalNonNegatif((req.body ?? {}).montant, 10);
      if (montant === null) throw new DevisSaisieError('Le montant de l’acompte doit être un nombre strictement positif.');
      const reference = String((req.body ?? {}).reference ?? '').trim();
      if (!reference) throw new DevisSaisieError('La référence du règlement est requise.');

      // Journal du cycle de vie (./journal.ts) : seulement si le constat change le statut (attente d'acompte → accepté).
      await journaliserStatutDevis(tx, req as AuthRequest, devis.id, devis.statut, devis.statut === 'EN_ATTENTE_ACOMPTE' ? 'ACCEPTE' : devis.statut);
      return tx.devis.update({
        where: { id: devis.id },
        data: {
          acompteRecuLe: recuLe, acompteMontant: montant, acompteReference: reference,
          acompteConstateParId: (req as AuthRequest).user!.id,
          // Constater l'acompte remet le devis en état d'être converti.
          statut: devis.statut === 'EN_ATTENTE_ACOMPTE' ? 'ACCEPTE' : devis.statut,
        },
        include: devisInclude,
      });
    });
    if (!maj) return void res.status(404).json({ error: 'Devis introuvable.' });
    res.json(devisPourLecteur(req, decimalToNumber(maj)));
  } catch (error) { devisErreur(res, error); } });

  // --- Annulation d'un devis, et de ce qu'il a créé ---
  // C'est le SEUL chemin qui revient sur une affaire ouverte par erreur : un chantier ne se
  // supprime plus (cf. DELETE /api/chantiers/:id). Réservée aux administrateurs, elle exige
  // un motif, et elle est refusée dès qu'une heure ou un achat a été saisi sur le chantier —
  // à ce stade l'affaire a commencé à vivre, on ne l'efface pas, on la mène à son terme.
  //
  // Le chantier n'est pas détruit mais archivé : il sort des listes, des coûts, des marges et
  // des commissions, et conserve la raison de son annulation, que son journal des saisies garde aussi
  // (lot AG-c, décision de Nelson du 28-11-2026). Depuis le lot 4 suite, le contrat de
  // maintenance et l'intervention créés par le devis sont annulés avec lui, dans la même
  // transaction (règles et ordre des verrous : ./annulation.ts). Une annulation ne s'annule pas ;
  // la reprise passe par la duplication du devis (cf. POST /devis/:id/duplication).
  app.post('/api/devis/:id/annulation', requireAuth, requireAdmin, async (req, res) => { try {
    const motif = String((req.body ?? {}).motif ?? '').trim();
    if (!motif) throw new DevisSaisieError('Un motif d’annulation est obligatoire.');
    const resultat = await transactionVerifiee(tx => annulerDevisEnCascade(tx, paramId(req), motif, req as AuthRequest));
    res.json({ ...resultat, devis: devisPourLecteur(req, decimalToNumber(resultat.devis)) });
  } catch (error) { devisErreur(res, error); } });

  // --- Duplication ---
  // Reprend un devis à l'identique — client, objet, lignes, option d'acompte — avec son
  // PROPRE numéro d'affaire et un dossier neuf. C'est la voie de reprise après une annulation :
  // on ne ressuscite pas un devis annulé, on en refait un. Le duplicata repart en BROUILLON,
  // donc à renvoyer et à faire réaccepter : dupliquer ne contourne pas l'accord du client.
  // Le lien vers l'origine évite de retrouver deux devis jumeaux sans savoir lequel remplace
  // l'autre. Le taux d'acompte est relu depuis les paramètres du jour : un duplicata est un
  // devis neuf, il suit la politique en vigueur au moment où il est émis. Un taux par défaut
  // réglé à 0 % donne un duplicata sans acompte (réponse de Nelson du 17-11-2026).
  // La source est lue sous son verrou, dans la transaction qui crée le duplicata, comme pour une
  // révision : une modification en cours est attendue puis copiée en entier, lignes et totaux.
  // Le taux et le numéro d'affaire sont lus avant, sur le client global : pendant la transaction,
  // chaque appel réclamerait une seconde connexion du pool en gardant la première, et des
  // duplications simultanées l'épuiseraient. Un devis introuvable ne consomme pas de numéro.
  // Devis au temps passé : le marqueur et la ligne au temps passé (son tarif et son prix figés)
  // suivent la copie à l'identique ; le pas et le temps minimum facturé, comme le taux d'acompte, sont
  // relus des réglages du jour, et la duplication est refusée (409), sans consommer de numéro, tant que
  // le pas est vide ou n'est plus admis, ou si la quantité de la ligne copiée ne suit pas ces réglages
  // (choix par défaut, à confirmer : refus plutôt qu'une quantité ajustée en silence).
  // TVA française (commun/tva.ts) : un duplicata est une saisie nouvelle ; une ligne copiée d'un autre taux,
  // saisie avant le lot « TVA française », la refuse de même (409), sans consommer de numéro.
  app.post('/api/devis/:id/duplication', requireAuth, requirePermission('devis:write'), async (req, res) => { try {
    const apercu = await prisma.devis.findUnique({ where: { id: paramId(req) }, select: { id: true, auTempsPasse: true, client: { select: { actif: true } }, lignes: { select: { quantite: true, tempsPasse: true, tauxTva: true } }, abonnement: abonnementDevisInclude } });
    if (!apercu) return void res.status(404).json({ error: 'Devis introuvable.' });
    // Un duplicata est un devis nouveau : pas pour un client désactivé (#438 ; choix par défaut, à confirmer), refusé
    // avant la numérotation pour ne consommer aucun numéro.
    if (!apercu.client.actif) throw new DevisConflitError(REFUS_DEVIS_CLIENT_DESACTIVE);
    const parametres = await getParametres();
    const { tauxAcompteDefaut, pasTempsPasseMinutes, tempsMinimumMinutes } = parametres;
    const reglagesDuJour = () => reglagesTempsPasseDeLaSociete({ pasTempsPasseMinutes, tempsMinimumMinutes });
    // Ligne au temps passé copiée : elle doit suivre le minimum et le pas du jour, que la copie fige.
    const exigerLigneCopiee = (ligne: { quantite: unknown } | undefined, reglages: ReglagesTempsPasseDevis) => {
      if (!ligne) return;
      try {
        exigerQuantiteTempsPasse(Number(ligne.quantite), reglages);
      } catch (error) {
        if (!(error instanceof TempsPasseSaisieError)) throw error;
        throw new TempsPasseConflitError(`Duplication impossible : la ligne au temps passé du devis copié (${Number(ligne.quantite).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} h) ne suit pas les réglages du jour, un minimum de ${dureeTempsPasse(reglages.tempsMinimumMinutes!)} puis des tranches de ${reglages.pasTempsPasseMinutes} minutes. Créez un nouveau devis.`);
      }
    };
    const exigerTauxCopies = (lignes: { tauxTva: unknown }[]) => {
      if (lignes.some((ligne) => !estTauxTvaFrancais(ligne.tauxTva))) throw new DevisConflitError('Duplication impossible : une ligne du devis copié porte un taux de TVA non accepté (0 %, 5,5 %, 10 % ou 20 %). Créez un nouveau devis.');
    };
    exigerTauxCopies(apercu.lignes);
    if (apercu.auTempsPasse) exigerLigneCopiee(apercu.lignes.find((ligne) => ligne.tempsPasse), reglagesDuJour());
    // Abonnement copié (lot K-5a-1) : ses conditions suivent les bornes du jour (./abonnement.ts).
    exigerAbonnementCopiable(apercu.abonnement, parametres);
    const numero = await nouveauNumeroDevis();
    const duplicata = await transactionVerifiee(async tx => {
      if (!await verrouillerDevis(tx, paramId(req))) return null;
      const source = await tx.devis.findUniqueOrThrow({ where: { id: paramId(req) }, include: devisInclude });
      const reglagesTempsPasse: ReglagesTempsPasseDevis = source.auTempsPasse ? reglagesDuJour() : { pasTempsPasseMinutes: null, tempsMinimumMinutes: null };
      exigerTauxCopies(source.lignes);
      if (source.auTempsPasse) exigerLigneCopiee(source.lignes.find((ligne) => ligne.tempsPasse), reglagesTempsPasse);
      exigerAbonnementCopiable(source.abonnement, parametres);
      return tx.devis.create({
        data: {
          dossierId: crypto.randomUUID(), numero, version: 1,
          clientId: source.clientId, objet: source.objet,
          totalHt: source.totalHt, totalTva: source.totalTva, totalTtc: source.totalTtc,
          acompteExige: source.acompteExige && Number(tauxAcompteDefaut) > 0,
          tauxAcompte: source.acompteExige && Number(tauxAcompteDefaut) > 0 ? tauxAcompteDefaut : null,
          auTempsPasse: source.auTempsPasse,
          ...reglagesTempsPasse,
          origineDevisId: source.id,
          // Commercial du duplicata, nouvelle affaire (sous-lot I-1c, ./commercial.ts).
          commercialId: await commercialDuplicata(tx, req, source),
          lignes: { create: source.lignes.map(copieLigneDevis) },
          abonnement: copieAbonnementDevis(source.abonnement),
        },
        include: devisInclude,
      });
    });
    if (!duplicata) return void res.status(404).json({ error: 'Devis introuvable.' });
    res.status(201).json(devisPourLecteur(req, decimalToNumber(duplicata)));
  } catch (error) { devisErreur(res, error); } });
}
