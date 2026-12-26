import type { Express, Response } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents, requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { FUSEAU_HORAIRE_PAR_DEFAUT, dateEmissionEstFuture, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { FactureInvalideError, PLAFOND_MONTANT, centimesTtcLigne, decimalToNumber, totauxPiece } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais, REFUS_TAUX_TVA } from '../../commun/tva';
import { FactureRattachementRefuse, factureInclude, formatMontantFacture, ventilationTvaDerivee } from '../factures/metier';
import { facturesVisibles, pieceVisible } from '../factures/droits';
import { uniteLigneEcheance } from '../factures/lignesTva';
import { optionDebitsEmission as optionDebitsEmissionDe } from '../factures/copiesEmission';
import { STATUT_ABANDONNEE } from '../factures/abandon';
import { aujourdhuiSociete, verrouillerContratRecurrent } from './metier';
import { COMPTE_SYSTEME_ID, ROLE_SYSTEME } from '../../droits/roles';
import { avecAugmentationsDues, poserAugmentations } from './augmentationsPose';
import { type Echeancier, type LignePourEcheancier, type ContratPourEcheancier, type PeriodeEcheancier, EcheancierHorsLimites, borneSommesDues, calculerEcheancier } from './echeancier';
import { controlerEngagementRestantEmission, etatEngagementRestant } from './engagementRestant';
import {
  DESIGNATION_MAX, type EcheanceFigee, MENTION_REGULARISATION_PAR_DEFAUT, centimesDe, dateAuPlusTotComplement, dernierJourCouvert,
  dernierJourFactureDeLaLigne, designationLigneFacture, ecartConcordance, eurosDe, facturationDePeriode, jourFr, mentionRegularisationImprimee,
  factureeAuDelaResiliation, factureeAuDelaTerme, messageEcartConcordance, premierJourDernierePeriodeFacturee, prixAnnuelCentimes, refusEmissionAuDelaResiliation,
  sousLigneEcheance,
} from './facturationCalcul';
import { REFUS_FACTURE_LOCATION, estLocation } from './location';
import { detailJournalLocationMateriel, natureLigneFacture } from './locationMateriel';

// Facture d'une échéance d'un contrat récurrent (lot (k), sous-lot K-1b-1 ; option pour les débits K-1b-2 fondue). Ordre
// de Nelson du 05-12-2026, bloc K-1b ; cadrage v4.1 du 11-12-2026, § 3.2. Les questions K-1b Q1 à Q9 sont sans réponse :
// chacune suit son option « sans réponse » (cadrage, § 4 et § 5). Routes :
// - aperçu (GET …/echeances/:periodeDebut/apercu-facture) et création du brouillon (POST …/echeances/:periodeDebut/facture),
//   sous les gardes du registre et des factures (administration et assistante technique, choix par défaut 1, à
//   confirmer), en session seulement ; le brouillon porte le type de son créateur (creeParType), qui décide de qui le voit ;
// - contrôles et avertissements des mentions du brouillon d'une facture d'échéance (`controlerDatesBrouillonEcheance`),
//   appelés par PATCH /api/factures/:id/brouillon, ouverte à toute origine par FE-2c-1 (factures/routesBrouillon.ts).
// L'émission (factures/routes.ts) appelle `controlerEtFigerEcheance` ; l'échéancier (routes.ts) appelle
// `echeancierAvecFacturation` ; l'ajout et la clôture d'une ligne (lignes.ts), la modification et l'annulation du contrat
// (routes.ts) appellent les gardes du registre ci-dessous, sous le verrou du contrat. La base porte les mêmes gardes
// (migration 20261211120000_facture_echeance_contrat_recurrent).

export const REFUS_CONTRAT_INTROUVABLE = 'Contrat récurrent introuvable.';
export const REFUS_CONTRAT_ANNULE = 'Un contrat récurrent annulé ne se facture pas.';
export const REFUS_PERIODE_ABSENTE = 'Échéance introuvable dans l’échéancier de ce contrat.';
// Règle « une ligne et une période, une seule facture » (K-1b Q3 A, lot CR-S3) : refus quand toutes les lignes de la
// période ont déjà une facture non annulée ni abandonnée (texte : choix C6, à confirmer).
export const REFUS_DEJA_FACTUREE = 'Toutes les lignes de cette échéance ont déjà une facture (brouillon ou émise).';
// Facture complémentaire (K-1b Q3 A, lot CR-S3 ; textes : choix C6, à confirmer).
export const RAPPEL_FACTURE_COMPLEMENTAIRE = 'Cette échéance a déjà une facture : celle-ci facture à part les seules lignes qui n’y figurent pas.';
export const refusAvantDateComplement = (date: string) => `La facture complémentaire de cette échéance est datée au plus tôt du ${jourFr(date)} (premier jour facturé de ses lignes).`;
export const refusAjoutLigne = (borne: string) => `Le contrat est facturé pour la période qui commence le ${jourFr(borne)} : une ligne nouvelle commence au plus tôt ce jour-là ; sa part de cette période se facture par une facture complémentaire.`;
export const REFUS_CONTRAT_FACTURE = 'Ce contrat a une facture d’échéance : il ne se modifie plus.';
// Lot CR-S2 (B5 du contrôle du cadrage, #827) : un brouillon d'échéance s'abandonne (écran Factures), une facture émise
// s'annule par un avoir (texte : choix par défaut, à confirmer).
export const REFUS_ANNULATION_FACTUREE = 'Ce contrat a une facture d’échéance non annulée : abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.';
export const REFUS_ESCOMPTE = 'Les mentions légales en vigueur ne portent pas de conditions d’escompte : l’administration doit en publier une version qui les indique (écran Mentions & CGV) avant d’émettre une facture d’échéance.';
// Option pour les débits « Oui » (K-1b Q5, réponse C de Nelson du 13-12-2026 : « Q5: C ») : plus de refus ; la facture
// d'échéance copie le réglage, la mention s'écrit dans les mentions légales versionnées, et l'aperçu le rappelle sans
// bloquer (texte de l'option C : « l'aperçu rappelle de vérifier les mentions légales quand il vaut « oui » » ; texte du
// rappel : recommandation RC-A de l'avis de l'expert-comptable sur #918, qui nomme la mention ; choix par défaut, à confirmer).
export const RAPPEL_MENTION_DEBITS = 'La société a opté pour le paiement de la TVA d’après les débits : vérifiez que les mentions légales en vigueur portent la mention « Option pour le paiement de la taxe d’après les débits ».';
export const REFUS_DEBITS_NON_RENSEIGNE = 'Renseignez le réglage « Option pour les débits » de la société (super administrateur) avant d’émettre une facture d’échéance.';
const REFUS_MENTIONS_ABSENTES = 'Aucune version publiée des mentions légales et CGV n’est active : l’administration doit en publier une (écran Mentions & CGV) avant d’émettre une facture.';
// Délai de paiement par défaut du schéma (Parametres.delaiPaiementJours, 30 jours, décision de Nelson RC-17), si la ligne de
// paramètres n'existe pas encore.
const DELAI_PAIEMENT_PAR_DEFAUT = 30;
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
// Mots des écrans de K-1b (« Date de la facture », « Échéance de paiement ») : N3 de #822, routes d'échéance seulement
// (K-1b-3, P2 a, choix par défaut, à confirmer) ; POST /api/factures et la facture au temps passé gardent le leur.
const REFUS_ECHEANCE_AVANT_EMISSION = 'L’échéance de paiement ne peut pas précéder la date de la facture.';
const REFUS_EMISSION_FUTURE = 'La date d’émission ne peut pas être future.';
const refusAvantDatePrevue = (prevue: string) => `La facture de cette échéance est datée au plus tôt du ${jourFr(prevue)} (date de facturation prévue).`;

