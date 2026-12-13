import { Prisma } from '@prisma/client';
import { dateSeuleEnJourCivil, jourCivilDeDebut } from '../../commun/dates';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { libellePays } from '../clients/pays';

// En-tête de la facture (lot FE-2c-1 ; cadrage FE-2c du 13-12-2026 ; réponses Q9 A, Q11 A, Q12 A, Q1 A et QC2 A de Nelson du
// 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026, « favorable sous réserves », sur le
// cadrage). Préremplissage de la période et de la date de la prestation à la création du brouillon, catégorie d'opération
// (BT-23), référence du bon de commande (BT-13) et lieu d'exécution (BG-15) copiés à l'émission, ligne « Lieu des travaux » du
// PDF. Aucun montant n'est lu ni changé. FE-2c-1b (réponses de Nelson du 13-12-2026, « Qf-3:A », « QF-1: A », « Qf-4: A »,
// « QF-4: ok » et « QB-1: B ») : catégorie choisie sur tout brouillon, ligne de la référence du bon de commande et de
// l'indemnité forfaitaire au PDF (./pdf.ts), refus d'émettre la facture d'un particulier sans date de la prestation ; les
// autres manques ne refusent rien (Q1 A : FE-2d les signalera).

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
// renvoyée (MC-13, choix par défaut, à confirmer). À l'émission : le choix s'il existe, sinon la proposition, sinon rien pour
// des natures mêlées sans choix (Q1 A ; FE-2d le signalera). La catégorie ne pèse sur aucun montant ni aucune écriture.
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

// --- Lieu d'exécution (Q11 A ; QC2 A et NC-3 pour un particulier) ---
// Copié à l'émission, sous les verrous de l'émission (l'intervention, le contrat ou l'affaire sont lus FOR SHARE par
// refuserOrigineAnnulee ; le site l'est ici) :
// - site de l'affaire (Intervention.siteId, ContratMaintenance.siteId) différent du site de facturation retenu par
//   exigerIdentiteClient : copie structurée, pour tout client (Q11 A) ;
// - client particulier (copie clientTypeClient) : copie structurée du site de l'affaire même s'il est le site de facturation,
//   et texte de l'adresse du chantier pour l'origine CHANTIER (lecture retenue de QC2 A, MC-6, à confirmer ; confirmée comme
//   choix par défaut par l'avis, EC-3) ;
// - sinon (aucun site, hors affaire, contrat récurrent, chantier d'un client qui n'est pas particulier) : rien. Le lieu ne se
//   saisit pas sur le brouillon (choix de périmètre ; question QF-2 posée à Nelson le 13-12-2026).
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

export async function copiesLieuExecution(
  tx: Tx,
  facture: { origine: string; interventionId: string | null; contratMaintenanceId: string | null; chantierId: string | null },
  identiteClient: { siteFacturation: { id: string }; identiteFiscale: { typeClient: string | null } },
): Promise<CopiesLieuExecution> {
  const particulier = identiteClient.identiteFiscale.typeClient === TYPE_CLIENT_PARTICULIER;
  let siteId: string | null = null;
  if (facture.origine === 'INTERVENTION' && facture.interventionId) {
    siteId = (await tx.intervention.findUnique({ where: { id: facture.interventionId }, select: { siteId: true } }))?.siteId ?? null;
  } else if (facture.origine === 'CONTRAT' && facture.contratMaintenanceId) {
    siteId = (await tx.contratMaintenance.findUnique({ where: { id: facture.contratMaintenanceId }, select: { siteId: true } }))?.siteId ?? null;
  } else if (facture.origine === 'CHANTIER' && facture.chantierId && particulier) {
    const adresse = (await tx.chantier.findUnique({ where: { id: facture.chantierId }, select: { adresse: true } }))?.adresse?.trim() || null;
    return { ...AUCUN_LIEU, lieuExecutionTexte: adresse };
  }
  if (!siteId || (siteId === identiteClient.siteFacturation.id && !particulier)) return AUCUN_LIEU;
  const [site] = await tx.$queryRaw<SiteLieu[]>(Prisma.sql`
    SELECT "id", "adresse", "complementAdresse", "codePostal", "ville", "codePays" FROM "ClientSite" WHERE "id" = ${siteId} FOR SHARE`);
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

// Ligne imprimée (QC2 A, NC-3 ; libellé MC-7, choix d'affichage, à confirmer, confirmé comme choix par défaut par l'avis) :
// pour une pièce d'un particulier (copie clientTypeClient) dont l'origine est une intervention, un contrat de maintenance ou
// un chantier, « Lieu des travaux : » suivi de l'adresse copiée sur une ligne (adresse, complément, code postal et ville,
// pays sauf la France, comme l'adresse du client) ou du texte du chantier. Rien pour un autre client (Q12 A), ni sans lieu
// copié (FE-2d le signalera, Q1 A). Un avoir recopie l'origine, le type du client et le lieu : il imprime la même ligne.
const ORIGINES_LIEU_IMPRIME = ['INTERVENTION', 'CONTRAT', 'CHANTIER'];
const CODE_PAYS_FRANCE = 'FR';
type PieceLieu = Partial<CopiesLieuExecution> & { origine?: string | null; clientTypeClient?: string | null };
export function lieuDesTravauxImprime(piece: PieceLieu): string[] {
  if (piece.clientTypeClient !== TYPE_CLIENT_PARTICULIER || !ORIGINES_LIEU_IMPRIME.includes(piece.origine ?? '')) return [];
  let lieu: string | null = null;
  if (piece.lieuExecutionAdresse) {
    const pays = piece.lieuExecutionCodePays && piece.lieuExecutionCodePays !== CODE_PAYS_FRANCE ? libellePays(piece.lieuExecutionCodePays) : null;
    lieu = [piece.lieuExecutionAdresse, piece.lieuExecutionComplementAdresse, `${piece.lieuExecutionCodePostal ?? ''} ${piece.lieuExecutionVille ?? ''}`.trim(), pays]
      .filter(Boolean).join(', ');
  } else if (piece.lieuExecutionTexte) {
    lieu = piece.lieuExecutionTexte.split(/\s*\r?\n\s*/).filter(Boolean).join(', ');
  }
  return lieu ? [`Lieu des travaux : ${lieu}`] : [];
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
export function indemniteImprimee(piece: { clientTypeClient?: string | null }, indemniteForfaitaire: string | null | undefined): string | null {
  if (piece.clientTypeClient === TYPE_CLIENT_PARTICULIER || !indemniteForfaitaire) return null;
  return `Indemnité forfaitaire pour frais de recouvrement : ${indemniteForfaitaire}`;
}
