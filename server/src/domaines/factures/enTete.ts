import { Prisma } from '@prisma/client';
import { dateSeuleEnJourCivil, jourCivilDeDebut } from '../../commun/dates';
import { LIBELLES_TYPE_CLIENT, TYPE_CLIENT_PARTICULIER, type TypeClient } from '../clients/metier';
import { ETATS_MEMBRES_UE, libellePays } from '../clients/pays';
import { SELECTION_FINANCEUR_LIVRAISON, SELECTION_SIGNAL_LIVRAISON, refusLivraisonLocation, signalLivraisonLocation } from './locationFinancee';
import { SITE_FACTURATION_ORDRE } from './metier';

// En-tête de la facture (lot FE-2c-1 ; cadrage FE-2c du 13-12-2026 ; réponses Q9 A, Q11 A, Q12 A, Q1 A et QC2 A de Nelson du
// 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026, « favorable sous réserves », sur le
// cadrage). Préremplissage de la période et de la date de la prestation à la création du brouillon, catégorie d'opération
// (BT-23), référence du bon de commande (BT-13) et lieu d'exécution (BG-15) copiés à l'émission, ligne « Lieu des travaux » du
// PDF. Aucun montant n'est lu ni changé. FE-2c-1b (réponses de Nelson du 13-12-2026, « Qf-3:A », « QF-1: A », « Qf-4: A »,
// « QF-4: ok » et « QB-1: B ») : catégorie choisie sur tout brouillon, ligne de la référence du bon de commande et de
// l'indemnité forfaitaire au PDF (./pdf.ts), refus d'émettre la facture d'un particulier sans date de la prestation ; les
// autres manques ne refusent rien (Q1 A : FE-2d les signalera). Lot « PDF des factures et des avoirs » : SIREN et TVA du client,
// catégorie d'opération au PDF ; lot RI-3 : adresse de livraison des biens au PDF (adresseLivraisonImprimee).

type Tx = Prisma.TransactionClient;
const enDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`);
const plusTard = (jours: string[]) => jours.reduce<string | null>((max, jour) => (max === null || jour > max ? jour : max), null);

// --- Préremplissage (point tranché confirmé : « la date ou la période se préremplit depuis l'intervention, le chantier ou
// l'échéance, et se corrige sur le brouillon ») ---
// Une proposition, corrigée sur le brouillon, jamais recalculée si l'affaire change ensuite. Choix par défaut, à confirmer
// (MC-5 et MC-12, revus après l'avis, EC-4, RF-2 a et N-18) :
// - intervention : date de la prestation = dernier jour des heures saisies (non archivées) sur l'intervention et ses suites non
//   annulées, la date réelle du travail fait (§ 220 du BOI-TVA-DECLA-30-20-20-30, « la date de la dernière intervention ») ;
//   à défaut, le plus tard des derniers jours planifiés (PlanningEvent.dateFin, stocké à minuit UTC, lu sans conversion) de
//   la même chaîne ; sinon rien ;
// - chantier terminé (TERMINE, comme le document du chantier, chantiers/document.ts) avec une date de fin : date de la
//   prestation = son dernier jour, et période de son premier à son dernier jour si le début ne tombe pas après la fin ; jours
//   lus par jourCivilDeDebut (un début d'avant #130 est un instant) ; chantier en cours : rien (sa fin est une prévision) ;
// - échéance d'un contrat récurrent : règle de K-1b (contratsRecurrents/facturation.ts), hors de ce module ;
// - contrat de maintenance et hors affaire : rien.
export type DatesPreremplies = { periodeDebut: Date | null; periodeFin: Date | null; datePrestation: Date | null };
const AUCUNE_DATE: DatesPreremplies = { periodeDebut: null, periodeFin: null, datePrestation: null };

// L'intervention et ses suites non annulées (le lien d'une suite est figé et ne boucle pas : garde en base), comme la
// facture au temps passé (./tempsPasse.ts) ; l'intervention elle-même n'est pas annulée (refuserOrigineAnnulee la refuse).
async function chaineFacturable(tx: Tx, interventionId: string): Promise<string[]> {
  const suites = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    WITH RECURSIVE chaine AS (
      SELECT "id", "statut" FROM "Intervention" WHERE "interventionInitialeId" = ${interventionId}
      UNION
      SELECT i."id", i."statut" FROM "Intervention" i JOIN chaine c ON i."interventionInitialeId" = c."id"
    )
    SELECT "id" FROM chaine WHERE "statut" <> 'ANNULEE' ORDER BY "id"`);
  return [interventionId, ...suites.map((suite) => suite.id)];
}