const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };

type LigneContrat = LignePourEcheancier & { nature: string; unite: string | null; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal };
type ContratAvecLignes = ContratPourEcheancier & { id: string; libelle: string; lignes: LigneContrat[] };

// Échéancier du contrat ; trop long ou hors limites : 422, avec son message, comme GET …/echeancier (choix 19, à confirmer).
function echeancierOuRefus(contrat: ContratAvecLignes, aujourdhui: string): Echeancier {
  try {
    return calculerEcheancier(contrat, contrat.lignes, aujourdhui);
  } catch (error) {
    if (error instanceof EcheancierHorsLimites) return refuser(422, error.message);
    throw error;
  }
}

// Échéances facturées non annulées du contrat (montants figés à la création de leur facture), pour la concordance V-1.
export async function echeancesFigees(tx: Prisma.TransactionClient, contratId: string): Promise<EcheanceFigee[]> {
  const lues = await tx.echeanceFacturee.findMany({
    where: { contratRecurrentId: contratId, annulee: false },
    include: { contratRecurrentLigne: { select: { designation: true } } },
  });
  return lues.map((e) => ({
    contratRecurrentLigneId: e.contratRecurrentLigneId, designation: e.contratRecurrentLigne.designation, periodeDebut: jour(e.periodeDebut),
    debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, regularisation: e.regularisation,
  }));
}

// Lignes de la facture d'une période : quantité 1, prix unitaire et total HT égaux au montant de l'échéance (aucun
// recalcul), nature et taux de la ligne du contrat, désignation avec la sous-période ; copies pour l'échéance facturée ;
// sous-ligne et texte de régularisation résolu (paramètre en vigueur), pour l'aperçu. Location de matériel en propre (lot
// K-6c) : nature PRESTATION, quelle que soit celle de la ligne du contrat (R-K6-1 ; locationMateriel.ts).
function preparerFacture(periode: PeriodeEcheancier, lignesContrat: LigneContrat[], mentionRegularisation: string, locationMateriel: boolean) {
  const parId = new Map(lignesContrat.map((l) => [l.id, l]));
  const lignes = periode.lignes.map((echeance, ordre) => {
    const contrat = parId.get(echeance.ligneId)!;
    const prixAnnuelHt = echeance.regularisation ? eurosDe(prixAnnuelCentimes(contrat.quantite, contrat.prixUnitaireHt)) : null;
    return {
      echeance, contrat, prixAnnuelHt,
      facture: {
        ordre, designation: designationLigneFacture({ designation: contrat.designation, quantite: contrat.quantite, unite: contrat.unite }, echeance.debut, echeance.fin),
        nature: natureLigneFacture(contrat.nature, locationMateriel), quantite: 1, prixUnitaireHt: echeance.montantHt, tauxTva: echeance.tauxTva,
        totalHt: echeance.montantHt, totalTtc: centimesTtcLigne(echeance.montantHt, echeance.tauxTva), unite: uniteLigneEcheance(contrat),
      },
      sousLigne: sousLigneEcheance({ quantite: contrat.quantite, prixUnitaireHt: contrat.prixUnitaireHt, periodePrix: contrat.periodePrix, montantBaseHt: echeance.montantBaseHt, remiseHt: echeance.remiseHt, montantHt: echeance.montantHt }),
      mentionRegularisation: prixAnnuelHt === null ? null : mentionRegularisationImprimee(mentionRegularisation, prixAnnuelHt),
    };
  });
  const lignesFacture = lignes.map((l) => l.facture);
  return { lignes, lignesFacture, ventilationTva: ventilationTvaDerivee(lignesFacture), ...totauxPiece(lignesFacture), datePrestation: dernierJourCouvert(periode.lignes) };
}

// Contrat, échéancier et période demandée, dans l'ordre des refus de la création (§ 3.2.4, points 2 et 3) : contrat
// introuvable (404) ; annulé (409 ; terminé admis, K-1b Q6 d) ; client inactif (404) ; échéancier hors limites (422) ;
// période absente (404). Depuis K-4b, lignes comprises les augmentations dues de l'année (avecAugmentationsDues) : l'aperçu
// calcule ainsi la facture que la création, qui les pose d'abord, rendra (B1 du contrôle avant le code). `jour` : le jour
// civil de la société déjà lu par l'appelant (la création le lit une fois pour la pose et pour la période : à minuit le
// 1er janvier, deux lectures pourraient tomber de part et d'autre).
async function lirePeriode(tx: Prisma.TransactionClient, contratId: string, periodeDebut: string, jour?: string) {
  const lu = await tx.contratRecurrent.findUnique({
    where: { id: contratId },
    include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { id: true, raisonSociale: true, actif: true } } },
  });
  if (!lu) return refuser(404, REFUS_CONTRAT_INTROUVABLE);
  // Location financée (lot K-6a) : aucune facture depuis son contrat, les loyers sont facturés par le financeur (même garde en base).
  if (estLocation(lu)) return refuser(409, REFUS_FACTURE_LOCATION);
  if (lu.statut === 'ANNULE') return refuser(409, REFUS_CONTRAT_ANNULE);
  if (!lu.client.actif) return refuser(404, 'Client introuvable.');
  const aujourdhui = jour ?? await aujourdhuiSociete(tx);
  const { contrat } = await avecAugmentationsDues(tx, lu, aujourdhui);
  const echeancier = echeancierOuRefus(contrat, aujourdhui);
  const periode = echeancier.periodes.find((p) => p.debut === periodeDebut);
  if (!periode) return refuser(404, REFUS_PERIODE_ABSENTE);
  return { contrat, aujourdhui, echeancier, periode };
}

