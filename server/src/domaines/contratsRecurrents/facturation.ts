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
import { aujourdhuiSociete, verrouillerContratRecurrent } from './metier';
import { type Echeancier, type LignePourEcheancier, type ContratPourEcheancier, type PeriodeEcheancier, EcheancierHorsLimites, calculerEcheancier } from './echeancier';
import {
  DESIGNATION_MAX, type EcheanceFigee, MENTION_REGULARISATION_PAR_DEFAUT, centimesDe, dernierJourCouvert, dernierJourFactureDeLaLigne,
  dernierJourFactureDuContrat, designationLigneFacture, ecartConcordance, eurosDe, jourFr, lendemain, mentionRegularisationImprimee,
  messageEcartConcordance, prixAnnuelCentimes, sousLigneEcheance, statutFacturationPeriode,
} from './facturationCalcul';

// Facture d'une échéance d'un contrat récurrent (lot (k), sous-lot K-1b-1 ; option pour les débits K-1b-2 fondue). Ordre
// de Nelson du 05-12-2026, bloc K-1b ; cadrage v4.1 du 11-12-2026, § 3.2. Les questions K-1b Q1 à Q9 sont sans réponse :
// chacune suit son option « sans réponse » (cadrage, § 4 et § 5). Routes :
// - aperçu (GET …/echeances/:periodeDebut/apercu-facture) et création du brouillon (POST …/echeances/:periodeDebut/facture),
//   sous les gardes du registre et des factures (administration et assistante technique, choix par défaut 1, à
//   confirmer), en session seulement ; le brouillon porte le type de son créateur (creeParType), qui décide de qui le voit ;
// - modification des mentions du brouillon (PATCH /api/factures/:id/brouillon ; nom générique, N2 du contrôle de
//   cohérence : FE-2 l'élargira aux autres origines, refusées aujourd'hui), dans le périmètre du lecteur (pieceVisible).
// L'émission (factures/routes.ts) appelle `controlerEtFigerEcheance` ; l'échéancier (routes.ts) appelle
// `echeancierAvecFacturation` ; l'ajout et la clôture d'une ligne (lignes.ts), la modification et l'annulation du contrat
// (routes.ts) appellent les gardes du registre ci-dessous, sous le verrou du contrat. La base porte les mêmes gardes
// (migration 20261211120000_facture_echeance_contrat_recurrent).