export async function datesPreremplies(
  tx: Tx,
  origine: { origine: string; interventionId: string | null; chantierId: string | null },
  fuseauHoraire: string,
): Promise<DatesPreremplies> {
  if (origine.origine === 'INTERVENTION' && origine.interventionId) {
    const chaine = await chaineFacturable(tx, origine.interventionId);
    const heures = await tx.coutInterventionHeure.findMany({ where: { interventionId: { in: chaine }, archivedAt: null }, select: { date: true } });
    const parHeures = plusTard(heures.map((heure) => jourCivilDeDebut(heure.date, fuseauHoraire)));
    if (parHeures) return { ...AUCUNE_DATE, datePrestation: enDate(parHeures) };
    const planning = await tx.planningEvent.findMany({ where: { interventionId: { in: chaine } }, select: { dateFin: true } });
    const parPlanning = plusTard(planning.map((evenement) => dateSeuleEnJourCivil(evenement.dateFin)));
    return parPlanning ? { ...AUCUNE_DATE, datePrestation: enDate(parPlanning) } : AUCUNE_DATE;
  }
  if (origine.origine === 'CHANTIER' && origine.chantierId) {
    const chantier = await tx.chantier.findUnique({ where: { id: origine.chantierId }, select: { statut: true, dateDebut: true, dateFin: true } });
    if (!chantier || chantier.statut !== 'TERMINE' || !chantier.dateFin) return AUCUNE_DATE;
    const debut = jourCivilDeDebut(chantier.dateDebut, fuseauHoraire);
    const fin = jourCivilDeDebut(chantier.dateFin, fuseauHoraire);
    // Aucune route ne garde aujourd'hui début ≤ fin sur un chantier : sans période, la date seule (Facture_periode_check).
    return debut <= fin ? { periodeDebut: enDate(debut), periodeFin: enDate(fin), datePrestation: enDate(fin) } : { ...AUCUNE_DATE, datePrestation: enDate(fin) };
  }
  return AUCUNE_DATE;
}

// --- Catégorie d'opération (BT-23) ---
// Réponse de Nelson du 13-12-2026, « Qf-3:A » ; option A du message de questions : « la déduction devient une simple
// proposition, et l'on peut choisir B, S ou M sur tout brouillon » (remplace Q9 A et MC-2 sur ce point ; réserve RF-1 de
// l'avis : des pièces posées ou un équipement loué sont des prestations de services). Proposition, d'après la
// correspondance de la fiche, à valider par le cabinet (Q-05) : toutes les lignes PRESTATION → S, toutes ARTICLE → B. Sur un
// brouillon, la colonne porte le choix, admis sur tout brouillon (PATCH …/brouillon) ; la proposition n'est ni stockée ni
// renvoyée (MC-13, choix par défaut, à confirmer). À l'émission : le choix s'il existe, sinon la proposition ; sans l'un ni
// l'autre (natures mêlées sans choix, ou aucune ligne), l'émission est refusée avant le numéro, pour tout client (lot RI-2/C,
// réserve RI-2/C de l'avis de l'expert-comptable sur #906 ; réponse de Nelson du 15-12-2026, carte « Refus toujours actif » ;
// ./controleFactureElectronique.ts). La catégorie ne pèse sur aucun montant ni aucune écriture.
export const CATEGORIES_OPERATION = ['B', 'S', 'M'] as const;
export type CategorieOperation = typeof CATEGORIES_OPERATION[number];
export const LIBELLES_CATEGORIE: Record<CategorieOperation, string> = {
  B: 'Livraison de biens',
  S: 'Prestation de services',
  M: 'Livraison de biens et prestation de services',
};
export function categorieDeduite(natures: string[]): 'B' | 'S' | null {
  if (!natures.length) return null;
  if (natures.every((nature) => nature === 'PRESTATION')) return 'S';
  if (natures.every((nature) => nature === 'ARTICLE')) return 'B';
  return null;
}
export function categorieALEmission(natures: string[], choix: string | null): string | null {
  return choix ?? categorieDeduite(natures);
}

// --- Saisie du brouillon : référence du bon de commande et catégorie ---
// Référence (BT-13) : texte rogné, 1 à 100 caractères (borne technique et non valeur de la norme, MC-3 ; l'avis, EC-7, la
// juge licite, 50 conseillés en B2G), sans caractère de contrôle ni de mise en forme invisible, comme un motif ; chaîne
// vide → effacée. Libellé de la norme, « Référence du bon de commande » (avis, N-3 ; choix d'affichage, à confirmer).
export const REFERENCE_ACHAT_MAX = 100;
export type Lecture<T> = { ok: true; valeur: T } | { ok: false; erreur: string };
export function lireReferenceAchat(valeur: unknown): Lecture<string | null> {
  if (valeur === null) return { ok: true, valeur: null };
  if (typeof valeur !== 'string') return { ok: false, erreur: 'La référence du bon de commande doit être un texte.' };
  const texte = valeur.trim();
  if (!texte) return { ok: true, valeur: null };
  if ([...texte].length > REFERENCE_ACHAT_MAX) return { ok: false, erreur: `La référence du bon de commande compte au plus ${REFERENCE_ACHAT_MAX} caractères.` };
  if (/[\p{Cc}\p{Cf}]/u.test(texte)) return { ok: false, erreur: 'La référence du bon de commande ne doit pas contenir de caractère de contrôle.' };
  return { ok: true, valeur: texte };
}
export function lireCategorie(valeur: unknown): Lecture<CategorieOperation | null> {
  if (valeur === null) return { ok: true, valeur: null };
  if (typeof valeur === 'string' && (CATEGORIES_OPERATION as readonly string[]).includes(valeur)) return { ok: true, valeur: valeur as CategorieOperation };
  return { ok: false, erreur: 'La catégorie d’opération est B (livraison de biens), S (prestation de services) ou M (les deux).' };
}