// Factures (type FACTURE) d'une période du contrat, et celles que le lecteur voit (périmètre du poste, factures/droits.ts).
// Un brouillon abandonné (lot CR-S2) ne compte pour aucune période : ni facture de la période, ni facture annulée (la
// période redevient « À facturer » ou « À venir »), ni échéance figée.
async function facturesDuContrat(tx: Prisma.TransactionClient, contratId: string, role: string | undefined, echeanceDebut?: string) {
  // La facture de l'engagement restant (lot K-3a-3a) n'est d'aucune période : elle est lue à part (engagementRestant.ts).
  const where: Prisma.FactureWhereInput = { contratRecurrentId: contratId, type: 'FACTURE', engagementRestant: false, statut: { not: STATUT_ABANDONNEE }, ...(echeanceDebut ? { echeanceDebut: enDate(echeanceDebut) } : {}) };
  const [factures, visibles] = await Promise.all([
    tx.facture.findMany({
      where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true, numero: true, statut: true, echeanceDebut: true,
        echeancesFacturees: {
          orderBy: { factureLigne: { ordre: 'asc' } },
          include: { factureLigne: { select: { tauxTva: true } }, creditee: { select: { avoirId: true, montantCrediteHt: true, effetLe: true, borneLe: true, avoir: { select: { numero: true } } } } },
        },
      },
    }),
    tx.facture.findMany({ where: { AND: [where, facturesVisibles(role)] }, select: { id: true } }),
  ]);
  const ids = new Set(visibles.map((f) => f.id));
  return factures.map((f) => ({ ...f, visible: ids.has(f.id) }));
}
type FactureDuContrat = Awaited<ReturnType<typeof facturesDuContrat>>[number];
const factureLisible = (f: FactureDuContrat | null) => (f && f.visible ? { id: f.id, numero: f.numero, statut: f.statut } : null);
// Factures vivantes d'une période (non annulées ni abandonnées), dans l'ordre de leur création : identifiant, numéro et
// statut dans le périmètre du lecteur ; hors de lui, identifiant et numéro nuls, statut réduit à « BROUILLON » ou « EMISE »
// (une facture réglée y est rendue « EMISE » : son règlement reste hors de la lecture de l'assistante technique, qui ne voit
// ni la pièce ni ses règlements ; choix par défaut 2, étendu par CR-S3, B4 ; réduction du statut : la plus restrictive, à
// confirmer).
const facturesLisibles = (vivantes: FactureDuContrat[]) =>
  vivantes.map((f) => (f.visible
    ? { id: f.id, numero: f.numero, statut: f.statut }
    : { id: null, numero: null, statut: f.statut === 'BROUILLON' ? 'BROUILLON' : 'EMISE' }));

// État d'une période de l'échéancier calculé selon la règle « une ligne et une période, une seule facture » (K-1b Q3 A, lot
// CR-S3) : ses factures vivantes, sa facturation (facturationDePeriode), les lignes encore sans facture, et si la facture
// à créer est complémentaire (la période a déjà une facture vivante).
function etatDePeriode(periode: PeriodeEcheancier, factures: FactureDuContrat[], aujourdhui: string) {
  const dePeriode = factures.filter((f) => f.echeanceDebut && jour(f.echeanceDebut) === periode.debut);
  const vivantes = dePeriode.filter((f) => f.statut !== 'ANNULEE');
  const annulees = dePeriode.filter((f) => f.statut === 'ANNULEE');
  const lignesAnnulees = new Set(annulees.flatMap((f) => f.echeancesFacturees.map((e) => e.contratRecurrentLigneId)));
  const facturation = facturationDePeriode(
    periode, vivantes.map((f) => ({ statut: f.statut, lignes: f.echeancesFacturees.map((e) => e.contratRecurrentLigneId) })), lignesAnnulees, annulees.length > 0, aujourdhui,
  );
  const sansFacture = new Set(facturation.nonFigees);
  const lignesAFacturer = periode.lignes.filter((l) => sansFacture.has(l.ligneId));
  const complementaire = vivantes.length > 0 && lignesAFacturer.length > 0;
  // Date au plus tôt de la facture à créer : la date prévue de la période ; pour une facture complémentaire, le plus tardif
  // de cette date et du premier jour facturé de ses lignes (choix C2).
  const dateAuPlusTot = complementaire ? dateAuPlusTotComplement(periode.dateFacturationPrevue, lignesAFacturer.map((l) => l.debut)) : periode.dateFacturationPrevue;
  return { vivantes, facturation, lignesAFacturer, complementaire, dateAuPlusTot };
}
// Période couverte préremplie d'une facture complémentaire (choix C3) : du premier au dernier jour facturé de ses lignes.
const joursFacturesDe = (lignes: { debut: string; fin: string }[]) => ({
  debut: lignes.map((l) => l.debut).reduce((a, b) => (b < a ? b : a)), fin: dernierJourCouvert(lignes),
});
const minJour = (jours: string[]) => jours.reduce((a, b) => (b < a ? b : a));
const maxJour = (jours: string[]) => jours.reduce((a, b) => (b > a ? b : a));