export const REFUS_CONTRAT_INTROUVABLE = 'Contrat récurrent introuvable.';
export const REFUS_CONTRAT_ANNULE = 'Un contrat récurrent annulé ne se facture pas.';
export const REFUS_PERIODE_ABSENTE = 'Échéance introuvable dans l’échéancier de ce contrat.';
export const REFUS_DEJA_FACTUREE = 'Cette échéance a déjà une facture (brouillon ou émise).';
export const REFUS_CONTRAT_FACTURE = 'Ce contrat a une facture d’échéance : il ne se modifie plus.';
export const REFUS_ANNULATION_FACTUREE = 'Ce contrat a une facture d’échéance non annulée : annulez-la d’abord par un avoir.';
export const REFUS_ESCOMPTE = 'Les mentions légales en vigueur ne portent pas de conditions d’escompte : l’administration doit en publier une version qui les indique (écran Mentions & CGV) avant d’émettre une facture d’échéance.';
export const REFUS_DEBITS_OUI = 'La société a opté pour le paiement de la TVA d’après les débits : l’émission des factures d’échéance attend le choix du texte de cette mention.';
export const REFUS_DEBITS_NON_RENSEIGNE = 'Renseignez le réglage « Option pour les débits » de la société (super administrateur) avant d’émettre une facture d’échéance.';
const REFUS_MENTIONS_ABSENTES = 'Aucune version publiée des mentions légales et CGV n’est active : l’administration doit en publier une (écran Mentions & CGV) avant d’émettre une facture.';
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
async function echeancesFigees(tx: Prisma.TransactionClient, contratId: string): Promise<EcheanceFigee[]> {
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
// sous-ligne et texte de régularisation résolu (paramètre en vigueur), pour l'aperçu.
function preparerFacture(periode: PeriodeEcheancier, lignesContrat: LigneContrat[], mentionRegularisation: string) {
  const parId = new Map(lignesContrat.map((l) => [l.id, l]));
  const lignes = periode.lignes.map((echeance, ordre) => {
    const contrat = parId.get(echeance.ligneId)!;
    const prixAnnuelHt = echeance.regularisation ? eurosDe(prixAnnuelCentimes(contrat.quantite, contrat.prixUnitaireHt)) : null;
    return {
      echeance, contrat, prixAnnuelHt,
      facture: {
        ordre, designation: designationLigneFacture({ designation: contrat.designation, quantite: contrat.quantite, unite: contrat.unite }, echeance.debut, echeance.fin),
        nature: contrat.nature, quantite: 1, prixUnitaireHt: echeance.montantHt, tauxTva: echeance.tauxTva,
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
// période absente (404).
async function lirePeriode(tx: Prisma.TransactionClient, contratId: string, periodeDebut: string) {
  const contrat = await tx.contratRecurrent.findUnique({
    where: { id: contratId },
    include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { id: true, raisonSociale: true, actif: true } } },
  });
  if (!contrat) return refuser(404, REFUS_CONTRAT_INTROUVABLE);
  if (contrat.statut === 'ANNULE') return refuser(409, REFUS_CONTRAT_ANNULE);
  if (!contrat.client.actif) return refuser(404, 'Client introuvable.');
  const aujourdhui = await aujourdhuiSociete(tx);
  const echeancier = echeancierOuRefus(contrat, aujourdhui);
  const periode = echeancier.periodes.find((p) => p.debut === periodeDebut);
  if (!periode) return refuser(404, REFUS_PERIODE_ABSENTE);
  return { contrat, aujourdhui, echeancier, periode };
}

// Factures (type FACTURE) d'une période du contrat, et celles que le lecteur voit (périmètre du poste, factures/droits.ts).
async function facturesDuContrat(tx: Prisma.TransactionClient, contratId: string, role: string | undefined, echeanceDebut?: string) {
  const where: Prisma.FactureWhereInput = { contratRecurrentId: contratId, type: 'FACTURE', ...(echeanceDebut ? { echeanceDebut: enDate(echeanceDebut) } : {}) };
  const [factures, visibles] = await Promise.all([
    tx.facture.findMany({
      where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true, numero: true, statut: true, echeanceDebut: true,
        echeancesFacturees: { orderBy: { factureLigne: { ordre: 'asc' } }, include: { factureLigne: { select: { tauxTva: true } } } },
      },
    }),
    tx.facture.findMany({ where: { AND: [where, facturesVisibles(role)] }, select: { id: true } }),
  ]);
  const ids = new Set(visibles.map((f) => f.id));
  return factures.map((f) => ({ ...f, visible: ids.has(f.id) }));
}
type FactureDuContrat = Awaited<ReturnType<typeof facturesDuContrat>>[number];
const factureLisible = (f: FactureDuContrat | null) => (f && f.visible ? { id: f.id, numero: f.numero, statut: f.statut } : null);

// Échéancier enrichi (GET /api/contrats-recurrents/:id/echeancier) : par période et par ligne, le statut de facturation ;
// la facture non annulée de la période (identifiant, numéro, statut) si elle est dans le périmètre du lecteur, sinon null
// (le statut reste visible, sans numéro ; choix par défaut 2, à confirmer) ; pour une période facturée (brouillon
// compris), la période et les montants figés de ses échéances facturées ; et l'écart de concordance V-1, s'il existe.
export async function echeancierAvecFacturation(tx: Prisma.TransactionClient, contrat: ContratAvecLignes, aujourdhui: string, role: string | undefined) {
  const echeancier = calculerEcheancier(contrat, contrat.lignes, aujourdhui);
  const factures = await facturesDuContrat(tx, contrat.id, role);
  const lignesContrat = new Map(contrat.lignes.map((l) => [l.id, l]));
  const figees: EcheanceFigee[] = factures.filter((f) => f.statut !== 'ANNULEE').flatMap((f) => f.echeancesFacturees.map((e) => ({
    contratRecurrentLigneId: e.contratRecurrentLigneId, designation: lignesContrat.get(e.contratRecurrentLigneId)?.designation ?? '', periodeDebut: jour(e.periodeDebut),
    debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, regularisation: e.regularisation,
  })));
  const ecart = ecartConcordance(echeancier.periodes, figees);
  const periodes = echeancier.periodes.map((periode) => {
    const dePeriode = factures.filter((f) => f.echeanceDebut && jour(f.echeanceDebut) === periode.debut);
    const nonAnnulee = dePeriode.find((f) => f.statut !== 'ANNULEE') ?? null;
    const statutFacturation = statutFacturationPeriode(periode, nonAnnulee, dePeriode.some((f) => f.statut === 'ANNULEE'), aujourdhui);
    const facture = factureLisible(nonAnnulee);
    if (!nonAnnulee || !nonAnnulee.echeancesFacturees.length) {
      return { ...periode, lignes: periode.lignes.map((l) => ({ ...l, statutFacturation })), statutFacturation, facture, montantsFiges: false };
    }
    const [premiere] = nonAnnulee.echeancesFacturees;
    const lignes = nonAnnulee.echeancesFacturees.map((e) => {
      const ligne = lignesContrat.get(e.contratRecurrentLigneId);
      return {
        ligneId: e.contratRecurrentLigneId, ordre: ligne?.ordre ?? null, designation: ligne?.designation ?? '', debut: jour(e.debut), fin: jour(e.fin),
        montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, tauxTva: e.factureLigne.tauxTva, regularisation: e.regularisation, statutFacturation,
      };
    });
    return {
      debut: jour(premiere.periodeDebut), fin: jour(premiere.periodeFin), dateFacturationPrevue: jour(premiere.dateFacturationPrevue), lignes,
      totalHt: eurosDe(nonAnnulee.echeancesFacturees.reduce((somme, e) => somme + centimesDe(e.montantHt), 0n)),
      statutFacturation, facture, montantsFiges: true,
    };
  });
  return { ...echeancier, periodes, ecartConcordance: ecart ? messageEcartConcordance(ecart, 'lecture') : null };
}

// --- Gardes du registre (§ 3.2.4), sous le verrou du contrat, pris par l'appelant ---

// Modification du contrat (K-1b Q6 b, option A, sans réponse) : refusée dès qu'une facture d'échéance existe sur le
// contrat, brouillon compris, même annulée depuis.
export async function contratAUneFactureEcheance(tx: Prisma.TransactionClient, contratId: string): Promise<boolean> {
  return (await tx.facture.count({ where: { contratRecurrentId: contratId, type: 'FACTURE' } })) > 0;
}

// Annulation du contrat (K-1b Q6 c) : refusée tant qu'une échéance facturée non annulée existe.
export async function contratAUneEcheanceFacturee(tx: Prisma.TransactionClient, contratId: string): Promise<boolean> {
  return (await tx.echeanceFacturee.count({ where: { contratRecurrentId: contratId, annulee: false } })) > 0;
}

// Ajout d'une ligne (option C de K-1b Q3, borne corrigée ; choix 20, à confirmer) : refus si elle commence au plus tard le
// dernier jour du bloc civil de la dernière période qui porte une échéance facturée non annulée.
export async function refusAjoutLigneFacturee(tx: Prisma.TransactionClient, contrat: { id: string; periodiciteFacturationMois: number }, dateDebut: Date | string): Promise<string | null> {
  const periodes = await tx.echeanceFacturee.findMany({ where: { contratRecurrentId: contrat.id, annulee: false }, select: { periodeDebut: true }, distinct: ['periodeDebut'] });
  const borne = dernierJourFactureDuContrat(periodes.map((p) => jour(p.periodeDebut)), contrat.periodiciteFacturationMois);
  if (borne && jour(dateDebut) <= borne) return `Le contrat est facturé jusqu’au ${jourFr(borne)} : la ligne commence au plus tôt le ${jourFr(lendemain(borne))}.`;
  return null;
}

// Clôture d'une ligne : refus si sa date de fin tombe avant la fin de sa dernière échéance facturée non annulée (cas de
// −50,00 € montré à Nelson ; après l'avoir total, la clôture est admise).
export async function refusClotureLigneFacturee(tx: Prisma.TransactionClient, ligneId: string, dateFin: Date | string): Promise<string | null> {
  const fins = await tx.echeanceFacturee.findMany({ where: { contratRecurrentLigneId: ligneId, annulee: false }, select: { fin: true } });
  const derniere = dernierJourFactureDeLaLigne(fins.map((f) => jour(f.fin)));
  if (derniere && jour(dateFin) < derniere) return `Cette ligne est facturée jusqu’au ${jourFr(derniere)} : sa date de fin ne peut pas être antérieure.`;
  return null;
}

// --- Émission (factures/routes.ts), après la lecture de la version active des mentions légales (N6) ---

// Contrôles et copies propres à une facture d'échéance, appelés après les refus de statut, d'origine annulée, de
// chronologie et de mentions absentes, et avant l'identité de l'émetteur et le numéro : un refus (409, ou 422 pour un
// échéancier hors limites) laisse le brouillon en brouillon et ne consomme aucun numéro. Dans l'ordre :
// 1. concordance V-1, comme à la création ;
// 2. conditions d'escompte (K-1b Q8, sans réponse A) : la version des mentions attachée par l'émission doit en porter ;
// 3. option pour les débits (K-1b Q1 A et Q5, sans réponse) : « Non » seul admis, copié ; « Oui » et non renseigné refusés ;
// 4. copie du texte de régularisation (paramètre en vigueur, repère compris) si une ligne est régularisée.
// Le contrat est déjà lu sous verrou partagé (refuserOrigineAnnulee), la société aussi (verrou partagé pris en tête de
// l'émission, FE-2a-2). Rend les copies à écrire avec le passage à EMISE ; rien pour une autre pièce, dont l'option pour les
// débits est copiée sans refus par factures/copiesEmission.ts (« NON » ici comme là pour une facture d'échéance).
export async function controlerEtFigerEcheance(
  tx: Prisma.TransactionClient,
  facture: { id: string; type: string; origine: string; contratRecurrentId: string | null },
  mentions: { escompte: string | null },
): Promise<{ optionDebitsEmission?: string; mentionRegularisation?: string | null }> {
  if (facture.type !== 'FACTURE' || facture.origine !== 'CONTRAT_RECURRENT' || !facture.contratRecurrentId) return {};
  const contrat = await tx.contratRecurrent.findUnique({ where: { id: facture.contratRecurrentId }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  if (!contrat) return refuser(404, REFUS_CONTRAT_INTROUVABLE);
  const echeancier = echeancierOuRefus(contrat, await aujourdhuiSociete(tx));
  const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id));
  if (ecart) return refuser(409, messageEcartConcordance(ecart, 'emission'));
  if (!mentions.escompte?.trim()) return refuser(409, REFUS_ESCOMPTE);
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { optionDebits: true } });
  if (societe?.optionDebits === null || societe?.optionDebits === undefined) return refuser(409, REFUS_DEBITS_NON_RENSEIGNE);
  if (societe.optionDebits) return refuser(409, REFUS_DEBITS_OUI);
  const regularisee = (await tx.echeanceFacturee.count({ where: { factureId: facture.id, regularisation: true } })) > 0;
  if (!regularisee) return { optionDebitsEmission: 'NON', mentionRegularisation: null };
  const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } });
  return { optionDebitsEmission: 'NON', mentionRegularisation: parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT };
}