// --- Lieu d'exécution (Q11 A ; QC2 A et NC-3 pour un particulier ; imprimé aussi comme adresse de livraison des biens, lot RI-3) ---
// Copié à l'émission, sous les verrous de l'émission (l'intervention, le contrat ou l'affaire sont lus FOR SHARE par
// refuserOrigineAnnulee ; le site l'est ici) :
// - site de l'affaire (Intervention.siteId, ContratMaintenance.siteId ; pour une facture d'échéance, site du contrat de
//   maintenance rattaché au contrat récurrent, lot QL-1) différent du site de facturation retenu par exigerIdentiteClient :
//   copie structurée, pour tout client (Q11 A) ;
// - client particulier (copie clientTypeClient) : copie structurée du site de l'affaire même s'il est le site de facturation,
//   et texte de l'adresse du chantier pour l'origine CHANTIER (lecture retenue de QC2 A, MC-6, à confirmer ; confirmée comme
//   choix par défaut par l'avis, EC-3) ;
// - facture hors affaire liée à une location financée (lot K-6d-1 ; réserve R-K6-3 de l'expert-comptable, issue #1049) : site
//   de livraison de la location, chez le locataire, copie structurée ; lecture retenue de Q11 A, à confirmer : le texte de
//   l'option (« ni hors affaire ») vise une facture hors affaire sans objet qui porte un site, ce que le lien apporte ici ;
// - sinon (aucun site, hors affaire sans location liée, contrat récurrent sans contrat de maintenance rattaché, chantier d'un
//   client qui n'est pas particulier) : rien. Le lieu ne se saisit pas sur le brouillon (QF-2, réponse « A » de Nelson du
//   13-12-2026) : celui d'une location se renseigne sur la location.
// Facture d'échéance (lot QL-1 ; carte QL-1 du 13-12-2026, option « Rappel et site du contrat » choisie par Nelson le
// 14-12-2026, dont le texte, rédigé par Claude Code d'après l'avis de l'expert-comptable sur #884, dit « Échéance d'un contrat
// de maintenance : lieu tiré de son site ») : le site de l'affaire est celui du contrat de maintenance rattaché au contrat
// récurrent (ContratMaintenance.contratRecurrentId, au plus un), quel que soit le type du contrat récurrent, un abonnement avec
// visites portant ses visites par le contrat de maintenance rattaché (NK-01 et NK-02 du 28-11-2026), et quel que soit le
// statut de ce contrat de maintenance ; celui qui est rattaché au moment de l'émission (lecture retenue, choix par défaut, à
// confirmer). Même règle que l'origine CONTRAT, pour tout client (choix par défaut, à confirmer). Le contrat récurrent est lu
// FOR SHARE par refuserOrigineAnnulee, ce qui sérialise l'émission avec le rattachement et le détachement (FOR UPDATE), et avec la saisie et la correction du site du contrat de maintenance rattaché (lot V-2, contrats/siteRenseigne.ts).
export const CHAMPS_LIEU_EXECUTION = [
  'lieuExecutionAdresse', 'lieuExecutionComplementAdresse', 'lieuExecutionCodePostal', 'lieuExecutionVille', 'lieuExecutionCodePays',
  'lieuExecutionTexte',
] as const;
export type CopiesLieuExecution = Record<typeof CHAMPS_LIEU_EXECUTION[number], string | null>;
const AUCUN_LIEU: CopiesLieuExecution = {
  lieuExecutionAdresse: null, lieuExecutionComplementAdresse: null, lieuExecutionCodePostal: null, lieuExecutionVille: null,
  lieuExecutionCodePays: null, lieuExecutionTexte: null,
};
type SiteLieu = { id: string; adresse: string; complementAdresse: string | null; codePostal: string; ville: string; codePays: string };

// Décision du lieu, fonction pure commune à la copie de l'émission (copiesLieuExecution) et au signal du brouillon
// (signalLieuTravaux) : une seule règle (cadrage FE-2d-1, § 2.4). `siteAffaireId` est le site de l'intervention ou du contrat
// de maintenance (rattaché au contrat récurrent pour une facture d'échéance), `adresseChantier` l'adresse du chantier (lue pour un particulier seulement), `siteFacturationId` le site
// de facturation retenu par exigerIdentiteClient (inconnu sur un brouillon : sans effet pour un particulier).
const ORIGINES_SITE_AFFAIRE = ['INTERVENTION', 'CONTRAT', 'CONTRAT_RECURRENT', 'HORS_AFFAIRE'];
type SourceLieu = { origine: string; particulier: boolean; siteAffaireId: string | null; adresseChantier: string | null; siteFacturationId: string | null };
export type DecisionLieu = { type: 'SITE'; siteId: string } | { type: 'TEXTE'; texte: string } | { type: 'AUCUN' };
export function decisionLieu(source: SourceLieu): DecisionLieu {
  if (source.origine === 'CHANTIER') {
    const texte = source.particulier ? source.adresseChantier?.trim() || null : null;
    return texte ? { type: 'TEXTE', texte } : { type: 'AUCUN' };
  }
  if (!ORIGINES_SITE_AFFAIRE.includes(source.origine)) return { type: 'AUCUN' };
  const siteId = source.siteAffaireId;
  if (!siteId || (siteId === source.siteFacturationId && !source.particulier)) return { type: 'AUCUN' };
  return { type: 'SITE', siteId };
}