// Échéancier enrichi (GET /api/contrats-recurrents/:id/echeancier) : par période et par ligne, le statut de facturation ;
// la première facture vivante de la période (identifiant, numéro, statut) si elle est dans le périmètre du lecteur, sinon
// null (le statut reste visible, sans numéro ; choix par défaut 2, à confirmer), et la liste `factures` de ses factures
// vivantes (lot CR-S3) ; pour une période dont toutes les lignes sont facturées (brouillon compris), la période et les
// montants figés de ses échéances facturées ; pour une période en partie facturée, les dates de l'échéancier calculé, les
// montants figés des lignes facturées et calculés des autres (B1 du contrôle du cadrage de CR-S3) ; et l'écart de
// concordance V-1, s'il existe.
export async function echeancierAvecFacturation(tx: Prisma.TransactionClient, contrat: ContratAvecLignes, aujourdhui: string, role: string | undefined) {
  const echeancier = calculerEcheancier(contrat, contrat.lignes, aujourdhui);
  const factures = await facturesDuContrat(tx, contrat.id, role);
  const lignesContrat = new Map(contrat.lignes.map((l) => [l.id, l]));
  const figees: EcheanceFigee[] = factures.filter((f) => f.statut !== 'ANNULEE').flatMap((f) => f.echeancesFacturees.map((e) => ({
    contratRecurrentLigneId: e.contratRecurrentLigneId, designation: lignesContrat.get(e.contratRecurrentLigneId)?.designation ?? '', periodeDebut: jour(e.periodeDebut),
    debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, regularisation: e.regularisation,
  })));
  const ecart = ecartConcordance(echeancier.periodes, figees, echeancier.finResiliation);
  // Résiliation notée (lot K-3a-2a) : périodes dont une facture vivante (brouillon compris) couvre un jour après la date
  // d'effet, avec ces factures ; elles restent listées jusqu'à l'avoir total, l'abandon du brouillon ou, depuis K-3a-2b, le
  // crédit de la part après la date d'effet (une échéance créditée ne compte plus). Pour chaque facture émise ou réglée que le
  // lecteur voit : l'avoir de résiliation possible à partir de la date d'effet (`avoirResiliation`).
  // Depuis K-3a-3a, la borne des sommes dues (le terme, avec la facturation jusqu'au terme ; sinon la date d'effet) décide de la
  // part à créditer : une période facturée au-delà de la date d'effet mais au plus tard au terme reste due.
  const finResiliation = echeancier.finResiliation;
  const borne = borneSommesDues(contrat);
  const aCrediter = (e: FactureDuContrat['echeancesFacturees'][number]) => borne !== null && jour(e.fin) > borne && !e.creditee;
  const auDela = finResiliation === null ? [] : factures.filter((f) => f.statut !== 'ANNULEE' && f.echeancesFacturees.some(aCrediter));
  const periodesAuDela = [...new Set(auDela.map((f) => jour(f.echeancesFacturees[0].periodeDebut)))].sort().map((debut) => {
    const deLaPeriode = auDela.filter((f) => jour(f.echeancesFacturees[0].periodeDebut) === debut);
    return {
      periodeDebut: debut, fin: maxJour(deLaPeriode.flatMap((f) => f.echeancesFacturees.filter(aCrediter).map((e) => jour(e.fin)))),
      factures: facturesLisibles(deLaPeriode).map((f, i) => ({
        ...f,
        avoirResiliation: f.id !== null && ['EMISE', 'REGLEE'].includes(deLaPeriode[i].statut)
          ? { aPartirDu: finResiliation as string, possible: aujourdhui >= (finResiliation as string) } : null,
      })),
      message: borne !== finResiliation ? factureeAuDelaTerme(borne as string) : factureeAuDelaResiliation(finResiliation as string),
    };
  });
  const periodes = echeancier.periodes.map((periode) => {
    const { vivantes, facturation } = etatDePeriode(periode, factures, aujourdhui);
    const statutFacturation = facturation.statut;
    const facture = factureLisible(vivantes[0] ?? null);
    const listeFactures = facturesLisibles(vivantes);
    const echeancesVivantes = vivantes.flatMap((f) => f.echeancesFacturees);
    const ligneFigee = (e: FactureDuContrat['echeancesFacturees'][number]) => {
      const ligne = lignesContrat.get(e.contratRecurrentLigneId);
      const lisible = vivantes.some((f) => f.visible && f.echeancesFacturees.some((x) => x.id === e.id));
      return {
        ligneId: e.contratRecurrentLigneId, ordre: ligne?.ordre ?? null, designation: ligne?.designation ?? '', debut: jour(e.debut), fin: jour(e.fin),
        montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, tauxTva: e.factureLigne.tauxTva, regularisation: e.regularisation,
        statutFacturation: facturation.parLigne.get(e.contratRecurrentLigneId) ?? statutFacturation, montantFige: true,
        // Part après la date d'effet créditée (lot K-3a-2b) : l'avoir (identifiant et numéro nuls hors du périmètre du lecteur,
        // comme la facture) et le montant crédité, nul pour un crédit sans avoir.
        creditee: e.creditee ? {
          avoirId: e.creditee.avoirId && lisible ? e.creditee.avoirId : null, avoirNumero: e.creditee.avoir && lisible ? e.creditee.avoir.numero : null,
          avecAvoir: e.creditee.avoirId !== null, montantCrediteHt: e.creditee.montantCrediteHt, effetLe: jour(e.creditee.effetLe), borneLe: jour(e.creditee.borneLe),
        } : null,
      };
    };
    if (!echeancesVivantes.length) {
      return {
        ...periode, lignes: periode.lignes.map((l) => ({ ...l, statutFacturation: facturation.parLigne.get(l.ligneId) ?? statutFacturation, montantFige: false })),
        statutFacturation, facture, factures: listeFactures, montantsFiges: false, montantsFigesEnPartie: false,
      };
    }
    if (!facturation.nonFigees.length) {
      // Toutes les lignes facturées : période figée (fin la plus tardive et date prévue la plus ancienne de ses échéances, B1).
      const lignes = echeancesVivantes.map(ligneFigee);
      return {
        debut: jour(echeancesVivantes[0].periodeDebut), fin: maxJour(echeancesVivantes.map((e) => jour(e.periodeFin))),
        dateFacturationPrevue: minJour(echeancesVivantes.map((e) => jour(e.dateFacturationPrevue))), lignes,
        totalHt: eurosDe(echeancesVivantes.reduce((somme, e) => somme + centimesDe(e.montantHt), 0n)),
        statutFacturation, facture, factures: listeFactures, montantsFiges: true, montantsFigesEnPartie: false,
      };
    }
    // Période en partie facturée : dates de l'échéancier calculé, lignes facturées figées, les autres calculées.
    const figeeParLigne = new Map(echeancesVivantes.map((e) => [e.contratRecurrentLigneId, e]));
    const calculees = new Set(periode.lignes.map((l) => l.ligneId));
    const lignes = [
      ...periode.lignes.map((l) => {
        const figee = figeeParLigne.get(l.ligneId);
        return figee ? ligneFigee(figee) : { ...l, statutFacturation: facturation.parLigne.get(l.ligneId) ?? statutFacturation, montantFige: false };
      }),
      ...echeancesVivantes.filter((e) => !calculees.has(e.contratRecurrentLigneId)).map(ligneFigee),
    ];
    return {
      ...periode, lignes, totalHt: eurosDe(lignes.reduce((somme, l) => somme + centimesDe(l.montantHt), 0n)),
      statutFacturation, facture, factures: listeFactures, montantsFiges: false, montantsFigesEnPartie: true,
    };
  });
  return {
    ...echeancier, periodes, ecartConcordance: ecart ? messageEcartConcordance(ecart, 'lecture') : null, periodesFactureesAuDelaResiliation: periodesAuDela,
    // Facturation jusqu'au terme (lot K-3a-3a) : terme et facture vivante de l'engagement restant ; null sans le choix.
    engagementRestant: await etatEngagementRestant(tx, contrat, role),
  };
}

// --- Gardes du registre (§ 3.2.4), sous le verrou du contrat, pris par l'appelant ---

// Modification du contrat (K-1b Q6 b, option A, confirmée par « Q6: ok » le 13-12-2026) : refusée dès qu'une facture
// d'échéance existe sur le contrat, brouillon compris, même annulée depuis ; un brouillon abandonné ne compte pas (lot
// CR-S2 ; Q6 e B : « un brouillon ne bloque plus rien durablement »). La base le garde aussi (garder_contrat_recurrent_facture).
export async function contratAUneFactureEcheance(tx: Prisma.TransactionClient, contratId: string): Promise<boolean> {
  return (await tx.facture.count({ where: { contratRecurrentId: contratId, type: 'FACTURE', statut: { not: STATUT_ABANDONNEE } } })) > 0;
}

// Annulation du contrat (K-1b Q6 c) : refusée tant qu'une échéance facturée non annulée existe.
export async function contratAUneEcheanceFacturee(tx: Prisma.TransactionClient, contratId: string): Promise<boolean> {
  return (await tx.echeanceFacturee.count({ where: { contratRecurrentId: contratId, annulee: false } })) > 0;
}

// Annulation du contrat (lot K-3a-3a) : refusée aussi tant que la facture de l'engagement restant est vivante (ni annulée ni
// abandonnée ; même garde en base, garder_engagement_restant_contrat).
export async function contratAUneFactureEngagementRestantVivante(tx: Prisma.TransactionClient, contratId: string): Promise<boolean> {
  return (await tx.facture.count({ where: { contratRecurrentId: contratId, engagementRestant: true, type: 'FACTURE', statut: { notIn: ['ANNULEE', STATUT_ABANDONNEE] } } })) > 0;
}

// Ajout d'une ligne (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A » ; lot CR-S3, choix C4, lecture restrictive à
// confirmer) : refus si elle commence avant le premier jour de la dernière période qui porte une échéance facturée non
// annulée ; une ligne qui commence dans cette période y est facturée par une facture complémentaire. Remplace l'option C
// (borne au lendemain de la fin du bloc civil de cette période). La base le garde aussi (garder_ligne_contrat_recurrent_facturee).
export async function refusAjoutLigneFacturee(tx: Prisma.TransactionClient, contrat: { id: string }, dateDebut: Date | string): Promise<string | null> {
  const periodes = await tx.echeanceFacturee.findMany({ where: { contratRecurrentId: contrat.id, annulee: false }, select: { periodeDebut: true }, distinct: ['periodeDebut'] });
  const borne = premierJourDernierePeriodeFacturee(periodes.map((p) => jour(p.periodeDebut)));
  if (borne && jour(dateDebut) < borne) return refusAjoutLigne(borne);
  return null;
}