// --- Routes ---

const repondreRefus = (res: Response, error: unknown): boolean => {
  if (error instanceof FactureRattachementRefuse) { res.status(error.statut).json({ error: error.message }); return true; }
  if (error instanceof FactureInvalideError) { res.status(400).json({ error: error.message }); return true; }
  return false;
};
const lireJour = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const REFUS_PERIODE_INVALIDE = 'Le début de l’échéance doit être une date valide au format JJ-MM-AAAA.';

// Alertes de l'aperçu, sans refus : ce que la création ou l'émission refuserait. L'alerte d'escompte dit seulement si le
// texte manque, sans le rendre (l'assistante technique ne lit pas les mentions légales ; choix 2, à confirmer).
async function alertesApercu(tx: Prisma.TransactionClient, periode: PeriodeEcheancier, aujourdhui: string, ecart: string | null, dejaFacturee: boolean) {
  const alertes: { code: string; message: string }[] = [];
  if (dejaFacturee) alertes.push({ code: 'DEJA_FACTUREE', message: REFUS_DEJA_FACTUREE });
  if (periode.dateFacturationPrevue > aujourdhui) alertes.push({ code: 'DATE_PREVUE_FUTURE', message: `La facture de cette échéance se crée à partir du ${jourFr(periode.dateFacturationPrevue)} (date de facturation prévue).` });
  if (ecart) alertes.push({ code: 'CONCORDANCE', message: ecart });
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { escompte: true } });
  if (!mentions) alertes.push({ code: 'MENTIONS_LEGALES_ABSENTES', message: REFUS_MENTIONS_ABSENTES });
  else if (!mentions.escompte?.trim()) alertes.push({ code: 'ESCOMPTE_ABSENT', message: REFUS_ESCOMPTE });
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { optionDebits: true } });
  if (societe?.optionDebits === null || societe?.optionDebits === undefined) alertes.push({ code: 'OPTION_DEBITS_NON_RENSEIGNEE', message: REFUS_DEBITS_NON_RENSEIGNE });
  else if (societe.optionDebits) alertes.push({ code: 'OPTION_DEBITS_OUI', message: REFUS_DEBITS_OUI });
  return alertes;
}