export async function copiesLieuExecution(
  tx: Tx,
  facture: { origine: string; interventionId: string | null; contratMaintenanceId: string | null; chantierId: string | null; contratRecurrentId: string | null; locationFinanceeId: string | null },
  identiteClient: { siteFacturation: { id: string }; identiteFiscale: { typeClient: string | null } },
): Promise<CopiesLieuExecution> {
  const particulier = identiteClient.identiteFiscale.typeClient === TYPE_CLIENT_PARTICULIER;
  let siteAffaireId: string | null = null;
  let adresseChantier: string | null = null;
  if (facture.origine === 'INTERVENTION' && facture.interventionId) {
    siteAffaireId = (await tx.intervention.findUnique({ where: { id: facture.interventionId }, select: { siteId: true } }))?.siteId ?? null;
  } else if (facture.origine === 'CONTRAT' && facture.contratMaintenanceId) {
    siteAffaireId = (await tx.contratMaintenance.findUnique({ where: { id: facture.contratMaintenanceId }, select: { siteId: true } }))?.siteId ?? null;
  } else if (facture.origine === 'CONTRAT_RECURRENT' && facture.contratRecurrentId) {
    siteAffaireId = (await tx.contratMaintenance.findUnique({ where: { contratRecurrentId: facture.contratRecurrentId }, select: { siteId: true } }))?.siteId ?? null;
  } else if (facture.origine === 'HORS_AFFAIRE' && facture.locationFinanceeId) {
    // Location lue FOR SHARE par refuserOrigineAnnulee (./metier.ts) : sa correction de site attend la fin de l'émission.
    siteAffaireId = (await tx.contratRecurrent.findUnique({ where: { id: facture.locationFinanceeId }, select: { siteLivraisonId: true } }))?.siteLivraisonId ?? null;
  } else if (facture.origine === 'CHANTIER' && facture.chantierId && particulier) {
    adresseChantier = (await tx.chantier.findUnique({ where: { id: facture.chantierId }, select: { adresse: true } }))?.adresse ?? null;
  }
  const decision = decisionLieu({ origine: facture.origine, particulier, siteAffaireId, adresseChantier, siteFacturationId: identiteClient.siteFacturation.id });
  if (decision.type === 'AUCUN') return AUCUN_LIEU;
  if (decision.type === 'TEXTE') return { ...AUCUN_LIEU, lieuExecutionTexte: decision.texte };
  const [site] = await tx.$queryRaw<SiteLieu[]>(Prisma.sql`
    SELECT "id", "adresse", "complementAdresse", "codePostal", "ville", "codePays" FROM "ClientSite" WHERE "id" = ${decision.siteId} FOR SHARE`);
  if (!site) return AUCUN_LIEU;
  return {
    ...AUCUN_LIEU,
    lieuExecutionAdresse: site.adresse,
    lieuExecutionComplementAdresse: site.complementAdresse,
    lieuExecutionCodePostal: site.codePostal,
    lieuExecutionVille: site.ville,
    lieuExecutionCodePays: site.codePays,
  };
}