// Clôture d'une ligne : refus si sa date de fin tombe avant la fin de sa dernière échéance facturée non annulée (cas de
// −50,00 € montré à Nelson ; après l'avoir total, la clôture est admise). Une échéance créditée après la date d'effet d'une
// résiliation (lot K-3a-2b) compte pour la borne des sommes dues notée avec le crédit (la date d'effet, ou le terme avec la
// facturation jusqu'au terme, lot K-3a-3a), comme la garde en base (N7 du contrôle du cadrage).
export async function refusClotureLigneFacturee(tx: Prisma.TransactionClient, ligneId: string, dateFin: Date | string): Promise<string | null> {
  const fins = await tx.echeanceFacturee.findMany({ where: { contratRecurrentLigneId: ligneId, annulee: false }, select: { fin: true, creditee: { select: { borneLe: true } } } });
  const derniere = dernierJourFactureDeLaLigne(fins.map((f) => jour(f.creditee ? f.creditee.borneLe : f.fin)));
  if (derniere && jour(dateFin) < derniere) return `Cette ligne est facturée jusqu’au ${jourFr(derniere)} : sa date de fin ne peut pas être antérieure.`;
  return null;
}

// --- Émission (factures/routes.ts), après la lecture de la version active des mentions légales (N6) ---

// Contrôles et copies propres à une facture d'échéance, appelés après les refus de statut, d'origine annulée, de
// chronologie et de mentions absentes, et avant l'identité de l'émetteur et le numéro : un refus (409, ou 422 pour un
// échéancier hors limites) laisse le brouillon en brouillon et ne consomme aucun numéro. Dans l'ordre :
// 1. concordance V-1, comme à la création ;
// 2. conditions d'escompte (K-1b Q8, sans réponse A) : la version des mentions attachée par l'émission doit en porter ;
// 3. option pour les débits : non renseignée, refusée (K-1b Q1 A) ; « Oui » ou « Non », copiée (K-1b Q5 C, CR-S1 : la
//    mention de l'option « Oui » est portée par les mentions légales ; plus de refus) ;
// 4. copie du texte de régularisation (paramètre en vigueur, repère compris) si une ligne est régularisée.
// Le contrat est déjà lu sous verrou partagé (refuserOrigineAnnulee), la société aussi (verrou partagé pris en tête de
// l'émission, FE-2a-2). Rend les copies à écrire avec le passage à EMISE ; rien pour une autre pièce, dont l'option pour les
// débits est copiée sans refus par factures/copiesEmission.ts (même valeur ici et là, « OUI » ou « NON »).
export async function controlerEtFigerEcheance(
  tx: Prisma.TransactionClient,
  facture: { id: string; type: string; origine: string; contratRecurrentId: string | null; engagementRestant?: boolean },
  mentions: { escompte: string | null },
): Promise<{ optionDebitsEmission?: string; mentionRegularisation?: string | null }> {
  if (facture.type !== 'FACTURE' || facture.origine !== 'CONTRAT_RECURRENT' || !facture.contratRecurrentId) return {};
  // Facture de l'engagement restant (lot K-3a-3a) : engagement recalculé et comparé au registre, au lieu de la concordance des
  // échéances ; puis conditions d'escompte et option pour les débits, comme une facture d'échéance ; aucune régularisation.
  if (facture.engagementRestant) {
    await controlerEngagementRestantEmission(tx, { id: facture.id, contratRecurrentId: facture.contratRecurrentId });
    return { optionDebitsEmission: await copiesEscompteEtDebits(tx, mentions), mentionRegularisation: null };
  }
  const contrat = await tx.contratRecurrent.findUnique({ where: { id: facture.contratRecurrentId }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  if (!contrat) return refuser(404, REFUS_CONTRAT_INTROUVABLE);
  const echeancier = echeancierOuRefus(contrat, await aujourdhuiSociete(tx));
  // Brouillon qui couvre un jour après la date d'effet d'une résiliation notée depuis sa création (lot K-3a-2a) : non émis.
  if (echeancier.finResiliation !== null) {
    const auDela = await tx.echeanceFacturee.count({ where: { factureId: facture.id, annulee: false, fin: { gt: enDate(echeancier.finResiliation) } } });
    if (auDela > 0) return refuser(409, refusEmissionAuDelaResiliation(echeancier.finResiliation));
  }
  const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id), echeancier.finResiliation);
  if (ecart) return refuser(409, messageEcartConcordance(ecart, 'emission'));
  const optionDebitsEmission = await copiesEscompteEtDebits(tx, mentions);
  const regularisee = (await tx.echeanceFacturee.count({ where: { factureId: facture.id, regularisation: true } })) > 0;
  if (!regularisee) return { optionDebitsEmission, mentionRegularisation: null };
  const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } });
  return { optionDebitsEmission, mentionRegularisation: parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT };
}

// Conditions d'escompte et option pour les débits (points 2 et 3 ci-dessus), communs à la facture de l'engagement restant :
// rend l'option à copier.
async function copiesEscompteEtDebits(tx: Prisma.TransactionClient, mentions: { escompte: string | null }): Promise<string> {
  if (!mentions.escompte?.trim()) return refuser(409, REFUS_ESCOMPTE);
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { optionDebits: true } });
  if (societe?.optionDebits === null || societe?.optionDebits === undefined) return refuser(409, REFUS_DEBITS_NON_RENSEIGNE);
  return optionDebitsEmissionDe(societe.optionDebits);
}

// --- Création du brouillon d'une échéance (§ 3.2.4) ---

// Auteur de la facture : le compte de la session (POST …/echeances/:periodeDebut/facture), ou le compte système « Iris
// (automatique) » pour la facturation automatique (lot K-2a, ./facturationAutomatique.ts, qui l'émet dans la même
// transaction). Le brouillon porte le type de son auteur (creeParType : le type du compte, ou SYSTEME), figé, qui décide de
// qui le voit (factures/droits.ts).
export type AuteurFactureEcheance = { req: AuthRequest } | { systeme: true };
// Saisie de la route : dates au format AAAA-MM-JJ, déjà lues, et total HT de l'aperçu lu par l'auteur. Facturation
// automatique : aucune saisie ni aperçu ; la facture est datée du jour civil de la société, lu sous le verrou du contrat (le
// jour de son émission, réponse de Nelson du 22-12-2026 à 07:07:01 UTC), et son échéance de paiement est ce jour plus le délai
// de paiement des paramètres (RC-17 ; choix C2 de K-2, à confirmer).
export type SaisieFactureEcheance = { dateEmission: string; dateEcheance: string; totalHtAttendu: Prisma.Decimal | string | number } | { automatique: true };
const ajouterJours = (j: string, jours: number) => new Date(enDate(j).getTime() + jours * 86_400_000).toISOString().slice(0, 10);

