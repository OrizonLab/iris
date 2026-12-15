import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireGestionFactures } from '../../http/gardes';
import { gereLesContratsRecurrents } from '../../droits/roles';
import { paramId } from '../../http/requete';
import {
  FUSEAU_HORAIRE_PAR_DEFAUT, jourCivilEntreprise, dateEmissionEstFuture, dateSeuleEnJourCivil, dateIsoStricte, dateFrancaise,
} from '../../commun/dates';
import {
  decimalToNumber, PLAFOND_MONTANT, FactureInvalideError, tauxUtilises, baseHtDuTaux, tvaDuTaux, arrondiCommercialLigneHt,
  centimesTtcLigne, sommeExacte, differenceExacte, totauxPiece,
} from '../../commun/montants';
import { cleEnvoiValide, nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais, REFUS_TAUX_TVA, tauxFr } from '../../commun/tva';
import { csvComptable } from '../../commun/csv';
import { getCompanySettings } from '../administration/metier';
import { getParametres } from '../parametres/metier';
import { CLES_COMPTABLES, verrouillerParametrageComptable, ImputationIncompletError, ecrituresPourPiece } from '../comptabilite/metier';
import {
  factureInclude, formaterAdresseFacturation, FactureRattachementRefuse, ventilationTvaDerivee, ventilationFacture,
  AvoirPlafondError, derniereDateFactureNumerotee, refusDocumentFacture, refuserOrigineAnnulee,
} from './metier';
import { tempsPasseDeLaChaine } from './tempsPasse';
import { champsIdentiteManquants, figerIdentiteEmetteur, IdentiteEmetteurIncompleteError, verrouillerSocietePartage } from '../documents/identite';
import { exigerIdentiteClient, IdentiteClientIncompleteError } from '../documents/identiteClient';
import { avecSoldes, synchroniserStatutReglement } from '../reglements/metier';
import { lireReglementsEtAvoirsDeLaFacture } from '../reglements/lectureFacture';
import { FACTURE_A_ENVOYER, SaisieEnvoiInvalideError, lireDemandeEnvoi, lireEnvois, propositionDestinataire, repondreEnvoi, texteEnvoiFacture } from '../documents/envois';
import { envoyerDocument, propositionMicrosoft365 } from '../documents/envoiMicrosoft365';
import { produirePdf, repondrePdf } from '../documents/productionPdf';
import { lireFacturePdf, rendreFichierFacturePdf } from './productionPdf';
import { envoiFacture } from './envois';
import { facturesVisibles, journalPourLeLecteur, pieceVisible } from './droits';
import { lireOrigineRepere, origineDejaFacturee } from './repere';
import { controleIdentiteClients, controleIdentiteFiscale } from './controlesIdentiteFiscale';
import { controlerEtFigerEcheance } from '../contratsRecurrents/facturation';
import { REFUS_PIECE_ABANDONNEE, STATUT_ABANDONNEE } from './abandon';
import { enregistrerRoutesMentionsLegales } from './routesMentionsLegales';
import { DatePrestationManquanteError, avecSignaux, datesPreremplies, exigerDatePrestation } from './enTete';
import { avecSignalFactureElectronique, controleFactureElectroniqueBrouillons } from './signalFactureElectronique';
import { ControleFactureElectroniqueRefuse, controlerPieceFigee } from './controleFactureElectronique';
import { copiesAvoir, copiesEmissionFacture } from './copiesEmission';
import { NumerotationRefusee, numeroterPiece } from './numerotation';
import { casDistincts, copierLignesALEmission, exigerCasChoisissables, exigerCasCoherents, lignesAvoirAvecCopies, lignesAvoirAvecUnite, uniteEtCasSaisis } from './lignesTva';

// Refus d'un avoir partiel, un par statut de la pièce visée (#588 ; choix par défaut, à confirmer).
const REFUS_AVOIR_PARTIEL = {
  NOT_FOUND: 'Facture introuvable.',
  AVOIR: 'Un avoir ne reçoit pas d’avoir partiel : l’avoir se fait sur la facture d’origine.',
  BROUILLON: 'Un brouillon n’est pas numéroté : il ne reçoit pas d’avoir.',
  ANNULEE: 'Cette facture est annulée par son avoir total : elle ne reçoit plus d’avoir partiel.',
  NOT_CREDITABLE: 'Seule une facture émise ou réglée peut recevoir un avoir partiel.',
} as const;