// --- Signal du lieu des travaux (FE-2d-1 ; QF-2, réponse « A » de Nelson du 13-12-2026 à l'option « la société renseigne
// toujours le site ou l'adresse, puis FE-2d le signale » ; aucun champ « Lieu des travaux » sur le brouillon) ---
// Non bloquant. Brouillon d'un client particulier (type de la fiche, que l'émission copiera) :
// - origine intervention, contrat de maintenance, chantier ou échéance d'un contrat récurrent (ORIGINES_LIEU_IMPRIME) dont
//   l'émission ne copierait aucun lieu (decisionLieu) : texte selon la cause. Échéance (lot QL-1, option « Rappel et site du
//   contrat » de la carte QL-1, choisie par Nelson le 14-12-2026) : contrat récurrent de type MAINTENANCE sans contrat de
//   maintenance rattaché, ou contrat de maintenance rattaché (tout type) sans site ; un abonnement sans contrat de maintenance
//   rattaché n'a ni lieu ni signal (même option : « Abonnement : procédure écrite ») ;
// - origine hors affaire (même option : « Hors affaire : rappel non bloquant sur le brouillon ») : rappel, toujours, Iris ne
//   connaissant aucun lieu pour cette origine (le lieu n'est dû que s'il diffère de l'adresse du client).
// Chaque texte dit le remède : le site d'une intervention ou d'un contrat de maintenance sans site se renseigne après coup
// (lot QL-2, « Renseigner le site » : POST /api/interventions/:id/site, POST /api/contrats-maintenance/:id/site), l'adresse
// du chantier se corrige (PATCH /api/chantiers/:id), un contrat de maintenance se rattache au contrat récurrent
// (POST /api/contrats-recurrents/:id/rattachement). Textes : rappel repris de l'avis de l'expert-comptable sur #884 (option B
// de QL-1), apostrophes typographiques ; textes de l'intervention et du contrat de maintenance repris de l'avis sur #884
// (N-28), complétés du remède par le lot QL-2 ; ceux de l'échéance sur ce modèle ; choix par défaut, à confirmer.
const SUITE_SANS_LIEU = 'la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
export const SIGNAL_LIEU_TRAVAUX = {
  INTERVENTION: `Lieu des travaux absent : l’intervention n’a pas de site ; renseignez-le sur l’intervention (« Renseigner le site »), sinon ${SUITE_SANS_LIEU}`,
  CONTRAT: `Lieu des travaux absent : le contrat de maintenance n’a pas de site ; renseignez-le sur le contrat (« Renseigner le site »), sinon ${SUITE_SANS_LIEU}`,
  CHANTIER: 'Lieu des travaux absent : renseignez l’adresse du chantier avant d’émettre.',
  ECHEANCE_SANS_CONTRAT_MAINTENANCE: `Lieu des travaux absent : aucun contrat de maintenance n’est rattaché au contrat récurrent (rattachez celui des visites) ; ${SUITE_SANS_LIEU}`,
  ECHEANCE_SANS_SITE: `Lieu des travaux absent : le contrat de maintenance rattaché au contrat récurrent n’a pas de site ; renseignez-le sur le contrat de maintenance (« Renseigner le site ») ou rattachez un contrat de maintenance qui en a un, sinon ${SUITE_SANS_LIEU}`,
  HORS_AFFAIRE: 'Si cette facture porte des travaux exécutés ailleurs qu’à l’adresse du client, facturez-les depuis l’intervention, le contrat de maintenance ou le chantier qui porte ce lieu.',
} as const;
const TYPE_CONTRAT_RECURRENT_MAINTENANCE = 'MAINTENANCE';
export type BrouillonLieu = {
  statut: string; origine: string; client?: { typeClient: string | null } | null;
  intervention?: { siteId: string | null } | null; contratMaintenance?: { siteId: string | null } | null; chantier?: { adresse: string | null } | null;
  contratRecurrent?: { type: string; contratMaintenance: { siteId: string | null } | null } | null;
};
export function signalLieuTravaux(piece: BrouillonLieu): string | null {
  if (piece.statut !== 'BROUILLON' || piece.client?.typeClient !== TYPE_CLIENT_PARTICULIER) return null;
  if (piece.origine === 'HORS_AFFAIRE') return SIGNAL_LIEU_TRAVAUX.HORS_AFFAIRE;
  if (!ORIGINES_LIEU_IMPRIME.includes(piece.origine)) return null;
  if (piece.origine === 'CONTRAT_RECURRENT') {
    const maintenance = piece.contratRecurrent?.contratMaintenance ?? null;
    if (!maintenance) return piece.contratRecurrent?.type === TYPE_CONTRAT_RECURRENT_MAINTENANCE ? SIGNAL_LIEU_TRAVAUX.ECHEANCE_SANS_CONTRAT_MAINTENANCE : null;
    const decision = decisionLieu({ origine: piece.origine, particulier: true, siteAffaireId: maintenance.siteId, adresseChantier: null, siteFacturationId: null });
    return decision.type === 'AUCUN' ? SIGNAL_LIEU_TRAVAUX.ECHEANCE_SANS_SITE : null;
  }
  const siteAffaireId = piece.origine === 'INTERVENTION' ? piece.intervention?.siteId ?? null : piece.origine === 'CONTRAT' ? piece.contratMaintenance?.siteId ?? null : null;
  const decision = decisionLieu({ origine: piece.origine, particulier: true, siteAffaireId, adresseChantier: piece.chantier?.adresse ?? null, siteFacturationId: null });
  return decision.type === 'AUCUN' ? SIGNAL_LIEU_TRAVAUX[piece.origine as 'INTERVENTION' | 'CONTRAT' | 'CHANTIER'] : null;
}
// --- Signal du type de client et du pays (lot FE-2d-2 ; réponse « je valide tous les A » de Nelson du 13-12-2026 à FE-2a-2,
// option A de Q1 : le pays de l'acheteur est celui du site de facturation, « avec un signal de cohérence entre le type de
// client et le pays (par exemple un client « B2B France » facturé en Belgique), ajouté plus tard (FE-2d) » ; lecture retenue,
// à corriger par Nelson si besoin) ---
// Non bloquant, sur un brouillon seulement (une pièce émise porte ses copies figées). Site : celui de SITE_FACTURATION_ORDRE, que
// copie l'émission. Limité aux trois types « B2B », dont le nom porte le territoire ; la France s'entend du code FR seul (un site
// en outre-mer ou à Monaco déclenche le signal d'un « B2B France », qui n'est qu'un rappel) ; libellés français du type et du
// pays (choix par défaut 6 du cadrage, à confirmer). Aucun signal sans site de facturation : l'émission refuse déjà.
const INCOHERENCE_TYPE_PAYS: Partial<Record<TypeClient, (codePays: string) => boolean>> = {
  B2B_FRANCE: (code) => code !== 'FR',
  B2B_UE: (code) => code === 'FR' || !ETATS_MEMBRES_UE.includes(code),
  B2B_HORS_UE: (code) => ETATS_MEMBRES_UE.includes(code),
};
export function signalTypePays(typeClient: string | null | undefined, codePays: string | null | undefined): string | null {
  const incoherent = typeClient ? INCOHERENCE_TYPE_PAYS[typeClient as TypeClient] : undefined;
  if (!incoherent || !codePays || !incoherent(codePays)) return null;
  return `Type de client « ${LIBELLES_TYPE_CLIENT[typeClient as TypeClient]} » et pays du site de facturation « ${libellePays(codePays) ?? codePays} » incohérents : vérifiez la fiche client avant d’émettre.`;
}

