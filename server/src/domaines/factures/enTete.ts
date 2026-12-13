import { Prisma } from '@prisma/client';
import { dateSeuleEnJourCivil, jourCivilDeDebut } from '../../commun/dates';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { libellePays } from '../clients/pays';

// En-tête de la facture (lot FE-2c-1 ; cadrage FE-2c du 13-12-2026 ; réponses Q9 A, Q11 A, Q12 A, Q1 A et QC2 A de Nelson du
// 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026, « favorable sous réserves », sur le
// cadrage). Préremplissage de la période et de la date de la prestation à la création du brouillon, catégorie d'opération
// (BT-23), référence du bon de commande (BT-13) et lieu d'exécution (BG-15) copiés à l'émission, ligne « Lieu des travaux » du
// PDF. Aucun montant n'est lu ni changé ; aucun refus d'émission (Q1 A : FE-2d signalera les manques).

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

// --- Catégorie d'opération (BT-23 ; Q9 A : « par la nature des lignes. Quand une facture mêle les deux, la catégorie se
// choisit sur le brouillon, sans valeur par défaut. ») ---
// Correspondance de la fiche, à valider par le cabinet (Q-05) : toutes les lignes PRESTATION → S, toutes ARTICLE → B. Sur
// un brouillon, la colonne ne porte que le choix d'une facture aux natures mêlées (PATCH …/brouillon refuse un choix sur des
// natures homogènes, MC-2) ; à l'émission, natures homogènes → la valeur déduite (qui écrase une valeur posée en SQL),
// natures mêlées → le choix, ou rien (Q1 A ; FE-2d le signalera). Réserve RF-1 de l'avis (« non conforme » : des pièces
// posées ou un équipement loué sont des prestations de services) : question QF-3 posée à Nelson le 13-12-2026 ; sans
// réponse, Q9 A telle qu'elle est décidée.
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
export const naturesMelees = (natures: string[]) => natures.length > 0 && categorieDeduite(natures) === null;
export function categorieALEmission(natures: string[], choix: string | null): string | null {
  return categorieDeduite(natures) ?? (naturesMelees(natures) ? choix : null);
}
export const REFUS_CATEGORIE_DEDUITE = (deduite: 'B' | 'S') =>
  `La catégorie d’opération se déduit des lignes : « ${LIBELLES_CATEGORIE[deduite]} ». Elle ne se choisit que pour un brouillon qui mêle des articles et des prestations.`;
export const REFUS_CATEGORIE_SANS_LIGNE = 'La catégorie d’opération se déduit des lignes : ajoutez d’abord les lignes du brouillon.';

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