const CHAMPS_BROUILLON = ['periodeDebut', 'periodeFin', 'datePrestation', 'dateEmission', 'dateEcheance'] as const;
type ChampBrouillon = typeof CHAMPS_BROUILLON[number];
const LIBELLES_BROUILLON: Record<ChampBrouillon, string> = {
  periodeDebut: 'Début de la période couverte', periodeFin: 'Fin de la période couverte', datePrestation: 'Date de la prestation',
  dateEmission: 'Date de la facture', dateEcheance: 'Échéance de paiement',
};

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
        const prepare = preparerFacture(periode, contrat.lignes, parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT);
        const factures = await facturesDuContrat(tx, contrat.id, req.user?.role, periode.debut);
        const nonAnnulee = factures.find((f) => f.statut !== 'ANNULEE') ?? null;
        const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id));
        return {
          aujourdhui,
          contrat: { id: contrat.id, libelle: contrat.libelle, type: contrat.type, client: { id: contrat.client.id, raisonSociale: contrat.client.raisonSociale } },
          periode: { debut: periode.debut, fin: periode.fin, dateFacturationPrevue: periode.dateFacturationPrevue },
          statutFacturation: statutFacturationPeriode(periode, nonAnnulee, factures.some((f) => f.statut === 'ANNULEE'), aujourdhui),
          facture: factureLisible(nonAnnulee),
          lignes: prepare.lignes.map(({ echeance, contrat: ligne, prixAnnuelHt, facture, sousLigne, mentionRegularisation }) => ({
            ligneId: echeance.ligneId, designation: facture.designation, designationContrat: ligne.designation, nature: facture.nature,
            debut: echeance.debut, fin: echeance.fin, quantite: ligne.quantite, unite: ligne.unite, prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix,
            montantBaseHt: echeance.montantBaseHt, remiseHt: echeance.remiseHt, montantHt: echeance.montantHt, tauxTva: echeance.tauxTva,
            totalTtc: facture.totalTtc, regularisation: echeance.regularisation, prixAnnuelHt, sousLigne, mentionRegularisation,
          })),
          totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc, ventilationTva: prepare.ventilationTva,
          mentions: { periodeDebut: periode.debut, periodeFin: periode.fin, datePrestation: prepare.datePrestation },
          alertes: await alertesApercu(tx, periode, aujourdhui, ecart ? messageEcartConcordance(ecart, 'lecture') : null, nonAnnulee !== null),
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(decimalToNumber(apercu));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      return res.status(500).json({ error: 'Aperçu de la facture de l’échéance impossible.' });
    }
  });

  // Création du brouillon (§ 3.2.4, contrôles dans l'ordre), sous le verrou du contrat : le total HT de l'aperçu lu par
  // son auteur est exigé ; un changement entre l'aperçu et la création refuse la facture au lieu de la changer en silence.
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
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
        if (dateEmissionEstFuture(dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
        // 2. et 3. Contrat, client, échéancier, période, sous le verrou du contrat (celui de l'ajout et de la clôture d'une ligne).
        await verrouillerContratRecurrent(tx, paramId(req));
        const { contrat, echeancier, periode } = await lirePeriode(tx, paramId(req), periodeDebut);
        // 4. Concordance V-1 : aucune écriture en cas d'écart.
        const ecart = ecartConcordance(echeancier.periodes, await echeancesFigees(tx, contrat.id));
        if (ecart) return refuser(409, messageEcartConcordance(ecart, 'creation'));
        // 5. Pas avant la date de facturation prévue (lecture retenue de NK-04).
        if (dateEmission < periode.dateFacturationPrevue) return refuser(400, refusAvantDatePrevue(periode.dateFacturationPrevue));
        // 6. Une seule facture non annulée par période (la base le garde aussi).
        if (await tx.facture.count({ where: { contratRecurrentId: contrat.id, type: 'FACTURE', echeanceDebut: enDate(periode.debut), statut: { not: 'ANNULEE' } } })) {
          return refuser(409, REFUS_DEJA_FACTUREE);
        }
        const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } });
        const prepare = preparerFacture(periode, contrat.lignes, parametres?.mentionRegularisation ?? MENTION_REGULARISATION_PAR_DEFAUT);
        // 7. Total HT inchangé depuis l'aperçu, comparé en centimes.
        if (centimesDe(prepare.totalHt) !== centimesDe(totalHtAttendu)) {
          return refuser(409, `L’échéance a changé depuis l’aperçu (total HT ${formatMontantFacture(prepare.totalHt)} au lieu de ${formatMontantFacture(totalHtAttendu)}) : relisez l’aperçu.`);
        }
        // 8. Taux de TVA français et plafonds, comme POST /api/factures ; désignation de 500 caractères au plus.
        for (const ligne of prepare.lignesFacture) {
          if (!estTauxTvaFrancais(ligne.tauxTva)) throw new FactureInvalideError(REFUS_TAUX_TVA);
          if (ligne.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de ligne hors des limites acceptées.');
          if ([...ligne.designation].length > DESIGNATION_MAX) throw new FactureInvalideError(`La désignation de la ligne « ${ligne.designation.slice(0, 60)}… » dépasserait ${DESIGNATION_MAX} caractères avec sa période : raccourcissez la désignation de la ligne du contrat.`);
        }
        if (prepare.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de facture hors des limites acceptées.');
        // 9. Écriture : facture, lignes, ventilation, une échéance facturée par ligne, journal.
        const creee = await tx.facture.create({ data: {
          clientId: contrat.client.id, clientRaisonSociale: contrat.client.raisonSociale, origine: 'CONTRAT_RECURRENT', contratRecurrentId: contrat.id,
          echeanceDebut: enDate(periode.debut), periodeDebut: enDate(periode.debut), periodeFin: enDate(periode.fin), datePrestation: enDate(prepare.datePrestation),
          dateEmission: enDate(dateEmission), dateEcheance: enDate(dateEcheance), totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc,
          createdById: req.user!.id, creeParType: req.user!.role, lignes: { create: prepare.lignesFacture }, ventilationTva: { create: prepare.ventilationTva },
        }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
        await tx.echeanceFacturee.createMany({ data: prepare.lignes.map(({ echeance, contrat: ligne, prixAnnuelHt }, ordre) => ({
          contratRecurrentId: contrat.id, contratRecurrentLigneId: echeance.ligneId, factureId: creee.id, factureLigneId: creee.lignes[ordre].id,
          periodeDebut: enDate(periode.debut), periodeFin: enDate(periode.fin), dateFacturationPrevue: enDate(periode.dateFacturationPrevue),
          debut: enDate(echeance.debut), fin: enDate(echeance.fin), montantBaseHt: echeance.montantBaseHt, remiseHt: echeance.remiseHt, montantHt: echeance.montantHt,
          regularisation: echeance.regularisation, quantite: ligne.quantite, unite: ligne.unite, prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix,
          prixAnnuelHt, createdById: req.user!.id,
        })) });
        await tx.journalFacture.create({ data: {
          factureId: creee.id, acteurId: req.user!.id, action: 'CREATION_BROUILLON',
          detail: `Origine CONTRAT_RECURRENT, contrat ${contrat.libelle}, échéance du ${jourFr(periode.debut)} au ${jourFr(periode.fin)}`,
        } });
        return tx.facture.findUniqueOrThrow({ where: { id: creee.id }, include: { ...factureInclude, echeancesFacturees: { orderBy: { factureLigne: { ordre: 'asc' } } } } });
      });
      return res.status(201).json(decimalToNumber(facture));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      // Course entre deux créations : l'un des index uniques (Facture_echeance_contrat_recurrent_unique, EcheanceFacturee_ligne_periode_unique).
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: REFUS_DEJA_FACTUREE });
      return res.status(500).json({ error: 'Création de la facture de l’échéance impossible.' });
    }
  });

  // Mentions du brouillon d'une facture d'échéance : période couverte, date de la prestation, date de la facture et
  // échéance de paiement. Les montants, les lignes, l'échéance et le lien au contrat ne se modifient pas. Sous le verrou
  // de la facture, que l'émission prend aussi ; dans le périmètre du lecteur (404 sinon). Avertissements sans refus :
  // période qui s'écarte de l'échéancier (choix 10), date de la prestation différente du dernier jour couvert (choix 16).
  app.patch('/api/factures/:id/brouillon', requireAuth, requireGestionFactures, async (req: AuthRequest, res) => {
    const corps = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const cles = Object.keys(corps);
    if (cles.some((cle) => !(CHAMPS_BROUILLON as readonly string[]).includes(cle))) {
      return res.status(400).json({ error: 'Seules la période couverte, la date de la prestation, la date de la facture et l’échéance de paiement d’un brouillon se modifient ici.' });
    }
    if (!cles.length) return res.status(400).json({ error: 'Aucune modification : indiquez la période couverte, la date de la prestation, la date de la facture ou l’échéance de paiement.' });
    const demande: Partial<Record<ChampBrouillon, string>> = {};
    for (const cle of cles as ChampBrouillon[]) {
      const valeur = lireJour(corps[cle]);
      if (!valeur) return res.status(400).json({ error: REFUS_DATES });
      demande[cle] = valeur;
    }
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${paramId(req)} FOR UPDATE`;
        const facture = await tx.facture.findFirst({ where: pieceVisible(paramId(req), req.user?.role), include: { echeancesFacturees: { select: { periodeDebut: true, periodeFin: true, dateFacturationPrevue: true, fin: true } } } });
        if (!facture) return refuser(404, 'Facture introuvable.');
        if (facture.statut !== 'BROUILLON') return refuser(409, 'Seul un brouillon se modifie.');
        if (facture.type !== 'FACTURE' || facture.origine !== 'CONTRAT_RECURRENT' || !facture.echeancesFacturees.length) {
          return refuser(409, 'Seules les mentions du brouillon d’une facture d’échéance d’un contrat récurrent se modifient ici.');
        }
        const avant: Record<ChampBrouillon, string> = {
          periodeDebut: jour(facture.periodeDebut!), periodeFin: jour(facture.periodeFin!), datePrestation: jour(facture.datePrestation!),
          dateEmission: jour(facture.dateEmission), dateEcheance: jour(facture.dateEcheance),
        };
        const apres: Record<ChampBrouillon, string> = { ...avant, ...demande };
        const [echeance] = facture.echeancesFacturees;
        const prevue = jour(echeance.dateFacturationPrevue);
        if (apres.periodeDebut > apres.periodeFin) return refuser(400, 'La période couverte commence au plus tard le jour où elle finit.');
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
        if (dateEmissionEstFuture(apres.dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
        if (apres.dateEmission < prevue) return refuser(400, refusAvantDatePrevue(prevue));
        if (apres.dateEcheance < apres.dateEmission) return refuser(400, REFUS_ECHEANCE_AVANT_EMISSION);
        if (apres.datePrestation < apres.periodeDebut || apres.datePrestation > apres.periodeFin) {
          return refuser(400, `La date de la prestation doit tomber dans la période couverte (du ${jourFr(apres.periodeDebut)} au ${jourFr(apres.periodeFin)}).`);
        }
        const changes = CHAMPS_BROUILLON.filter((champ) => apres[champ] !== avant[champ]);
        if (!changes.length) return refuser(409, 'Le brouillon est inchangé.');
        const avertissements: { code: string; message: string }[] = [];
        const debutEcheancier = jour(echeance.periodeDebut), finEcheancier = jour(echeance.periodeFin);
        if (apres.periodeDebut !== debutEcheancier || apres.periodeFin !== finEcheancier) {
          avertissements.push({ code: 'PERIODE_ECART_ECHEANCIER', message: `La période couverte (du ${jourFr(apres.periodeDebut)} au ${jourFr(apres.periodeFin)}) s’écarte de celle de l’échéancier (du ${jourFr(debutEcheancier)} au ${jourFr(finEcheancier)}).` });
        }
        const couvert = dernierJourCouvert(facture.echeancesFacturees.map((e) => ({ fin: jour(e.fin) })));
        if (apres.datePrestation !== couvert) {
          avertissements.push({ code: 'DATE_PRESTATION_ECART', message: `La date de la prestation (${jourFr(apres.datePrestation)}) diffère du dernier jour couvert par les lignes (${jourFr(couvert)}).` });
        }
        await tx.facture.update({ where: { id: facture.id }, data: Object.fromEntries(changes.map((champ) => [champ, enDate(apres[champ])])) });
        const detail = [
          ...changes.map((champ) => `${LIBELLES_BROUILLON[champ]} : ${jourFr(avant[champ])} → ${jourFr(apres[champ])}`),
          ...avertissements.map((a) => `Avertissement : ${a.message}`),
        ].join(' ; ');
        await tx.journalFacture.create({ data: { factureId: facture.id, acteurId: req.user!.id, action: 'MODIFICATION_BROUILLON_ECHEANCE', detail } });
        return { facture: await tx.facture.findUniqueOrThrow({ where: { id: facture.id }, include: factureInclude }), avertissements };
      });
      return res.json(decimalToNumber({ ...resultat.facture, avertissements: resultat.avertissements }));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      return res.status(500).json({ error: 'Modification du brouillon impossible.' });
    }
  });
}