// Lecture propre à la liste des factures (sans élargir factureInclude) : ce qu'il faut aux deux signaux du brouillon.
export const SELECTION_SIGNAUX = {
  id: true, statut: true, origine: true, type: true,
  client: { select: { typeClient: true, sites: { orderBy: SITE_FACTURATION_ORDRE, take: 1, select: { codePays: true } }, ...SELECTION_FINANCEUR_LIVRAISON } },
  intervention: { select: { siteId: true } }, contratMaintenance: { select: { siteId: true } }, chantier: { select: { adresse: true } },
  contratRecurrent: { select: { type: true, locationMateriel: true, contratMaintenance: { select: { siteId: true } } } },
  // Lot K-6d-1 : rappel de l'adresse de livraison d'une facture au financeur (./locationFinancee.ts).
  ...SELECTION_SIGNAL_LIVRAISON,
} as const;
// Ajoute `signalLieuTravaux` (FE-2d-1) et `signalTypePays` (FE-2d-2), texte ou null, à chaque pièce de la liste, en une
// lecture pour tous ses brouillons.
// Depuis K-6d-1, `signalLivraison` (./locationFinancee.ts) : adresse de livraison d'une facture hors affaire au financeur.
// Depuis K-6c, `categorieImposee` : « S » pour un brouillon de facture d'une location de matériel en propre, dont B et M sont
// refusées (contratsRecurrents/locationMateriel.ts) ; ni proposition ni rappel, l'écran n'offre que S et la proposition.
// Depuis le lot du refus sans site (CE-1055-1), `refusLivraison` : le refus que l'émission opposerait à ce brouillon
// (./locationFinancee.ts, refusLivraisonLocation), texte ou null ; l'écran l'affiche au lieu de demander de confirmer.
export async function avecSignaux<F extends { id: string; statut: string }>(tx: Tx, factures: F[]): Promise<Array<F & { signalLieuTravaux: string | null; signalTypePays: string | null; signalLivraison: string | null; refusLivraison: string | null; categorieImposee: string | null }>> {
  const ids = factures.filter((f) => f.statut === 'BROUILLON').map((f) => f.id);
  const lus = ids.length ? await tx.facture.findMany({ where: { id: { in: ids } }, select: SELECTION_SIGNAUX }) : [];
  const signaux = new Map(lus.map((piece) => [piece.id, {
    signalLieuTravaux: signalLieuTravaux(piece),
    signalTypePays: piece.statut === 'BROUILLON' ? signalTypePays(piece.client?.typeClient, piece.client?.sites[0]?.codePays) : null,
    signalLivraison: signalLivraisonLocation(piece, livraisonDeBiensPossible(piece.lignes.map((l) => l.nature), piece.categorieOperation)),
    refusLivraison: refusLivraisonLocation(piece, estLivraisonDeBiens(categorieALEmission(piece.lignes.map((l) => l.nature), piece.categorieOperation))),
    categorieImposee: piece.type === 'FACTURE' && piece.contratRecurrent?.locationMateriel ? 'S' : null,
  }]));
  return factures.map((f) => ({
    ...f, signalLieuTravaux: signaux.get(f.id)?.signalLieuTravaux ?? null, signalTypePays: signaux.get(f.id)?.signalTypePays ?? null,
    signalLivraison: signaux.get(f.id)?.signalLivraison ?? null, refusLivraison: signaux.get(f.id)?.refusLivraison ?? null,
    categorieImposee: signaux.get(f.id)?.categorieImposee ?? null,
  }));
}

// Ligne imprimée (QC2 A, NC-3 ; libellé MC-7, choix d'affichage, à confirmer, confirmé comme choix par défaut par l'avis) :
// pour une pièce d'un particulier (copie clientTypeClient) dont l'origine est une intervention, un contrat de maintenance, un
// chantier ou, depuis le lot QL-1, l'échéance d'un contrat récurrent (lieu copié du contrat de maintenance rattaché),
// « Lieu des travaux : » suivi de l'adresse copiée sur une ligne (adresse, complément, code postal et ville,
// pays sauf la France, comme l'adresse du client) ou du texte du chantier. Rien pour un autre client au titre de cette ligne
// (Q12 A), ni sans lieu copié (signalé sur le brouillon depuis FE-2d-1 : signalLieuTravaux, plus haut) ; le même lieu peut
// s'imprimer aussi comme adresse de livraison des biens, pour tout client (lot RI-3 : adresseLivraisonImprimee, plus bas).
// Un avoir recopie l'origine, le type du client et le lieu : il imprime la même ligne.
const ORIGINES_LIEU_IMPRIME = ['INTERVENTION', 'CONTRAT', 'CHANTIER', 'CONTRAT_RECURRENT'];
const CODE_PAYS_FRANCE = 'FR';
type PieceLieu = Partial<CopiesLieuExecution> & { origine?: string | null; clientTypeClient?: string | null };
// Lieu copié mis en forme sur une ligne, commun à « Lieu des travaux » et à « Adresse de livraison » (même texte).
function lieuCopieImprime(piece: Partial<CopiesLieuExecution>): string | null {
  if (piece.lieuExecutionAdresse) {
    const pays = piece.lieuExecutionCodePays && piece.lieuExecutionCodePays !== CODE_PAYS_FRANCE ? libellePays(piece.lieuExecutionCodePays) : null;
    return [piece.lieuExecutionAdresse, piece.lieuExecutionComplementAdresse, `${piece.lieuExecutionCodePostal ?? ''} ${piece.lieuExecutionVille ?? ''}`.trim(), pays]
      .filter(Boolean).join(', ');
  }
  if (piece.lieuExecutionTexte) return piece.lieuExecutionTexte.split(/\s*\r?\n\s*/).filter(Boolean).join(', ') || null;
  return null;
}
export function lieuDesTravauxImprime(piece: PieceLieu): string[] {
  if (piece.clientTypeClient !== TYPE_CLIENT_PARTICULIER || !ORIGINES_LIEU_IMPRIME.includes(piece.origine ?? '')) return [];
  const lieu = lieuCopieImprime(piece);
  return lieu ? [`Lieu des travaux : ${lieu}`] : [];
}