// Crée le brouillon de la facture d'une période, dans la transaction de l'appelant, contrôles dans l'ordre ; un refus est levé
// (FactureRattachementRefuse ou FactureInvalideError) avant toute écriture de la facture. Rend la facture créée, avec ses lignes.
export async function creerFactureEcheance(
  tx: Prisma.TransactionClient, contratId: string, periodeDebut: string, saisie: SaisieFactureEcheance, auteur: AuteurFactureEcheance,
) {
  const req = 'req' in auteur ? auteur.req : null;
  const auteurId = req ? req.user!.id : COMPTE_SYSTEME_ID;
  const auteurType = req ? req.user!.role : ROLE_SYSTEME;
  if ('dateEmission' in saisie) {
    const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
    if (dateEmissionEstFuture(saisie.dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
  }
  // 2. et 3. Contrat, client, échéancier, période, sous le verrou du contrat (celui de l'ajout et de la clôture d'une ligne).
  // Depuis K-4b (choix 5 de #971), les augmentations dues de l'année sont posées d'abord, par le compte qui crée la
  // facture ; un refus plus bas annule aussi leur pose.
  await verrouillerContratRecurrent(tx, contratId);
  const jourSociete = await aujourdhuiSociete(tx);
  await poserAugmentations(tx, contratId, jourSociete, req, req ? undefined : 'FACTURATION_AUTOMATIQUE');
  const { contrat, aujourdhui, echeancier, periode } = await lirePeriode(tx, contratId, periodeDebut, jourSociete);
  const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true, delaiPaiementJours: true } });
  const dateEmission = 'dateEmission' in saisie ? saisie.dateEmission : jourSociete;
  const dateEcheance = 'dateEmission' in saisie ? saisie.dateEcheance : ajouterJours(jourSociete, parametres?.delaiPaiementJours ?? DELAI_PAIEMENT_PAR_DEFAUT);
  const totalHtAttendu = 'dateEmission' in saisie ? saisie.totalHtAttendu : null;
  // 4. Concordance V-1 : aucune écriture en cas d'écart.
  const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id), echeancier.finResiliation);
  if (ecart) return refuser(409, messageEcartConcordance(ecart, 'creation'));
  // Lignes de la période sans facture vivante (règle « une ligne et une période, une seule facture », K-1b Q3 A).
  const etat = etatDePeriode(periode, await facturesDuContrat(tx, contrat.id, auteurType, periode.debut), aujourdhui);
  // 5. Pas avant la date de facturation prévue (lecture retenue de NK-04) ; une facture complémentaire, pas avant le
  // premier jour facturé de ses lignes (K-1b Q3 A : « datée au plus tôt du 10-04 »).
  if (dateEmission < etat.dateAuPlusTot) {
    return refuser(400, etat.dateAuPlusTot !== periode.dateFacturationPrevue ? refusAvantDateComplement(etat.dateAuPlusTot) : refusAvantDatePrevue(periode.dateFacturationPrevue));
  }
  // 6. Il reste au moins une ligne sans facture (l'index du registre le garde aussi en base).
  if (!etat.lignesAFacturer.length) return refuser(409, REFUS_DEJA_FACTUREE);
  const prepare = preparerFacture({ ...periode, lignes: etat.lignesAFacturer }, contrat.lignes, parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT, contrat.locationMateriel);
  const couverte = etat.complementaire ? joursFacturesDe(etat.lignesAFacturer) : { debut: periode.debut, fin: periode.fin };
  // 7. Total HT inchangé depuis l'aperçu, comparé en centimes (création à la demande seulement).
  if (totalHtAttendu !== null && centimesDe(prepare.totalHt) !== centimesDe(totalHtAttendu)) {
    return refuser(409, `L’échéance a changé depuis l’aperçu (total HT ${formatMontantFacture(prepare.totalHt)} au lieu de ${formatMontantFacture(totalHtAttendu)}) : relisez l’aperçu.`);
  }
  // 8. Taux de TVA français et plafonds, comme POST /api/factures ; désignation de 500 caractères au plus.
  for (const ligne of prepare.lignesFacture) {
    if (!estTauxTvaFrancais(ligne.tauxTva)) throw new FactureInvalideError(REFUS_TAUX_TVA);
    if (ligne.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de ligne hors des limites acceptées.');
    if ([...ligne.designation].length > DESIGNATION_MAX) throw new FactureInvalideError(`La désignation de la ligne « ${ligne.designation.slice(0, 60)}… » dépasserait ${DESIGNATION_MAX} caractères avec sa période : raccourcissez la désignation de la ligne du contrat.`);
  }
  if (prepare.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de facture hors des limites acceptées.');
  // 9. Écriture : facture, lignes, ventilation, une échéance facturée par ligne, journal. Facture complémentaire :
  // période couverte du premier au dernier jour facturé de ses lignes (C3) ; sa date au plus tôt sur ses échéances (C2).
  const creee = await tx.facture.create({ data: {
    clientId: contrat.client.id, clientRaisonSociale: contrat.client.raisonSociale, origine: 'CONTRAT_RECURRENT', contratRecurrentId: contrat.id,
    echeanceDebut: enDate(periode.debut), periodeDebut: enDate(couverte.debut), periodeFin: enDate(couverte.fin), datePrestation: enDate(prepare.datePrestation),
    dateEmission: enDate(dateEmission), dateEcheance: enDate(dateEcheance), totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc,
    createdById: auteurId, creeParType: auteurType, lignes: { create: prepare.lignesFacture }, ventilationTva: { create: prepare.ventilationTva },
  }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  await tx.echeanceFacturee.createMany({ data: prepare.lignes.map(({ echeance, contrat: ligne, prixAnnuelHt }, ordre) => ({
    contratRecurrentId: contrat.id, contratRecurrentLigneId: echeance.ligneId, factureId: creee.id, factureLigneId: creee.lignes[ordre].id,
    periodeDebut: enDate(periode.debut), periodeFin: enDate(periode.fin), dateFacturationPrevue: enDate(etat.dateAuPlusTot),
    debut: enDate(echeance.debut), fin: enDate(echeance.fin), montantBaseHt: echeance.montantBaseHt, remiseHt: echeance.remiseHt, montantHt: echeance.montantHt,
    regularisation: echeance.regularisation, quantite: ligne.quantite, unite: ligne.unite, prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix,
    prixAnnuelHt, createdById: auteurId,
  })) });
  await tx.journalFacture.create({ data: {
    factureId: creee.id, acteurId: auteurId, action: 'CREATION_BROUILLON',
    detail: `Origine CONTRAT_RECURRENT, contrat ${contrat.libelle}, échéance du ${jourFr(periode.debut)} au ${jourFr(periode.fin)}${etat.complementaire ? ', facture complémentaire' : ''}${req ? '' : ', facturation automatique'}${detailJournalLocationMateriel(contrat.locationMateriel)}`,
  } });
  return creee;
}

// --- Routes ---

const repondreRefus = (res: Response, error: unknown): boolean => {
  if (error instanceof FactureRattachementRefuse) { res.status(error.statut).json({ error: error.message }); return true; }
  if (error instanceof FactureInvalideError) { res.status(400).json({ error: error.message }); return true; }
  return false;
};
const lireJour = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const REFUS_PERIODE_INVALIDE = 'Le début de l’échéance doit être une date valide au format JJ-MM-AAAA.';

// Alertes de l'aperçu, sans refus : ce que la création ou l'émission refuserait, plus le rappel des mentions de l'option
// pour les débits « Oui » (code RAPPEL_MENTION_DEBITS, qui ne bloque rien : K-1b Q5 C). L'alerte d'escompte dit seulement si
// le texte manque, sans le rendre (l'assistante technique ne lit pas les mentions légales ; choix 2, à confirmer).
async function alertesApercu(
  tx: Prisma.TransactionClient, aCreer: { dateAuPlusTot: string; complementaire: boolean; parDateComplement: boolean }, aujourdhui: string, ecart: string | null, dejaFacturee: boolean,
) {
  const alertes: { code: string; message: string }[] = [];
  if (dejaFacturee) alertes.push({ code: 'DEJA_FACTUREE', message: REFUS_DEJA_FACTUREE });
  if (aCreer.dateAuPlusTot > aujourdhui) {
    alertes.push({ code: 'DATE_PREVUE_FUTURE', message: aCreer.parDateComplement
      ? `La facture complémentaire de cette échéance se crée à partir du ${jourFr(aCreer.dateAuPlusTot)} (premier jour facturé de ses lignes).`
      : `La facture de cette échéance se crée à partir du ${jourFr(aCreer.dateAuPlusTot)} (date de facturation prévue).` });
  }
  if (aCreer.complementaire) alertes.push({ code: 'FACTURE_COMPLEMENTAIRE', message: RAPPEL_FACTURE_COMPLEMENTAIRE });
  if (ecart) alertes.push({ code: 'CONCORDANCE', message: ecart });
  return [...alertes, ...await alertesMentionsEtDebits(tx)];
}

// Alertes des mentions légales, de l'escompte et de l'option pour les débits (aperçu d'une facture d'échéance et de la facture
// de l'engagement restant, lot K-3a-3a).
export async function alertesMentionsEtDebits(tx: Prisma.TransactionClient) {
  const alertes: { code: string; message: string }[] = [];
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { escompte: true } });
  if (!mentions) alertes.push({ code: 'MENTIONS_LEGALES_ABSENTES', message: REFUS_MENTIONS_ABSENTES });
  else if (!mentions.escompte?.trim()) alertes.push({ code: 'ESCOMPTE_ABSENT', message: REFUS_ESCOMPTE });
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { optionDebits: true } });
  if (societe?.optionDebits === null || societe?.optionDebits === undefined) alertes.push({ code: 'OPTION_DEBITS_NON_RENSEIGNEE', message: REFUS_DEBITS_NON_RENSEIGNE });
  else if (societe.optionDebits) alertes.push({ code: 'RAPPEL_MENTION_DEBITS', message: RAPPEL_MENTION_DEBITS });
  return alertes;
}