// Premier et dernier jours facturés des lignes d'une facture d'échéance (lot CR-S3, C3), dates seules au format AAAA-MM-JJ,
// sans montant ; null sans échéance facturée (autre origine, avoir).
async function joursFacturesDeLaFacture(factureId: string): Promise<{ debut: string; fin: string } | null> {
  const bornes = await prisma.echeanceFacturee.aggregate({ where: { factureId }, _min: { debut: true }, _max: { fin: true } });
  return bornes._min.debut && bornes._max.fin ? { debut: dateSeuleEnJourCivil(bornes._min.debut), fin: dateSeuleEnJourCivil(bornes._max.fin) } : null;
}
export function enregistrerRoutesFactures(app: Express): void {
  // Date de la dernière facture numérotée, que l'écran compare aux brouillons : ouverte à l'assistante technique
  // (AT-3), qui l'apprendrait du refus d'émission (choix par défaut, à confirmer).
  app.get('/api/factures/chronologie', requireAuth, requireGestionFactures, async (_req, res) => {
    try {
      const derniere = await derniereDateFactureNumerotee(prisma);
      res.json({ derniereDateEmission: derniere?.dateEmission ?? null });
    } catch { res.status(500).json({ error: 'Lecture de la chronologie impossible.' }); }
  });

  // Échéance de paiement d'une nouvelle facture (lot « paramètres de facturation » ; RC-17 et QN-4) : délai de paiement par
  // défaut, qui préremplit l'échéance à l'écran, et seuil d'avertissement (null : aucun avertissement). Ouverte aux comptes
  // qui créent une facture, assistante technique comprise, qui ne lit pas GET /api/parametres ; ces deux valeurs seules
  // (choix par défaut, à confirmer).
  app.get('/api/factures/reglages-paiement', requireAuth, requireGestionFactures, async (_req, res) => {
    try {
      const p = await getParametres();
      res.json({ delaiPaiementJours: p.delaiPaiementJours, seuilEcheancePaiementJours: p.seuilEcheancePaiementJours });
    } catch { res.status(500).json({ error: 'Lecture des réglages de l’échéance de paiement impossible.' }); }
  });

  // Repère « déjà facturée » (AT-4, ./repere.ts) : une facture vivante porte-t-elle déjà cette origine, de qui
  // qu'elle soit ? Le formulaire de création l'affiche comme un avertissement, sans rien bloquer. Ni montant, ni
  // numéro, ni nombre : l'assistante technique ne voit pas les pièces de l'administration.
  app.get('/api/factures/deja-facturee', requireAuth, requireGestionFactures, async (req, res) => {
    try {
      const demande = lireOrigineRepere(req.query.origine, req.query.id);
      if (!demande) return res.status(400).json({ error: 'Origine invalide.' });
      const dejaFacturee = await origineDejaFacturee(prisma, demande.origine, demande.id);
      if (dejaFacturee === null) return res.status(404).json({ error: 'Origine introuvable.' });
      return res.json({ dejaFacturee });
    } catch { return res.status(500).json({ error: 'Lecture du repère impossible.' }); }
  });

  // Factures qui attendent un règlement : émises, non soldées, de tous les clients. Le formulaire
  // de règlement y choisit le client puis les factures à régler ; la liste n'est pas tronquée.
  app.get('/api/factures/a-regler', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const factures = await transactionVerifiee(async tx => avecSoldes(tx, await tx.facture.findMany({
        where: { type: 'FACTURE', statut: 'EMISE' },
        select: { id: true, numero: true, type: true, statut: true, dateEmission: true, dateEcheance: true, totalTtc: true, client: { select: { id: true, raisonSociale: true, actif: true } } },
        orderBy: [{ dateEcheance: 'asc' }, { dateEmission: 'asc' }, { numero: 'asc' }],
      })), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 30_000 });
      res.json(decimalToNumber({ factures: factures.filter(facture => (facture.resteDu ?? 0) > 0) }));
    } catch { res.status(500).json({ error: 'Lecture des factures à régler impossible.' }); }
  });

  // Liste : toutes les pièces pour l'administration, celles de son poste pour l'assistante technique (AT-3,
  // factures/droits.ts) ; le total paginé compte les mêmes. Chaque pièce porte `signalLieuTravaux` (FE-2d-1) et `signalTypePays` (FE-2d-2), ./enTete.ts,
  // et `signalFactureElectronique` (FE-2d-3a), ./signalFactureElectronique.ts.
  app.get('/api/factures', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    const pageQuery = req.query.page, tailleQuery = req.query.pageSize;
    const entierStrict = (valeur: unknown): number | null => {
      if (typeof valeur !== 'string' || !/^[1-9]\d*$/.test(valeur)) return null;
      const nombre = Number(valeur);
      return Number.isSafeInteger(nombre) ? nombre : null;
    };
    const pagine = pageQuery !== undefined || tailleQuery !== undefined;
    const page = entierStrict(pageQuery), pageSize = entierStrict(tailleQuery);
    if (pagine && (page === null || pageSize === null || pageSize > 100)) return res.status(400).json({ error: 'page et pageSize doivent être des entiers positifs (pageSize ≤ 100).' });
    try {
      const orderBy = [{ dateEmission: 'desc' as const }, { createdAt: 'desc' as const }, { id: 'desc' as const }];
      const where = facturesVisibles(req.user?.role);
      if (!pagine) {
        // Liste complète : délai explicite, une base réelle dépasse vite les 5 s par défaut de Prisma.
        const factures = await transactionVerifiee(async tx => avecSignalFactureElectronique(tx, await avecSignaux(tx, await avecSoldes(tx, await tx.facture.findMany({ where, include: factureInclude, orderBy })))), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 30_000 });
        return res.json(decimalToNumber(factures));
      }
      const skip = (page! - 1) * pageSize!;
      // Une seule photo de la base : le total, la page et les soldes de ses factures.
      const { total, items } = await transactionVerifiee(async tx => {
        const total = await tx.facture.count({ where });
        const items = skip >= total ? [] : await avecSignalFactureElectronique(tx, await avecSignaux(tx, await avecSoldes(tx, await tx.facture.findMany({ where, include: factureInclude, orderBy, skip, take: pageSize! }))));
        return { total, items };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json({ items: decimalToNumber(items), page, pageSize, total });
    } catch (error) { return res.status(500).json({ error: 'Lecture des factures impossible.' }); }
  });

  // PDF d'une facture ou d'un avoir émis, lu puis rendu par factures/productionPdf.ts (lot 6b-1a).
  // Une pièce hors du périmètre du lecteur (AT-3, factures/droits.ts) répond 404, avant tout refus du document.
  app.get('/api/factures/:id/document.pdf', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      // REPEATABLE READ, comme les quatre autres PDF : la pièce et ses relations, que Prisma lit en plusieurs requêtes, dans un même instantané.
      return repondrePdf(res, await produirePdf((tx) => lireFacturePdf(tx, String(req.params.id), facturesVisibles(req.user?.role)), rendreFichierFacturePdf, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
    } catch { return res.status(500).json({ error: 'Lecture du document de facture impossible.' }); }
  });

  // Envoi d'une facture ou d'un avoir émis par la messagerie de l'utilisateur, et journal des envois
  // (lot 6a-3) : en session, comme le PDF des factures, pour l'administration et, sur les pièces de son
  // poste, l'assistante technique (AT-3 ; avoirs compris depuis AT-4, factures/droits.ts),
  // et refusés comme le PDF pour une pièce sans document. Lecture : destinataire, objet et texte proposés,
  // et envois déjà préparés, du plus récent au plus ancien, dans une même photo de la base ; microsoft365 :
  // l'envoi par Microsoft 365 est proposé (lot 6b-1b).
  app.get('/api/factures/:id/envois', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), select: FACTURE_A_ENVOYER });
        if (!facture) return { refus: { statut: 404, error: 'Facture introuvable.' } };
        const refus = refusDocumentFacture(facture);
        if (refus) return { refus: { statut: 409, error: refus } };
        const { objet, corps } = await texteEnvoiFacture(tx, facture);
        return { lecture: { proposition: { destinataire: await propositionDestinataire(tx, facture.clientId), objet, corps, microsoft365: await propositionMicrosoft365(tx) }, envois: await lireEnvois(tx, { factureId: facture.id }) } };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      if (lu.refus) return res.status(lu.refus.statut).json({ error: lu.refus.error });
      return res.json(lu.lecture);
    } catch (error) {
      if (error instanceof IdentiteEmetteurIncompleteError) return res.status(409).json({ error: error.message });
      return res.status(500).json({ error: 'Lecture des envois de la facture impossible.' });
    }
  });

  // Enregistrement de l'envoi, sous un verrou partagé de la pièce (./envois.ts) : une annulation ou un
  // avoir en cours est attendu, et l'envoi lit la pièce validée. Préparé par la messagerie (l'écran
  // télécharge le PDF avant cet appel), ou fait par Microsoft 365 avec le PDF figé (lot 6b-1b).
  app.post('/api/factures/:id/envois', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      return repondreEnvoi(res, await envoyerDocument(req, lireDemandeEnvoi(req.body), envoiFacture(paramId(req), req.user?.role)));
    } catch (error) {
      if (error instanceof SaisieEnvoiInvalideError) return res.status(400).json({ error: error.message });
      if (error instanceof IdentiteEmetteurIncompleteError) return res.status(409).json({ error: error.message });
      return res.status(500).json({ error: 'Enregistrement de l’envoi de la facture impossible.' });
    }
  });

  app.get('/api/factures/:id/journal', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const factureId = String(req.params.id);
      const facture = await prisma.facture.findFirst({ where: pieceVisible(factureId, req.user?.role), select: { id: true } });
      if (!facture) return res.status(404).json({ error: 'Facture introuvable.' });
      res.json(journalPourLeLecteur(req.user?.role, await prisma.journalFacture.findMany({ where: { factureId }, orderBy: { createdAt: 'asc' } })));
    } catch { res.status(500).json({ error: 'Lecture du journal de facture impossible.' }); }
  });

  // Règlements et avoirs d'une facture, en lecture (AT-3 ; point 33, « ainsi que les reglements », et réponse 1
  // du 09-11-2026 ; lot « Détail des avoirs comme règlements », réponse de Nelson du 10-11-2026 au point 4) :
  // { parts, avoirs, solde }. La part de chaque règlement affectée à cette facture, sans les autres factures du
  // règlement ni son montant total ; ses avoirs partiels émis ; son solde (null sans solde : brouillon, annulée,
  // avoir), lus dans le même instantané (reglements/lectureFacture.ts). La saisie et la contre-passation restent
  // à l'administration (/api/reglements).
  app.get('/api/factures/:id/reglements', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), select: { id: true, type: true, statut: true, totalTtc: true } });
        return facture ? lireReglementsEtAvoirsDeLaFacture(tx, facture) : null;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      if (!lu) return res.status(404).json({ error: 'Facture introuvable.' });
      return res.json(decimalToNumber(lu));
    } catch { return res.status(500).json({ error: 'Lecture des règlements de la facture impossible.' }); }
  });

  app.get('/api/factures/:id/tracabilite', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      // Contrat récurrent (identifiant, libellé) et période de l'échéancier de la première échéance facturée (dates seules,
      // sans montant ; une ligne d'échéance par ligne de facture, toutes de la même période) : au seul compte qui gère
      // aussi les contrats récurrents (K-1b-3, choix par défaut C12, le plus restrictif, à confirmer ; N5 du contrôle de
      // cohérence). Absents pour un autre compte ; null et [] pour une autre origine ; [] pour un avoir. Depuis le lot CR-S3
      // (C3, B3 du contrôle du cadrage), `joursFactures` : premier et dernier jours facturés des lignes (dates seules, sans
      // montant), mêmes comptes, null sans échéance.
      const registre = gereLesContratsRecurrents(req.user?.role) ? {
        contratRecurrent: { select: { id: true, libelle: true } },
        echeancesFacturees: { select: { periodeDebut: true, periodeFin: true }, orderBy: { factureLigne: { ordre: 'asc' as const } }, take: 1 },
      } : {};
      const facture = await prisma.facture.findFirst({ where: pieceVisible(String(req.params.id), req.user?.role), include: {
        client: { select: { id: true, raisonSociale: true } },
        chantier: { select: { id: true, nom: true, numeroDevis: true, statut: true } },
        intervention: { select: { id: true, reference: true, titre: true, chantierId: true, contratMaintenanceId: true } },
        // Titre, site et date de début : la désignation d'un contrat, qui n'a pas de numéro (#452 ; choix de #450). Mêmes
        // comptes que GET /api/contrats-maintenance, qui les rend déjà.
        contratMaintenance: { select: { id: true, titre: true, siteId: true, dateDebut: true, site: { select: { nom: true } } } },
        ...registre,
      } });
      if (!facture) return res.status(404).json({ error: 'Facture introuvable.' });
      const chantierId = facture.origine === 'CHANTIER' ? facture.chantierId
        : facture.origine === 'INTERVENTION' ? facture.intervention?.chantierId : null;
      // La facture détermine l'affaire ; valider le client avant de suivre ses relations.
      const affaire = chantierId ? await prisma.chantier.findFirst({ where: { id: chantierId, clientId: facture.clientId }, select: { id: true, nom: true, numeroDevis: true, statut: true } }) : null;
      // Devis d'origine (#452 ; choix par défaut, à confirmer) : celui de l'affaire quand elle existe ; sinon celui dont
      // le contrat de maintenance ou l'intervention facturés sont issus (conversion CONTRAT ou INTERVENTION). Les visites
      // d'un contrat issu d'un devis et les suites d'une intervention issue d'un devis n'en héritent pas. Toujours un
      // devis du client de la facture.
      const cibleSansAffaire = affaire ? null
        : facture.origine === 'CONTRAT' && facture.contratMaintenanceId ? { cibleType: 'CONTRAT', cibleId: facture.contratMaintenanceId }
        : facture.origine === 'INTERVENTION' && facture.interventionId && !facture.intervention?.chantierId ? { cibleType: 'INTERVENTION', cibleId: facture.interventionId }
        : null;
      const cibleDevis = affaire ? { cibleType: 'CHANTIER', cibleId: affaire.id } : cibleSansAffaire;
      const [conversions, interventionsLiees] = await Promise.all([
        cibleDevis ? prisma.devisConversion.findMany({ where: { ...cibleDevis, devis: { clientId: facture.clientId } }, orderBy: { id: 'asc' }, take: 2, include: { devis: { select: { id: true, numero: true, objet: true } } } }) : [],
        affaire ? prisma.intervention.findMany({ where: { chantierId: affaire.id, clientId: facture.clientId }, select: { id: true, reference: true, titre: true, clientId: true, chantierId: true, statut: true }, orderBy: [{ reference: 'asc' }, { id: 'asc' }] }) : [],
      ]);
      const joursFactures = gereLesContratsRecurrents(req.user?.role) ? await joursFacturesDeLaFacture(facture.id) : undefined;
      res.json(decimalToNumber({ facture: { ...facture, chantier: affaire, ...(joursFactures === undefined ? {} : { joursFactures }) }, devis: conversions.length === 1 ? conversions[0].devis : null, devisAmbigu: conversions.length > 1, interventionsLiees }));
    } catch { res.status(500).json({ error: 'Lecture de la traçabilité impossible.' }); }
  });

  // Création d'un brouillon, de toute origine : par l'administration, ou par l'assistante technique (AT-3 ;
  // point 27 et réponse 2 du 09-11-2026). Le type du compte créateur est posé sur la pièce, puis figé
  // (creeParType) : il décide de qui la voit (factures/droits.ts).
  app.post('/api/factures', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const clientId = String(req.body?.clientId || '');
      const dateEmission = dateIsoStricte(req.body?.dateEmission);
      const dateEcheance = dateIsoStricte(req.body?.dateEcheance);
      if (!dateEmission || !dateEcheance) return res.status(400).json({ error: 'Les dates doivent être valides au format JJ-MM-AAAA.' });
      if (dateEcheance < dateEmission) return res.status(400).json({ error: 'L’échéance ne peut pas précéder la date d’émission.' });
      const societe = await getCompanySettings();
      const fuseauHoraire = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
      if (dateEmissionEstFuture(dateEmission, fuseauHoraire)) return res.status(400).json({ error: "La date d’émission ne peut pas être future." });
      const client = await prisma.client.findFirst({ where: { id: clientId, actif: true }, select: { id: true, raisonSociale: true } });
      if (!client) return res.status(404).json({ error: 'Client introuvable.' });
      const origine = String(req.body?.origine || '');
      const chantierId = req.body?.chantierId ? String(req.body.chantierId) : null;
      const interventionId = req.body?.interventionId ? String(req.body.interventionId) : null;
      const contratMaintenanceId = req.body?.contratMaintenanceId ? String(req.body.contratMaintenanceId) : null;
      const motifHorsAffaire = String(req.body?.motifHorsAffaire || '').trim() || null;
      const rattachements = [chantierId, interventionId, contratMaintenanceId].filter(Boolean);
      if (!['CHANTIER', 'INTERVENTION', 'CONTRAT', 'HORS_AFFAIRE'].includes(origine) || (origine === 'HORS_AFFAIRE' ? rattachements.length !== 0 || !motifHorsAffaire || motifHorsAffaire.length < 3 : rattachements.length !== 1)) return res.status(400).json({ error: 'L’origine de la facture doit être déclarée et cohérente.' });
      if ((origine === 'CHANTIER' && !chantierId) || (origine === 'INTERVENTION' && !interventionId) || (origine === 'CONTRAT' && !contratMaintenanceId)) return res.status(400).json({ error: 'Le rattachement ne correspond pas à l’origine déclarée.' });
      // Ne jamais déduire l'appartenance par un libellé : les trois origines portent un clientId explicite.
      // Une origine étrangère ou inexistante répond 404 afin de ne pas divulguer son existence.
      // L'affaire (origine CHANTIER) se contrôle dans la transaction de création, plus bas.
      if (origine === 'INTERVENTION' && !await prisma.intervention.findFirst({ where: { id: interventionId!, clientId }, select: { id: true } })) return res.status(404).json({ error: 'Intervention facturable introuvable.' });
      if (origine === 'CONTRAT' && !await prisma.contratMaintenance.findFirst({ where: { id: contratMaintenanceId!, clientId }, select: { id: true } })) return res.status(404).json({ error: 'Contrat facturable introuvable.' });
      const lignesBrutes = Array.isArray(req.body?.lignes) ? req.body.lignes : [];
      if (!lignesBrutes.length) return res.status(400).json({ error: 'Une facture doit contenir au moins une ligne.' });
      const lignes = lignesBrutes.map((ligne: any, ordre: number) => {
        const designation = String(ligne?.designation || '').trim();
        const quantite = nombreDecimalNonNegatif(ligne?.quantite, 9, false, 3);
        const prixUnitaireHt = nombreDecimalNonNegatif(ligne?.prixUnitaireHt, 10, true);
        const tauxTva = nombreDecimalNonNegatif(ligne?.tauxTva, 3, true);
        const nature = String(ligne?.nature || 'PRESTATION');
        if (!designation || designation.length > 500 || !['PRESTATION', 'ARTICLE'].includes(nature) || quantite === null || quantite <= 0 || prixUnitaireHt === null || tauxTva === null || tauxTva > 100) throw new FactureInvalideError('Ligne de facture invalide.');
        if (!estTauxTvaFrancais(tauxTva)) throw new FactureInvalideError(REFUS_TAUX_TVA);
        const totalHt = arrondiCommercialLigneHt(ligne?.quantite, ligne?.prixUnitaireHt);
        const totalTtc = centimesTtcLigne(totalHt, ligne?.tauxTva);
        if (totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de ligne hors des limites acceptées.');
        return { ordre, designation, nature, quantite, prixUnitaireHt, tauxTva, totalHt, totalTtc, ...uniteEtCasSaisis(ligne, tauxTva) };
      });
      exigerCasCoherents(lignes); // FE-2b-1 : au plus un cas de TVA à 0 % par facture ; FE-2b Q2 A : pas de mélange, à 0 %, avec et sans cas (./lignesTva.ts)
      // La TVA légale s'arrondit sur la base HT cumulée de chaque taux, jamais ligne par ligne ; les sommes sont exactes (#684).
      const ventilationTva = ventilationTvaDerivee(lignes);
      const { totalHt, totalTva, totalTtc } = totauxPiece(lignes);
      if (totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de facture hors des limites acceptées.');
      const facture = await transactionVerifiee(async (tx) => {
        // Sous verrou partagé : un changement de client de l'affaire en cours (cf. PATCH
        // /api/chantiers/:id) attend la fin de cette création et voit alors la facture, ou s'enregistre
        // d'abord, et l'affaire n'est plus celle de ce client. Une annulation en cours est attendue de
        // même, puis refusée ci-dessous ; pour une intervention ou un contrat, par refuserOrigineAnnulee.
        if (origine === 'CHANTIER') {
          const [chantier] = await tx.$queryRaw<Array<{ statut: string }>>(Prisma.sql`SELECT "statut" FROM "Chantier" WHERE "id" = ${chantierId} AND "clientId" = ${clientId} FOR SHARE`);
          if (!chantier) throw new FactureRattachementRefuse(404, 'Affaire facturable introuvable.');
          if (chantier.statut === 'ANNULE') throw new FactureRattachementRefuse(409, 'Une affaire annulée ne peut pas être facturée.');
        } else {
          await refuserOrigineAnnulee(tx, { origine, chantierId, interventionId, contratMaintenanceId });
          // Une intervention au temps passé, comme ses suites, se facture par sa facture au temps passé, qui
          // reprend les heures saisies (lot « facture au temps passé », domaines/factures/tempsPasse.ts), ou,
          // quand elle se facture avec le chantier de son affaire, par la facture de ce chantier. Ce refus suit
          // celui d'une origine annulée : une intervention annulée n'est pas renvoyée à une autre facture,
          // refusée à son tour (#352, audit n° 2 de #351, N2 ; audit n° 1 de #361, C1).
          const tempsPasse = origine === 'INTERVENTION' ? await tempsPasseDeLaChaine(tx, interventionId!) : null;
          if (tempsPasse) throw new FactureRattachementRefuse(409, tempsPasse.avecLeChantier
            ? `L’intervention ${tempsPasse.reference} est au temps passé et se facture avec le chantier de son affaire, comme ses suites : créez la facture du chantier.`
            : `L’intervention ${tempsPasse.reference} est au temps passé : sa facture, et celle de ses suites, reprend les heures saisies. Créez-la par « Facture au temps passé ».`);
        }
        await exigerCasChoisissables(tx, casDistincts(lignes)); // cas lus FOR SHARE, actifs, avant l'écriture du brouillon
        // FE-2c-1 : période et date de la prestation préremplies depuis l'intervention ou le chantier (./enTete.ts).
        const dates = await datesPreremplies(tx, { origine, interventionId, chantierId }, fuseauHoraire);
        const creee = await tx.facture.create({ data: { clientId, clientRaisonSociale: client.raisonSociale, origine, chantierId, interventionId, contratMaintenanceId, motifHorsAffaire, dateEmission, dateEcheance, ...dates, totalHt, totalTva, totalTtc, createdById: req.user!.id, creeParType: req.user!.role, lignes: { create: lignes }, ventilationTva: { create: ventilationTva } }, include: factureInclude });
        await tx.journalFacture.create({ data: { factureId: creee.id, acteurId: req.user!.id, action: 'CREATION_BROUILLON', detail: `Origine ${origine}` } });
        return creee;
      });
      res.status(201).json(decimalToNumber(facture));
    } catch (error) {
      if (error instanceof FactureInvalideError) return res.status(400).json({ error: error.message });
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      res.status(500).json({ error: 'Création de facture impossible.' });
    }
  });

  app.get('/api/facturation/prete-a-facturer', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const [settings, comptes, regles, reglesTva, tauxFactures, mentions, clientsSansSite] = await Promise.all([
        getCompanySettings(), prisma.compteComptable.count({ where: { actif: true } }),
        prisma.regleComptable.findMany({ where: { cle: { in: CLES_COMPTABLES } }, include: { compte: true } }),
        prisma.regleTvaComptable.findMany({ where: { compte: { actif: true } }, select: { taux: true } }),
        prisma.factureLigne.findMany({ where: { facture: { statut: { in: ['EMISE', 'REGLEE', 'ANNULEE'] } } }, distinct: ['tauxTva'], select: { tauxTva: true } }),
        prisma.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { id: true } }),
        prisma.client.count({ where: { actif: true, sites: { none: {} } } }),
      ]);
      const parCle = new Map(regles.map(regle => [regle.cle, regle]));
      const reglesOk = CLES_COMPTABLES.every(cle => cle === 'JOURNAL_VENTES' ? Boolean(parCle.get(cle)?.journal) : Boolean(parCle.get(cle)?.compte?.actif));
      const tauxCouverts = new Set(reglesTva.map(regle => Number(regle.taux)));
      const tauxManquants = [...new Set(tauxFactures.map(ligne => Number(ligne.tauxTva)))].filter(taux => taux !== 0 && !tauxCouverts.has(taux)).sort((a, b) => a - b);
      // Les taux historiques servent de signal pour de futures émissions ; l'export des
      // pièces déjà émises relit leurs écritures figées. Le 0 % n'exige aucun compte TVA.
      const tvaOk = tauxCouverts.size > 0 && tauxManquants.length === 0;
      const prefixe = (settings.prefixeFacture || '').trim();
      const identiteManquante = champsIdentiteManquants(settings);
      const controles = [
        { cle: 'PLAN_COMPTABLE', bloquant: true, pret: comptes > 0, libelle: 'Plan comptable', detail: comptes > 0 ? `${comptes} compte(s) actif(s).` : 'Importez ou créez au moins un compte.', route: '/comptabilite' },
        { cle: 'REGLES_COMPTABLES', bloquant: true, pret: reglesOk, libelle: 'Règles comptables', detail: reglesOk ? 'Les règles client, ventes et journal sont renseignées.' : 'Renseignez les comptes client, ventes et le journal.', route: '/comptabilite' },
        { cle: 'TVA', bloquant: tauxManquants.length > 0, pret: tvaOk, libelle: 'Règles TVA', detail: tauxManquants.length ? `Aucun compte TVA pour ${tauxManquants.map(taux => `${tauxFr(taux)} %`).join(', ')} — ce taux a déjà été facturé ; l’émission d’une nouvelle facture à ce taux sera refusée (l’export historique reste disponible).` : !tauxCouverts.size ? 'Aucun compte TVA associé. Une entreprise qui ne facture qu’à 0 % (autoliquidation BTP) n’en a pas besoin ; sinon, associez un compte avant la première facture à un taux non nul.' : `${tauxCouverts.size} taux configuré(s) ; tous les taux déjà facturés sont couverts.`, route: '/comptabilite' },
        { cle: 'IDENTITE_EMETTEUR', bloquant: true, pret: identiteManquante.length === 0, libelle: 'Identité de la société', detail: identiteManquante.length ? `À renseigner avant d’émettre : ${identiteManquante.join(', ')}. Elle est copiée sur chaque pièce à son émission.` : 'Raison sociale, SIRET, adresse, code postal et ville sont renseignés ; ils sont copiés sur chaque pièce à son émission.', route: '/societe' },
        { cle: 'MENTIONS_LEGALES', bloquant: true, pret: Boolean(mentions), libelle: 'Mentions légales et CGV', detail: mentions ? 'Une version publiée est active.' : 'Publiez une version légale validée.', route: '/mentions-legales' },
        { cle: 'PREFIXE_FACTURE', bloquant: false, pret: Boolean(prefixe), libelle: 'Préfixe de facture', detail: prefixe ? `Préfixe actuel : ${prefixe}.` : 'Aucun préfixe défini : les numéros utiliseront « F » par défaut.', route: null },
        { cle: 'ADRESSES_CLIENTS', bloquant: false, pret: clientsSansSite === 0, libelle: 'Adresses de facturation', detail: clientsSansSite === 0 ? 'Tous les clients actifs portent au moins un site.' : `${clientsSansSite} client(s) actif(s) sans aucun site : l’émission de leurs factures sera refusée.`, route: '/clients' },
        // Identité fiscale de la société (lot FE-1a) : non bloquante, elle ne change pas `pret`.
        controleIdentiteFiscale(settings),
        await controleIdentiteClients(prisma),
        // Données de la facture électronique des brouillons (lot FE-2d-3c) : non bloquant, il ne change pas `pret`.
        await controleFactureElectroniqueBrouillons(prisma),
      ];
      res.json({ pret: controles.every(controle => !controle.bloquant || controle.pret), controles });
    } catch { res.status(500).json({ error: 'Lecture des prérequis de facturation impossible.' }); }
  });
}