// --- Adresse de livraison des biens (lot RI-3) ---
// Réserve RI-3 de l'avis de l'expert-comptable sur #904 (commentaire 7718234162 : « imprimer « Adresse de livraison : … » sur
// une pièce B ou M qui porte un lieu copié » ; mention de la FAQ DGFiP Q 3.4, « le cas échéant ») ; carte du 15-12-2026
// « Imprimer l'adresse de livraison des biens quand elle diffère de celle de facturation ? », réponse de Nelson « Oui, dans
// un petit lot suivant » : exception à Q12 A de FE-2. Réponse de l'expert à Q-24 (#809, § 2.4) : le site d'une prestation de
// services n'est pas une adresse de livraison, d'où la seule catégorie B ou M. Règle fiscale gardée dans le code (règle
// permanente 1). Depuis les seules copies figées de la pièce, un avoir recopiant celles de sa facture d'origine :
// - catégorie d'opération copiée B ou M ; sans catégorie, rien (choix par défaut C5, sans objet depuis le lot RI-2/C, qui
//   refuse d'émettre une facture sans catégorie ; seul l'avoir d'une pièce émise avant ce lot peut encore en manquer) ;
// - lieu copié (BG-15, Q11 A) : celui d'un client autre qu'un particulier n'est copié que si le site de l'affaire n'est pas
//   le site de facturation (decisionLieu) ; celui d'un particulier l'est toujours (QC2 A), d'où la comparaison ci-dessous ;
// - lieu structuré différent de l'adresse du site de facturation copiée (clientSite*), champ à champ, casse comprise, espaces
//   de bord ignorés, absent égal à vide (choix par défaut C7, à confirmer) ; un lieu en texte (chantier d'un particulier) ne
//   se compare pas à une adresse structurée : il s'imprime (choix par défaut C6, à confirmer).
// Même mise en forme que « Lieu des travaux » ; pour un particulier, les deux lignes portent alors la même adresse, chacune
// pour sa mention (NC-3, FAQ Q 3.4 ; choix d'affichage par défaut C1, à confirmer). Une même donnée a ainsi trois noms :
// lieuExecution* dans la base, livraison.lieu (BG-15) dans le modèle canonique, et ces deux libellés du PDF.
const CATEGORIES_LIVRAISON_BIENS = ['B', 'M'];
export const estLivraisonDeBiens = (categorie: string | null) => CATEGORIES_LIVRAISON_BIENS.includes(categorie ?? '');
// Rappel de l'adresse de livraison d'une facture au financeur (lot K-6d-2 ; point 3 de la réserve R-1055-1 de l'avis de
// l'expert-comptable sur #1055) : catégorie B ou M à l'émission, ou, sans catégorie choisie ni déduite (natures mêlées, dont
// l'émission reste refusée tant que la catégorie n'est pas choisie : lot RI-2/C), dès qu'une ligne d'article existe ; le rappel
// paraît ainsi avant le choix de la catégorie, et non juste avant l'émission. Une catégorie S choisie l'écarte.
export function livraisonDeBiensPossible(natures: string[], choix: string | null): boolean {
  const categorie = categorieALEmission(natures, choix);
  return categorie === null ? natures.includes('ARTICLE') : estLivraisonDeBiens(categorie);
}
const CHAMPS_LIEU_ET_SITE_FACTURATION = [
  ['lieuExecutionAdresse', 'clientSiteAdresse'], ['lieuExecutionComplementAdresse', 'clientSiteComplementAdresse'],
  ['lieuExecutionCodePostal', 'clientSiteCodePostal'], ['lieuExecutionVille', 'clientSiteVille'], ['lieuExecutionCodePays', 'clientSiteCodePays'],
] as const;
type SiteFacturationCopie = { clientSiteAdresse?: string | null; clientSiteComplementAdresse?: string | null; clientSiteCodePostal?: string | null; clientSiteVille?: string | null; clientSiteCodePays?: string | null };
type PieceLivraison = Partial<CopiesLieuExecution> & SiteFacturationCopie & { categorieOperation?: string | null };
export function adresseLivraisonImprimee(piece: PieceLivraison): string[] {
  if (!CATEGORIES_LIVRAISON_BIENS.includes(piece.categorieOperation ?? '')) return [];
  if (piece.lieuExecutionAdresse && CHAMPS_LIEU_ET_SITE_FACTURATION.every(([lieu, site]) => (piece[lieu] ?? '').trim() === (piece[site] ?? '').trim())) return [];
  const lieu = lieuCopieImprime(piece);
  return lieu ? [`Adresse de livraison : ${lieu}`] : [];
}