export function enregistrerRoutesFacturationEcheances(app: Express): void {
  // Aperçu : la facture que créerait la route suivante, sans rien écrire, avec le statut de l'échéance, sa facture si
  // elle est dans le périmètre du lecteur, les mentions préremplies et les alertes.
  app.get('/api/contrats-recurrents/:id/echeances/:periodeDebut/apercu-facture', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    const periodeDebut = lireJour(req.params.periodeDebut);
    if (!periodeDebut) return res.status(400).json({ error: REFUS_PERIODE_INVALIDE });
    try {
      const apercu = await transactionVerifiee(async (tx) => {
        const { contrat, aujourdhui, echeancier, periode } = await lirePeriode(tx, paramId(req), periodeDebut);
        const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } });
        // Lignes de la période sans facture vivante (toutes pour une première facture ; une facture complémentaire sinon).
        const factures = await facturesDuContrat(tx, contrat.id, req.user?.role, periode.debut);
        const etat = etatDePeriode(periode, factures, aujourdhui);
        const prepare = preparerFacture({ ...periode, lignes: etat.lignesAFacturer }, contrat.lignes, parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT, contrat.locationMateriel);
        const couverte = etat.complementaire ? joursFacturesDe(etat.lignesAFacturer) : { debut: periode.debut, fin: periode.fin };
        const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id), echeancier.finResiliation);
        return {
          aujourdhui,
          contrat: { id: contrat.id, libelle: contrat.libelle, type: contrat.type, client: { id: contrat.client.id, raisonSociale: contrat.client.raisonSociale } },
          periode: { debut: periode.debut, fin: periode.fin, dateFacturationPrevue: periode.dateFacturationPrevue },
          complementaire: etat.complementaire, dateAuPlusTot: etat.dateAuPlusTot,
          statutFacturation: etat.facturation.statut,
          facture: factureLisible(etat.vivantes[0] ?? null), factures: facturesLisibles(etat.vivantes),
          lignes: prepare.lignes.map(({ echeance, contrat: ligne, prixAnnuelHt, facture, sousLigne, mentionRegularisation }) => ({
            ligneId: echeance.ligneId, designation: facture.designation, designationContrat: ligne.designation, nature: facture.nature,
            debut: echeance.debut, fin: echeance.fin, quantite: ligne.quantite, unite: ligne.unite, prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix,
            montantBaseHt: echeance.montantBaseHt, remiseHt: echeance.remiseHt, montantHt: echeance.montantHt, tauxTva: echeance.tauxTva,
            totalTtc: facture.totalTtc, regularisation: echeance.regularisation, prixAnnuelHt, sousLigne, mentionRegularisation,
          })),
          totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc, ventilationTva: prepare.ventilationTva,
          // Rien à facturer (toutes les lignes ont une facture) : lignes vides, totaux à 0,00 €, alerte DEJA_FACTUREE (N6).
          mentions: { periodeDebut: couverte.debut, periodeFin: couverte.fin, datePrestation: prepare.datePrestation || periode.fin },
          alertes: await alertesApercu(
            tx, { dateAuPlusTot: etat.dateAuPlusTot, complementaire: etat.complementaire, parDateComplement: etat.dateAuPlusTot !== periode.dateFacturationPrevue },
            aujourdhui, ecart ? messageEcartConcordance(ecart, 'lecture') : null, etat.lignesAFacturer.length === 0,
          ),
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(decimalToNumber(apercu));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      return res.status(500).json({ error: 'Aperçu de la facture de l’échéance impossible.' });
    }
  });

  // Création du brouillon (§ 3.2.4, contrôles dans l'ordre, creerFactureEcheance), sous le verrou du contrat : le total HT
  // de l'aperçu lu par son auteur est exigé ; un changement entre l'aperçu et la création refuse la facture au lieu de la
  // changer en silence.
  app.post('/api/contrats-recurrents/:id/echeances/:periodeDebut/facture', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    const periodeDebut = lireJour(req.params.periodeDebut);
    if (!periodeDebut) return res.status(400).json({ error: REFUS_PERIODE_INVALIDE });
    try {
      // 1. Dates, comme POST /api/factures ; total HT de l'aperçu.
      const dateEmission = lireJour(req.body?.dateEmission);
      const dateEcheance = lireJour(req.body?.dateEcheance);
      if (!dateEmission || !dateEcheance) return res.status(400).json({ error: REFUS_DATES });
      if (dateEcheance < dateEmission) return res.status(400).json({ error: REFUS_ECHEANCE_AVANT_EMISSION });
      const totalHtAttendu = nombreDecimalNonNegatif(req.body?.totalHtAttendu, 10, true);
      if (totalHtAttendu === null) return res.status(400).json({ error: 'Le total HT de l’aperçu (totalHtAttendu) est requis : relisez l’aperçu de la facture de l’échéance.' });
      const facture = await transactionVerifiee(async (tx) => {
        const creee = await creerFactureEcheance(tx, paramId(req), periodeDebut, { dateEmission, dateEcheance, totalHtAttendu }, { req });
        return tx.facture.findUniqueOrThrow({ where: { id: creee.id }, include: { ...factureInclude, echeancesFacturees: { orderBy: { factureLigne: { ordre: 'asc' } } } } });
      });
      return res.status(201).json(decimalToNumber(facture));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      // Course entre deux créations : l'index unique du registre (EcheanceFacturee_ligne_periode_unique ; l'index d'une facture
      // par période est retiré par le lot CR-S3).
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: REFUS_DEJA_FACTUREE });
      return res.status(500).json({ error: 'Création de la facture de l’échéance impossible.' });
    }
  });
}