export function enregistrerRoutesEmissionFactures(app: Express): void {
  app.get('/api/factures/export-comptable.csv', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const societe = await getCompanySettings();
      // Une facture numérotée ne quitte jamais le journal des ventes : l'avoir la neutralise
      // par une pièce distincte, sans effacer ses écritures ni son numéro légal déjà exporté.
      // Les annulations historiques sans avoir gardent leur contre-passation legacy ci-dessous.
      const factures = await prisma.facture.findMany({ where: { statut: { in: ['EMISE', 'REGLEE', 'ANNULEE'] } }, include: { ecrituresComptables: { orderBy: { ordre: 'asc' } }, avoirs: { select: { id: true } }, journal: { where: { action: 'ANNULATION' }, orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: [{ dateEmission: 'asc' }, { numero: 'asc' }] });
      if (factures.some(f => !f.ecrituresComptables.length)) return res.status(409).json({ error: 'Export bloqué : pièce historique sans imputation comptable validée.' });
      // Deux classes de dates, deux lectures — les confondre décale l'écriture d'un jour, et
      // d'une année au 1er janvier. La date d'émission est une DATE-SEULE déjà stockée à minuit
      // UTC : elle se lit telle quelle. La date d'annulation vient d'un INSTANT : elle se lit
      // dans le fuseau de l'entreprise, sinon une décision prise vers minuit change de jour, voire d'année.
      const fuseauHoraire = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
      const jourDeDateSeule = (date: Date | string) => dateSeuleEnJourCivil(date).replace(/-/g, '');
      const jourDInstant = (instant: Date) => jourCivilEntreprise(instant, fuseauHoraire).replace(/-/g, '');
      const lignes = ['JournalCode;EcritureDate;PieceRef;CompteNum;CompteLib;Libelle;Debit;Credit'];
      for (const f of factures) {
        const date = jourDeDateSeule(f.dateEmission);
        const libelle = `${f.type === 'AVOIR' ? 'Avoir' : 'Facture'} ${f.numero} — ${f.clientRaisonSociale}`;
        const ecrire = (dateEcriture: string, texte: string, contrepasse: boolean) => {
          for (const e of f.ecrituresComptables) lignes.push([e.journalCode, dateEcriture, f.numero, e.compteNum, e.compteLib, texte,
            Number(contrepasse ? e.credit : e.debit).toFixed(2), Number(contrepasse ? e.debit : e.credit).toFixed(2)].map(csvComptable).join(';'));
        };
        ecrire(date, libelle, false);
        if (f.statut === 'ANNULEE' && !f.avoirs.length) ecrire(f.journal[0] ? jourDInstant(f.journal[0].createdAt) : date, `Annulation facture ${f.numero} — ${f.clientRaisonSociale}`, true);
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="export-ventes.csv"'); res.send(`\uFEFF${lignes.join('\n')}\n`);
    } catch { res.status(500).json({ error: 'Export comptable impossible.' }); }
  });

  // Mentions légales et CGV (lot FE-2c-1 : indemnité forfaitaire, journal ; ./routesMentionsLegales.ts).
  enregistrerRoutesMentionsLegales(app);

  // Émission : par l'administration, ou par l'assistante technique pour les brouillons créés par une
  // assistante technique (réponse 6 du 06-11-2026) ; un brouillon de l'administration lui répond 404. Le brouillon est
  // relu sous son verrou, que sa modification (PATCH /api/factures/:id/brouillon) prend aussi (K-1b-1). Une facture
  // d'échéance d'un contrat récurrent passe en plus les contrôles et copies de `controlerEtFigerEcheance`
  // (contratsRecurrents/facturation.ts), sur la version des mentions légales que l'émission attache (N6). Toute facture
  // porte les copies du client, l'option pour les débits et le bloc paiement (FE-2a-2, ./copiesEmission.ts).
  app.post('/api/factures/:id/emettre', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        // FE-2a-2 : la société est lue sous ce verrou partagé, pris une fois, jusqu'aux copies (option, identité, paiement).
        await verrouillerSocietePartage(tx);
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), include: { lignes: true, ventilationTva: true } });
        if (!facture) return { erreur: 'NOT_FOUND' as const };
        if (facture.statut === STATUT_ABANDONNEE) return { erreur: 'ABANDONNEE' as const };
        if (facture.statut !== 'BROUILLON') return { erreur: 'NOT_DRAFT' as const };
        // Un brouillon dont l'origine a été annulée depuis sa création ne s'émet pas (choix par défaut validé
        // par Nelson le 29-10-2026) ; faute de route qui l'abandonne, il reste brouillon.
        await refuserOrigineAnnulee(tx, facture);
        const annee = facture.dateEmission.getUTCFullYear();
        const derniereEmise = await derniereDateFactureNumerotee(tx);
        if (derniereEmise && facture.dateEmission < derniereEmise.dateEmission) return { erreur: 'CHRONOLOGY' as const, limite: derniereEmise.dateEmission };
        const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { id: true, escompte: true } });
        if (!mentions) return { erreur: 'LEGAL_MENTIONS_MISSING' as const };
        // Facture d'échéance (K-1b-1) : concordance, escompte, option pour les débits, puis copies figées. Un refus
        // laisse le brouillon en brouillon et ne consomme aucun numéro.
        const copiesEcheance = await controlerEtFigerEcheance(tx, facture, mentions);
        // FE-2b-1 : un cas de TVA à 0 % au plus (409), pas de mélange à 0 % avec et sans cas (409, FE-2b Q2 A), aucune ligne
        // à 0 % sans cas (409, FE-2d-1), puis code d'unité et copies du cas sur les lignes, avant EMISE.
        await copierLignesALEmission(tx, facture);
        // Avant le numéro : un refus ne consomme aucun numéro de la séquence, et annule la copie de
        // l'identité de la société. La société passe avant le client, comme à la signature d'un devis.
        const identiteEmetteurId = await figerIdentiteEmetteur(tx);
        // Lot 6a-2 bis : identité minimale du client (nom et adresse de facturation, plus le SIREN d'un client « B2B France »
        // ou « Entité publique » depuis FE-2d-2, réponse Q1 A), relue dans la transaction.
        // Le site retenu est celui dont l'adresse est copiée sur la facture.
        const identiteClient = await exigerIdentiteClient(tx, facture.clientId, 'd’émettre une facture');
        // FE-2c-1b (« Qf-4: A », « QF-4: ok », « QB-1: B ») : la facture d'un particulier porte la date de la prestation
        // (./enTete.ts) ; l'erreur annule la transaction avant le numéro.
        exigerDatePrestation(facture, identiteClient.identiteFiscale.typeClient);
        const ecritures = await ecrituresPourPiece(tx, facture);
        // FE-2d-2 (Q3 A) : un seul préfixe par année, refus avant le rang (./numerotation.ts).
        const numero = await numeroterPiece(tx, 'FACTURE', annee);
        const maj = await tx.facture.update({ where: { id: facture.id }, data: { statut: 'EMISE', annee, numero, emisLe: new Date(), mentionsLegalesVersionId: mentions.id, identiteEmetteurId, clientAdresse: formaterAdresseFacturation(identiteClient.siteFacturation), ...await copiesEmissionFacture(tx, facture, identiteClient), ...copiesEcheance }, include: factureInclude });
        // FE-2d-3b : contrôle de la facture électronique (réglage) et RI-1 (toujours), sur la pièce telle qu'elle serait figée ;
        // un refus annule toute la transaction, numéro compris (./controleFactureElectronique.ts).
        await controlerPieceFigee(tx, facture.id, null);
        await tx.ecritureFacture.createMany({ data: ecritures.map(e => ({ ...e, factureId: facture.id })) });
        await tx.facture.update({ where: { id: facture.id }, data: { ecrituresScellees: true } });
        await tx.journalFacture.create({ data: { factureId: facture.id, acteurId: req.user!.id, action: 'EMISSION', detail: `Numéro ${numero}, version légale ${mentions.id}, identité de l’émetteur ${identiteEmetteurId}` } });
        return { facture: { ...maj, ecrituresScellees: true } };
      });
      if ('erreur' in resultat) {
        if (resultat.erreur === 'NOT_FOUND') return res.status(404).json({ error: 'Facture introuvable.' });
        if (resultat.erreur === 'ABANDONNEE') return res.status(409).json({ error: REFUS_PIECE_ABANDONNEE });
        if (resultat.erreur === 'CHRONOLOGY') return res.status(409).json({ error: `La numérotation est chronologique : la dernière facture émise porte la date du ${dateFrancaise(resultat.limite)}. Ce brouillon ne peut plus être numéroté.` });
        if (resultat.erreur === 'LEGAL_MENTIONS_MISSING') return res.status(409).json({ error: 'Aucune version publiée des mentions légales et CGV n’est active : l’administration doit en publier une (écran Mentions & CGV) avant d’émettre une facture.' });
        return res.status(409).json({ error: 'Seul un brouillon peut être émis.' });
      }
      res.json(decimalToNumber(resultat.facture));
    } catch (error) {
      if (error instanceof ImputationIncompletError || error instanceof IdentiteEmetteurIncompleteError || error instanceof IdentiteClientIncompleteError || error instanceof DatePrestationManquanteError || error instanceof NumerotationRefusee || error instanceof ControleFactureElectroniqueRefuse) return res.status(409).json({ error: error.message });
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: 'Numérotation de facture déjà attribuée, veuillez réessayer.' });
      res.status(500).json({ error: 'Émission de facture impossible.' });
    }
  });

  // « Réglée » ne se coche plus à la main : une facture le devient quand ses règlements la
  // soldent (POST /api/reglements). L'ancienne route répond explicitement plutôt qu'un 404 muet.
  app.post('/api/factures/:id/regler', requireAuth, requireAdmin, (_req, res) => {
    res.status(410).json({ error: 'Une facture n’est plus marquée réglée à la main : enregistrez le règlement reçu (montant, date, moyen), elle passe à « réglée » quand elle est soldée.' });
  });

  // L’annulation d’une facture émise est une transition métier atomique : elle conserve la
  // facture historique, crée son unique avoir total et lie les deux documents dans la même TX.
  // Une facture à 0,00 € ne s’annule pas : Iris n’émet pas d’avoir à 0,00 € (réponse de Nelson du 10-11-2026).
  // Administration, et assistante technique sur les factures de son poste (AT-4 ; décisions du 09-11-2026) :
  // une facture hors de son périmètre lui répond 404, relue sous le verrou, avant tout autre refus.
  app.post('/api/factures/:id/annuler', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        // Toute décision qui crée un avoir ou annule la facture source acquiert ce verrou
        // d'abord. Même ordre que POST /avoirs : facture puis séquence, afin d'éviter à la
        // fois un reliquat lu périmé et les interblocages entre annulation et avoir partiel.
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), include: { lignes: { orderBy: { ordre: 'asc' } }, ventilationTva: true, avoirs: { select: { id: true } } } });
        if (!facture) return { erreur: 'NOT_FOUND' as const };
        // Un refus propre à chaque statut (#588, #352 N3 ; choix par défaut, à confirmer). Une facture « réglée » l'est
        // par ses avoirs partiels ou par ses règlements : elle reçoit le refus de sa cause réelle, ci-dessous, dans
        // l'ordre de #530 (statut, avoirs partiels, règlement reçu).
        if (facture.type !== 'FACTURE') return { erreur: 'AVOIR' as const };
        if (facture.statut === 'BROUILLON') return { erreur: 'BROUILLON' as const };
        if (facture.statut === 'ANNULEE') return { erreur: 'DEJA_ANNULEE' as const };
        if (!['EMISE', 'REGLEE'].includes(facture.statut)) return { erreur: 'NOT_EMITTED' as const };
        if (facture.avoirs.length) return { erreur: 'PARTIAL_CREDITS_EXIST' as const };
        // Un règlement affecté est un encaissement réel : l'annulation totale le laisserait sans
        // facture. Le garde SQL `facture_statut_reglements` porte la même règle.
        const reglee = await tx.affectationReglement.count({ where: { factureId: facture.id, reglement: { statut: 'ENREGISTRE' } } });
        if (reglee) return { erreur: 'PAYMENTS_EXIST' as const };
        // Réglée sans avoir partiel ni règlement : inatteignable (la règle de « réglée » exige l'un ou l'autre).
        if (facture.statut !== 'EMISE') return { erreur: 'NOT_EMITTED' as const };
        // Pas d'avoir à 0,00 € (réponse de Nelson du 10-11-2026, « Refuser l'annulation (Recommandé) ») : une facture à
        // 0,00 € reste émise, sans rien à payer. Égalité exacte en décimal sur le TTC (une facture émise n'a jamais de TTC
        // négatif : l'équilibre de ses écritures le refuse).
        if (facture.totalTtc.isZero()) return { erreur: 'ZERO_TOTAL' as const };
        // L'avoir naît émis : il copie l'identité de l'émetteur du jour, avant toute écriture.
        const identiteEmetteurId = await figerIdentiteEmetteur(tx);
        const ecritures = await ecrituresPourPiece(tx, facture, facture.id);
        const now = new Date();
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
        const jour = jourCivilEntreprise(now, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
        const dateAvoir = new Date(`${jour}T00:00:00.000Z`);
        const annee = dateAvoir.getUTCFullYear();
        const numero = await numeroterPiece(tx, 'AVOIR', annee);
        const maj = await tx.facture.updateMany({ where: { id: facture.id, statut: 'EMISE', type: 'FACTURE' }, data: { statut: 'ANNULEE' } });
        if (!maj.count) return { erreur: 'NOT_EMITTED' as const };
        const avoir = await tx.facture.create({ data: {
          type: 'AVOIR', estAvoirAnnulation: true, factureOrigineId: facture.id, numero, annee, statut: 'EMISE', dateEmission: dateAvoir, dateEcheance: dateAvoir,
          clientId: facture.clientId, clientRaisonSociale: facture.clientRaisonSociale, clientAdresse: facture.clientAdresse, ...copiesAvoir(facture),
          origine: facture.origine, chantierId: facture.chantierId, interventionId: facture.interventionId, contratMaintenanceId: facture.contratMaintenanceId, contratRecurrentId: facture.contratRecurrentId,
          motifHorsAffaire: facture.motifHorsAffaire, mentionsLegalesVersionId: facture.mentionsLegalesVersionId, identiteEmetteurId,
          totalHt: facture.totalHt, totalTva: facture.totalTva, totalTtc: facture.totalTtc, createdById: req.user!.id, creeParType: req.user!.role, emisLe: now,
          lignes: { create: facture.lignes.map(({ id: _id, factureId: _factureId, ...ligne }) => ligne) },
          ventilationTva: { create: facture.ventilationTva.length ? facture.ventilationTva.map(({ id: _id, factureId: _factureId, ...v }) => v) : ventilationTvaDerivee(facture.lignes) },
          ecrituresComptables: { create: ecritures },
        }, include: factureInclude });
        // FE-2d-3b : contrôle de l'avoir figé ; refusé seulement pour un manque propre, absent de sa facture d'origine.
        await controlerPieceFigee(tx, avoir.id, facture.id);
        await tx.facture.update({ where: { id: avoir.id }, data: { ecrituresScellees: true } });
        await tx.journalFacture.create({ data: { factureId: facture.id, acteurId: req.user!.id, action: 'ANNULATION', detail: `Transition EMISE → ANNULEE ; avoir total ${numero}` } });
        await tx.journalFacture.create({ data: { factureId: avoir.id, acteurId: req.user!.id, action: 'CREATION_AVOIR', detail: `Avoir total de la facture ${facture.numero}` } });
        return { facture: await tx.facture.findUniqueOrThrow({ where: { id: facture.id }, include: factureInclude }), avoir: { ...avoir, ecrituresScellees: true } };
      });
      if ('erreur' in resultat) {
        if (resultat.erreur === 'NOT_FOUND') return res.status(404).json({ error: 'Facture introuvable.' });
        if (resultat.erreur === 'PARTIAL_CREDITS_EXIST') return res.status(409).json({ error: 'Cette facture porte déjà un ou plusieurs avoirs partiels : elle ne peut plus être annulée en totalité.' });
        // La contre-passation d'un règlement relève de l'administration (/api/reglements) : le refus le dit, pour
        // l'assistante technique qui annule aussi les factures de son poste (#518 N1).
        if (resultat.erreur === 'PAYMENTS_EXIST') return res.status(409).json({ error: 'Cette facture a reçu un règlement : elle ne peut plus être annulée en totalité. Émettez un avoir partiel ou, si le règlement a été saisi par erreur, l’administration doit d’abord le contre-passer.' });
        if (resultat.erreur === 'AVOIR') return res.status(409).json({ error: 'Un avoir ne s’annule pas.' });
        if (resultat.erreur === 'BROUILLON') return res.status(409).json({ error: 'Un brouillon n’est pas numéroté : il ne s’annule pas.' });
        if (resultat.erreur === 'DEJA_ANNULEE') return res.status(409).json({ error: 'Cette facture est déjà annulée.' });
        if (resultat.erreur === 'ZERO_TOTAL') return res.status(409).json({ error: 'Une facture à 0,00 € ne s’annule pas : Iris n’émet pas d’avoir à 0,00 €. Elle reste émise, sans rien à payer.' });
        return res.status(409).json({ error: 'Seule une facture émise peut être annulée.' });
      }
      return res.json(decimalToNumber({ ...resultat.facture, avoir: resultat.avoir }));
    } catch (error) {
      if (error instanceof ImputationIncompletError || error instanceof IdentiteEmetteurIncompleteError || error instanceof NumerotationRefusee || error instanceof ControleFactureElectroniqueRefuse) return res.status(409).json({ error: error.message });
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: 'Avoir déjà créé ou numéro déjà attribué, veuillez relire la facture.' });
      return res.status(500).json({ error: 'Annulation de facture impossible.' });
    }
  });

  // Un avoir partiel est un document émis immédiatement : il n’annule jamais la facture
  // source et reprend tous ses snapshots. Le verrou SQL de la source sérialise les créations
  // concurrentes avant le contrôle cumulatif des plafonds HT, TVA et TTC, quel que soit l'auteur des avoirs.
  // Administration, et assistante technique sur les factures de son poste (AT-4 ; décisions du 09-11-2026) :
  // une facture hors de son périmètre lui répond 404, relue sous le verrou, avant tout refus propre à la pièce ;
  // seuls les 400 de lignes mal formées ou à 0,00 € et d'une clé d'envoi mal formée, lus avant la transaction et
  // indépendants de la pièce, le précèdent.
  // Clé d'envoi (lot X, #247 ; décision déléguée par Nelson le 22-11-2026, choix par défaut, à confirmer) : le
  // formulaire tire un UUID à son ouverture, comme celui du compte rendu (lot 3b-3). Un second envoi de la même demande
  // (réponse perdue, transaction validée qui répond en erreur) rend l'avoir déjà émis, en 200 avec `dejaEnregistre`,
  // sans rien écrire ; deux formulaires ouverts (deux onglets) tirent chacun leur clé et restent deux demandes. La clé
  // déjà servie pour une autre demande est refusée en 409, sans rien dire de ce qu'elle porte. Facultative : une
  // demande sans clé suit le comportement d'avant.
  app.post('/api/factures/:id/avoirs', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    let lignes: ReturnType<typeof lignesAvoirAvecUnite> = [];
    // Même demande : un avoir partiel de cette facture, créé par ce compte, aux mêmes lignes (ordre, désignation,
    // nature, quantité, prix unitaire HT, taux, comparés en décimal après la normalisation de lignesAvoirPartiel, et unité).
    // Sinon, rendre l'avoir annoncerait à l'écran une pièce qui ne correspond pas aux montants saisis.
    const repondreExistant = (existant: Prisma.FactureGetPayload<{ include: typeof factureInclude }>) => {
      const memesLignes = existant.lignes.length === lignes.length && lignes.every((ligne, index) => {
        const figee = existant.lignes[index];
        return figee.ordre === ligne.ordre && figee.designation === ligne.designation && figee.nature === ligne.nature
          && figee.quantite.equals(ligne.quantite) && figee.prixUnitaireHt.equals(ligne.prixUnitaireHt) && figee.tauxTva.equals(ligne.tauxTva) && figee.unite === ligne.unite;
      });
      if (existant.type !== 'AVOIR' || existant.estAvoirAnnulation || existant.factureOrigineId !== paramId(req) || existant.createdById !== req.user!.id || !memesLignes) {
        return res.status(409).json({ error: 'Cette clé d’envoi a déjà servi pour une autre demande d’avoir : rouvrez le formulaire.' });
      }
      return res.status(200).json(decimalToNumber({ ...existant, dejaEnregistre: true }));
    };
    const presente = req.body?.cleEnvoi !== undefined && req.body?.cleEnvoi !== null;
    const cleEnvoi = presente ? cleEnvoiValide(req.body.cleEnvoi) : null;
    try {
      lignes = lignesAvoirAvecUnite(req.body?.lignes);
      if (presente && !cleEnvoi) return res.status(400).json({ error: 'Clé d’envoi de l’avoir invalide : rouvrez le formulaire.' });
      const resultat = await transactionVerifiee(async (tx) => {
        // PostgreSQL verrouille la facture source jusqu’à la fin de la transaction ; sans ce
        // verrou, deux auteurs pourraient chacun lire le même reliquat puis le dépasser.
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), include: { lignes: true, ventilationTva: true, avoirs: { include: { lignes: true, ventilationTva: true } } } });
        if (!facture) return { erreur: 'NOT_FOUND' as const };
        // Rejeu, sous le verrou et dans le périmètre, avant tout autre contrôle et toute écriture (statut, taux,
        // plafonds, identité de l'émetteur, numéro) : une facture que l'avoir a soldée reste rejouable.
        if (cleEnvoi) {
          const existant = await tx.facture.findUnique({ where: { cleEnvoi }, include: factureInclude });
          if (existant) return { existant };
        }
        // Un refus propre à chaque statut (#588 ; choix par défaut, à confirmer).
        if (facture.type !== 'FACTURE') return { erreur: 'AVOIR' as const };
        if (facture.statut === 'BROUILLON') return { erreur: 'BROUILLON' as const };
        if (facture.statut === 'ANNULEE') return { erreur: 'ANNULEE' as const };
        if (!['EMISE', 'REGLEE'].includes(facture.statut)) return { erreur: 'NOT_CREDITABLE' as const };
        const tauxSource = new Set(tauxUtilises(facture.lignes));
        for (const taux of tauxUtilises(lignes)) if (!tauxSource.has(taux)) throw new FactureInvalideError('Le taux de TVA d’une ligne d’avoir doit être présent sur la facture d’origine.');
        const avoirsPrecedents = facture.avoirs;
        // Cumuls et plafonds en décimal exact (#522), comme le reste dû (soldesFactures) et la garde différée en base
        // (verifier_plafond_avoirs, en numeric) : les montants des avoirs précédents s'additionnent en Prisma.Decimal,
        // et non en nombres arrondis au centime à chaque étape. Le résultat ne change qu'au-delà de plusieurs milliers
        // d'avoirs sur une même facture : au moins 4 900 en théorie, aux quatre taux français et pour plus de 8,5 milliards
        // d'euros crédités, près de deux fois plus en deçà (le plafond TTC d'un taux ajoutait deux sommes en nombres ; cas
        // construit à 5 213 avoirs déjà émis). Le calcul en nombres pouvait alors s'écarter d'un centime de la garde en base
        // (avoir au plafond exact refusé à tort en 409, ou dépassement admis puis refusé par la base en 500 ; dernier test de
        // tests/avoir-partiel-decimal.test.mjs). Les cumuls par taux passent par ventilationFacture, qui garde le repli sur
        // les lignes d'un avoir sans ventilation enregistrée.
        const cumulPrecedent = (tauxTva: number, champ: 'totalHt' | 'totalTva') =>
          avoirsPrecedents.reduce((somme, avoir) => somme.plus(ventilationFacture(avoir).find(ventilation => ventilation.tauxTva === tauxTva)?.[champ] ?? 0), new Prisma.Decimal(0));
        // La TVA de l'avoir est la différence des arrondis des bases HT cumulées avant/après.
        const ventilationSource = new Map(ventilationFacture(facture).map(ventilation => [ventilation.tauxTva, ventilation]));
        const ventilationTva = tauxUtilises(lignes).sort((a, b) => a - b).map(tauxTva => {
          const totalHt = baseHtDuTaux(lignes, tauxTva);
          const totalHtPrecedent = cumulPrecedent(tauxTva, 'totalHt');
          const totalTvaPrecedent = tvaDuTaux([{ tauxTva, totalHt: totalHtPrecedent.toNumber() }], tauxTva);
          const totalTvaApres = tvaDuTaux([{ tauxTva, totalHt: totalHtPrecedent.plus(totalHt).toNumber() }], tauxTva);
          const totalTva = differenceExacte(totalTvaApres, totalTvaPrecedent);
          return { tauxTva, totalHt, totalTva, totalTtc: sommeExacte(totalHt, totalTva) };
        });
        const totalHt = sommeExacte(...ventilationTva.map(ventilation => ventilation.totalHt));
        const totalTva = sommeExacte(...ventilationTva.map(ventilation => ventilation.totalTva));
        const totalTtc = sommeExacte(totalHt, totalTva);
        if (totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant d’avoir hors des limites acceptées.');
        const sommePrecedente = (champ: 'totalHt' | 'totalTva' | 'totalTtc') => avoirsPrecedents.reduce((somme, avoir) => somme.plus(avoir[champ]), new Prisma.Decimal(0));
        if (sommePrecedente('totalHt').plus(totalHt).gt(facture.totalHt) || sommePrecedente('totalTva').plus(totalTva).gt(facture.totalTva) || sommePrecedente('totalTtc').plus(totalTtc).gt(facture.totalTtc)) throw new AvoirPlafondError('Cet avoir dépasse le montant total restant à créditer sur la facture d’origine.');
        for (const ventilation of ventilationTva) {
          const source = ventilationSource.get(ventilation.tauxTva)!;
          const htCumule = cumulPrecedent(ventilation.tauxTva, 'totalHt').plus(ventilation.totalHt);
          const tvaCumulee = cumulPrecedent(ventilation.tauxTva, 'totalTva').plus(ventilation.totalTva);
          if (htCumule.gt(source.totalHt) || tvaCumulee.gt(source.totalTva) || htCumule.plus(tvaCumulee).gt(source.totalTtc)) throw new AvoirPlafondError(`Cet avoir dépasse le plafond restant pour la TVA à ${tauxFr(ventilation.tauxTva)} % de la facture d’origine.`);
        }
        const identiteEmetteurId = await figerIdentiteEmetteur(tx);
        const ecritures = await ecrituresPourPiece(tx, { lignes, ventilationTva, totalTtc }, facture.id);
        const now = new Date();
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
        const jour = jourCivilEntreprise(now, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
        const dateAvoir = new Date(`${jour}T00:00:00.000Z`);
        const annee = dateAvoir.getUTCFullYear();
        const numero = await numeroterPiece(tx, 'AVOIR', annee);
        const avoir = await tx.facture.create({ data: {
          type: 'AVOIR', estAvoirAnnulation: false, factureOrigineId: facture.id, numero, annee, statut: 'EMISE', dateEmission: dateAvoir, dateEcheance: dateAvoir,
          clientId: facture.clientId, clientRaisonSociale: facture.clientRaisonSociale, clientAdresse: facture.clientAdresse, ...copiesAvoir(facture),
          origine: facture.origine, chantierId: facture.chantierId, interventionId: facture.interventionId, contratMaintenanceId: facture.contratMaintenanceId, contratRecurrentId: facture.contratRecurrentId,
          motifHorsAffaire: facture.motifHorsAffaire, mentionsLegalesVersionId: facture.mentionsLegalesVersionId, identiteEmetteurId,
          totalHt, totalTva, totalTtc, createdById: req.user!.id, creeParType: req.user!.role, emisLe: now, lignes: { create: await lignesAvoirAvecCopies(tx, lignes, facture.lignes) }, ventilationTva: { create: ventilationTva },
          ecrituresComptables: { create: ecritures }, cleEnvoi,
        }, include: factureInclude });
        // FE-2d-3b : contrôle de l'avoir figé ; refusé seulement pour un manque propre, absent de sa facture d'origine.
        await controlerPieceFigee(tx, avoir.id, facture.id);
        // L'avoir rendu est celui relu après le scellement des écritures : un rejeu, qui relit la base, rend alors
        // exactement le même corps (`updatedAt` compris).
        const avoirScelle = await tx.facture.update({ where: { id: avoir.id }, data: { ecrituresScellees: true }, include: factureInclude });
        await tx.journalFacture.create({ data: { factureId: avoir.id, acteurId: req.user!.id, action: 'CREATION_AVOIR_PARTIEL', detail: `Avoir partiel de la facture ${facture.numero}` } });
        // L'avoir baisse le reste dû : une facture qu'il solde passe « réglée », réglée en partie ou non (lecture
        // retenue de la réponse de Nelson du 09-11-2026, reglements/metier.ts).
        await synchroniserStatutReglement(tx, facture.id, req.user!.id, `avoir partiel ${numero}`);
        return { avoir: avoirScelle };
      });
      if ('erreur' in resultat && resultat.erreur) return res.status(resultat.erreur === 'NOT_FOUND' ? 404 : 409).json({ error: REFUS_AVOIR_PARTIEL[resultat.erreur] });
      if ('existant' in resultat) return repondreExistant(resultat.existant!);
      return res.status(201).json(decimalToNumber(resultat.avoir));
    } catch (error) {
      if (error instanceof ImputationIncompletError || error instanceof IdentiteEmetteurIncompleteError || error instanceof NumerotationRefusee || error instanceof ControleFactureElectroniqueRefuse) return res.status(409).json({ error: error.message });
      if (error instanceof FactureInvalideError) return res.status(400).json({ error: error.message });
      if (error instanceof AvoirPlafondError) return res.status(409).json({ error: error.message });
      // Même clé sur deux factures en même temps : la seconde bute sur l'index unique de la clé (et non du numéro ni de
      // l'avoir total), puis relit l'avoir de la première, hors transaction, pour le rendre ou refuser la demande.
      const cible = (error as { code?: string; meta?: { target?: unknown } }).code === 'P2002' ? String((error as { meta?: { target?: unknown } }).meta?.target ?? '') : '';
      if (cleEnvoi && cible.includes('cleEnvoi')) {
        const existant = await prisma.facture.findUnique({ where: { cleEnvoi }, include: factureInclude }).catch(() => null);
        if (existant) return repondreExistant(existant);
      }
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: 'Avoir total déjà créé ou numéro déjà attribué, veuillez relire la facture.' });
      return res.status(500).json({ error: 'Création de l’avoir partiel impossible.' });
    }
  });
}