// --- Date de la prestation d'une facture d'un particulier (réponses de Nelson du 13-12-2026) ---
// « Qf-4: A » (option A : « refuser l'émission sans date de la prestation »), « QF-4: ok » sur trois lectures (une période
// seule ne remplace pas la date, MC-16 ; le refus vise les factures d'intervention, de contrat de maintenance et de chantier,
// MC-18 ; il s'applique sans réglage à activer, par exception à Q1 A du 06-12-2026) et « QB-1: B » (option B : « le refus
// s'étend à toute facture hors affaire d'un particulier »). Règle fiscale gardée dans le code (règle permanente 1) : la date
// des travaux est une mention obligatoire de la note d'un particulier. Le type du client est celui que l'émission copie,
// lu sous verrou par exigerIdentiteClient. La facture d'échéance d'un contrat récurrent n'est pas visée : sa date est déjà
// exigée sur son brouillon (K-1b). Un avoir naît émis et recopie la date de sa facture : aucun refus. Place et message
// (MC-21, choix par défaut, à confirmer) : juste après exigerIdentiteClient, avant les écritures et le numéro ; une erreur
// annule la transaction, aucun numéro n'est consommé et le brouillon reste tel quel. Depuis FE-2c-2, l'écran saisit la date
// dans le panneau « En-tête de la facture » (PATCH …/brouillon) : l'écart d'écran de MC-19 est levé. Le contrôle avant le
// numéro de FE-2d reprendra ce refus sans le dupliquer.
export const ORIGINES_DATE_PRESTATION_EXIGEE = ['INTERVENTION', 'CONTRAT', 'CHANTIER', 'HORS_AFFAIRE'];
export const REFUS_DATE_PRESTATION_PARTICULIER = 'La facture d’un client particulier doit porter la date de la prestation : renseignez-la sur le brouillon avant de l’émettre.';
export class DatePrestationManquanteError extends Error {
  constructor() { super(REFUS_DATE_PRESTATION_PARTICULIER); this.name = 'DatePrestationManquanteError'; }
}
export function exigerDatePrestation(facture: { origine: string; datePrestation: Date | null }, typeClient: string | null): void {
  if (typeClient === TYPE_CLIENT_PARTICULIER && ORIGINES_DATE_PRESTATION_EXIGEE.includes(facture.origine) && !facture.datePrestation) {
    throw new DatePrestationManquanteError();
  }
}

// --- Référence du bon de commande et indemnité forfaitaire au PDF (« QF-1: A » ; option A : « les deux, quand elles sont
// remplies ; l'indemnité, sauf sur la facture d'un particulier ») ---
// Référence : pour tout client, « Référence du bon de commande : … » (libellé de la norme, MC-11), en tête du groupe
// « période, date de la prestation, lieu des travaux » (MC-15) ; un avoir la recopie et l'imprime aussi (choix d'affichage
// par défaut, à confirmer). Indemnité : le texte figé de la version des mentions légales de la pièce, tel quel, sauf pour un
// particulier (copie clientTypeClient) ; une copie nulle, d'une pièce émise avant FE-2a-2, vaut professionnel (MC-17) ; un
// avoir l'imprime comme une facture (MC-14) ; dans le bloc des mentions, en dernier, sous le libellé de l'écran des mentions
// (MC-20). Choix par défaut, à confirmer.
export function referenceAchatImprimee(piece: { referenceAchat?: string | null }): string[] {
  return piece.referenceAchat ? [`Référence du bon de commande : ${piece.referenceAchat}`] : [];
}
// Identité du client et catégorie d'opération imprimées (lot « PDF des factures et des avoirs » ; réserves RI-1 et RI-2 de l'avis
// de l'expert-comptable sur #888, commentaire 7693416142 : « imprimer la TVA intracommunautaire du client copiée à l'émission,
// quand elle existe » ; « « SIREN du client : … » dès qu'un SIREN est copié, et la catégorie en toutes lettres » ; exception à
// Q12 A de FE-2 décidée par Nelson le 15-12-2026, « Oui aux deux »). Depuis les seules copies figées à l'émission (FE-2a-2 ; un avoir les recopie de sa facture
// d'origine) : rien pour une pièce émise avant elles (règle 4). SIREN et TVA dans le bloc « Client », sous l'adresse ; la
// catégorie en tête du bloc des mentions, sous le libellé de l'écran (« Catégorie d’opération »). Choix d'affichage par défaut,
// à confirmer.
export function identiteClientImprimee(piece: { clientSiren?: string | null; clientTvaIntra?: string | null }): string[] {
  return [
    ...(piece.clientSiren ? [`SIREN du client : ${piece.clientSiren}`] : []),
    ...(piece.clientTvaIntra ? [`Numéro de TVA intracommunautaire du client : ${piece.clientTvaIntra}`] : []),
  ];
}
export function categorieImprimee(piece: { categorieOperation?: string | null }): string[] {
  const code = piece.categorieOperation;
  if (!code) return [];
  // Une catégorie inconnue (la base n'admet que B, S et M) s'imprime telle quelle, pour ne rien taire.
  return [`Catégorie d’opération : ${(LIBELLES_CATEGORIE as Record<string, string>)[code] ?? code}`];
}
export function indemniteImprimee(piece: { clientTypeClient?: string | null }, indemniteForfaitaire: string | null | undefined): string | null {
  if (piece.clientTypeClient === TYPE_CLIENT_PARTICULIER || !indemniteForfaitaire) return null;
  return `Indemnité forfaitaire pour frais de recouvrement : ${indemniteForfaitaire}`;
}