// Mentions du brouillon d'une facture d'échéance (K-1b-1, inchangé par FE-2c-1) : période couverte, date de la prestation,
// date de la facture et échéance de paiement, toutes obligatoires, contrôlées sur l'état obtenu après la modification ;
// refus d'une période hors de l'échéancier ou qui ne contient pas les jours facturés de chaque ligne (QN-1 A, lot CR-S1) ;
// avertissements sans refus : période plus courte que celle de l'échéancier (choix 10), date de la prestation différente du
// dernier jour couvert (choix 16). Appelée par PATCH /api/factures/:id/brouillon (factures/routesBrouillon.ts), sous le verrou de la
// facture, que l'émission prend aussi ; les montants, les lignes, l'échéance et le lien au contrat ne s'y modifient pas.
export const REFUS_PERIODE_INVERSEE = 'La période couverte commence au plus tard le jour où elle finit.';
export const refusDateHorsPeriode = (debut: string, fin: string) => `La date de la prestation doit tomber dans la période couverte (du ${jourFr(debut)} au ${jourFr(fin)}).`;
// QN-1 A (réponse de Nelson du 13-12-2026, « QN-1: A » ; lot « contrats récurrents, suites », CR-S1) : la période couverte
// d'une facture d'échéance reste dans celle de l'échéancier et contient les jours facturés de chaque ligne ; refus sinon
// (textes : choix par défaut, à confirmer). Ils remplacent, pour ces deux cas, le rappel permanent de C (état d'avant).
export const refusPeriodeHorsEcheancier = (debut: string, fin: string) => `La période couverte doit rester dans celle de l’échéancier (du ${jourFr(debut)} au ${jourFr(fin)}).`;
export const refusPeriodeSansLignes = (debut: string, fin: string) => `La période couverte doit contenir les jours facturés de chaque ligne (du ${jourFr(debut)} au ${jourFr(fin)}).`;
export type DatesBrouillonEcheance = Record<'periodeDebut' | 'periodeFin' | 'datePrestation' | 'dateEmission' | 'dateEcheance', string>;
export async function controlerDatesBrouillonEcheance(
  tx: Prisma.TransactionClient,
  echeances: { periodeDebut: Date; periodeFin: Date; dateFacturationPrevue: Date; debut: Date; fin: Date }[],
  apres: DatesBrouillonEcheance,
): Promise<{ code: string; message: string }[]> {
  const [echeance] = echeances;
  // Date de facturation prévue des échéances de la facture : celle de la période, ou la date au plus tôt d'une facture
  // complémentaire (C2 ; B2 du contrôle du cadrage de CR-S3).
  const prevue = jour(echeance.dateFacturationPrevue);
  if (apres.periodeDebut > apres.periodeFin) return refuser(400, REFUS_PERIODE_INVERSEE);
  const debutEcheancier = jour(echeance.periodeDebut), finEcheancier = jour(echeance.periodeFin);
  if (apres.periodeDebut < debutEcheancier || apres.periodeFin > finEcheancier) return refuser(400, refusPeriodeHorsEcheancier(debutEcheancier, finEcheancier));
  const premierJourFacture = echeances.map((e) => jour(e.debut)).reduce((a, b) => (b < a ? b : a));
  const dernierJourFacture = echeances.map((e) => jour(e.fin)).reduce((a, b) => (b > a ? b : a));
  if (apres.periodeDebut > premierJourFacture || apres.periodeFin < dernierJourFacture) return refuser(400, refusPeriodeSansLignes(premierJourFacture, dernierJourFacture));
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  if (dateEmissionEstFuture(apres.dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
  // Facture complémentaire reconnue à sa date : la date prévue d'une facture ordinaire est le premier jour de la période
  // (terme à échoir) ou son dernier (terme échu, echeancier.ts) ; une date entre les deux est la date au plus tôt d'une
  // facture complémentaire (premier jour facturé de ses lignes). Seul cas non reconnu : une facture complémentaire à terme à
  // échoir dont les lignes commencent le dernier jour de la période, refusée à la même date avec le texte ordinaire.
  const parDateComplement = prevue > debutEcheancier && prevue < finEcheancier;
  if (apres.dateEmission < prevue) return refuser(400, parDateComplement ? refusAvantDateComplement(prevue) : refusAvantDatePrevue(prevue));
  if (apres.dateEcheance < apres.dateEmission) return refuser(400, REFUS_ECHEANCE_AVANT_EMISSION);
  if (apres.datePrestation < apres.periodeDebut || apres.datePrestation > apres.periodeFin) return refuser(400, refusDateHorsPeriode(apres.periodeDebut, apres.periodeFin));
  const avertissements: { code: string; message: string }[] = [];
  // Écart permis par QN-1 A (période raccourcie, entre les jours facturés et l'échéancier) : avertissement, sans refus, sauf
  // quand la période couverte est exactement celle des jours facturés des lignes (lot CR-S3, C3 ; toute facture d'échéance).
  const surLesJoursFactures = apres.periodeDebut === premierJourFacture && apres.periodeFin === dernierJourFacture;
  if ((apres.periodeDebut !== debutEcheancier || apres.periodeFin !== finEcheancier) && !surLesJoursFactures) {
    avertissements.push({ code: 'PERIODE_ECART_ECHEANCIER', message: `La période couverte (du ${jourFr(apres.periodeDebut)} au ${jourFr(apres.periodeFin)}) est plus courte que celle de l’échéancier (du ${jourFr(debutEcheancier)} au ${jourFr(finEcheancier)}).` });
  }
  const couvert = dernierJourCouvert(echeances.map((e) => ({ fin: jour(e.fin) })));
  if (apres.datePrestation !== couvert) {
    avertissements.push({ code: 'DATE_PRESTATION_ECART', message: `La date de la prestation (${jourFr(apres.datePrestation)}) diffère du dernier jour couvert par les lignes (${jourFr(couvert)}).` });
  }
  return avertissements;
}
