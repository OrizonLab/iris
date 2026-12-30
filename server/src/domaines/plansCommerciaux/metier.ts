import { Prisma } from '@prisma/client';
import { decimalToNumber } from '../../commun/montants';
import { FUSEAU_HORAIRE_PAR_DEFAUT, dateIsoStricte, jourCivilEntreprise } from '../../commun/dates';
import { journaliserAdministration } from '../../commun/journal-administration';
import { isCommercialLike, isSuperAdminRole } from '../../droits/roles';
import type { AuthRequest } from '../../http/auth';
import { getCompanySettings } from '../administration/metier';
import { montantPositif, parseBareme, serialiseBareme, validerBareme } from '../parametres/metier';

// ---------------------------------------------------------------------------
// Plans commerciaux (lot (i), sous-lot I-1a ; cadrage #1080). Réponses de Nelson du 27-12-2026 : Q-I-1 « Règles actuelles,
// versions datées » (chaque version reprend la structure des règles actuelles et se crée à partir d'une date) ; Q-I-3 « Un seul
// jour pour la société » (jour de coupure réglé avec le fait générateur). Décisions A5 du 16-10-2026 : fait générateur dans les
// paramètres généraux (confirmé le 13-12-2026), changement de plan non rétroactif, à la date d'affectation, un barème par plan ;
// précision du 17-10-2026 : sans plan, aucune commission. Aucune commission n'est calculée ici (sous-lot I-2).
// ---------------------------------------------------------------------------

export const FAITS_GENERATEURS_COMMISSION = ['COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET'] as const;
export type FaitGenerateurCommission = (typeof FAITS_GENERATEURS_COMMISSION)[number];

export const REFUS_NOM_PLAN = 'Le nom du plan est obligatoire (80 caractères au plus).';
export const REFUS_NOM_PLAN_PRIS = 'Un plan porte déjà ce nom.';
export const REFUS_DATE_EFFET = 'La date d’effet est attendue au format JJ-MM-AAAA.';
// Au plus tôt le lendemain (réponse de Nelson du 27-12-2026 à Q-I-15, « Non, au plus tôt le lendemain » ; sous-lot I-2a-1).
export const REFUS_VERSION_PASSEE = 'Une version prend effet au plus tôt demain : un plan ne change ni rétroactivement ni le jour même.';
export const REFUS_VERSION_MEME_JOUR = 'Ce plan a déjà une version qui prend effet ce jour-là.';
export const REFUS_VERSION_SUPPRESSION = 'Une version déjà en vigueur ou passée ne se supprime pas : créez une nouvelle version à partir d’une date à venir.';
export const REFUS_PREMIERE_VERSION = 'La première version d’un plan ne se supprime pas.';
export const REFUS_PLAN_DESACTIVE = 'Ce plan est désactivé : réactivez-le d’abord.';
export const REFUS_PLAN_ATTRIBUE = 'Ce plan est attribué à un commercial, aujourd’hui ou à une date à venir : attribuez-lui un autre plan avant de le désactiver.';
export const REFUS_PLAN_INTROUVABLE = 'Plan introuvable.';
export const REFUS_COMMERCIAL_INTROUVABLE = 'Commercial introuvable.';
export const REFUS_ATTRIBUTION_SOI = 'Un plan ne s’attribue pas à soi-même : un autre super administrateur doit le faire.';
// Même règle pour l'annulation (audit des droits de #1081, R1) : supprimer sa propre attribution à venir, ou quitter soi-même les
// commerciaux (ce qui l'annule, règle 7), reviendrait à choisir son propre plan à cette date.
export const REFUS_ATTRIBUTION_SOI_ANNULATION = 'Une attribution qui vous concerne ne s’annule pas par vous-même : un autre super administrateur doit le faire.';
export const REFUS_VERSION_SOI = 'Ce plan vous est attribué, aujourd’hui ou à une date à venir : un autre super administrateur doit en changer les versions.';
export const REFUS_QUITTER_COMMERCIAUX_SOI = 'Vous avez une attribution de plan commercial à venir : un super administrateur autre que vous doit l’annuler avant que vous quittiez les commerciaux.';
export const REFUS_ATTRIBUTION_PASSEE = 'Une attribution prend effet au plus tôt demain : un changement de plan n’est ni rétroactif ni du jour même.';
export const REFUS_ATTRIBUTION_AVANT_VERSION = 'Ce plan n’a encore aucune version en vigueur à cette date.';
export const REFUS_ATTRIBUTION_MEME_JOUR = 'Ce commercial a déjà une attribution qui prend effet ce jour-là.';
export const REFUS_ATTRIBUTION_INCHANGEE = 'Ce commercial a déjà ce plan à cette date.';
export const REFUS_ATTRIBUTION_SUPPRESSION = 'Une attribution déjà en vigueur ou passée ne se supprime pas : attribuez un autre plan à partir d’une date à venir.';
export const REFUS_FAIT_GENERATEUR = 'Le fait générateur est la commande, la fin des travaux ou le paiement complet, ou vide.';
export const REFUS_JOUR_COUPURE = 'Le jour de coupure est un jour du mois de 1 à 28, ou vide.';
export const REFUS_REGLAGES_INCOMPLETS = 'Le fait générateur et le jour de coupure sont attendus tous les deux (vides pour les retirer).';
export const REFUS_PAS_COMMERCIAL = 'Accès réservé aux commerciaux.';

// Commissions sur contrats récurrents d'une version (sous-lot I-4a ; cadrage d'I-4, version 2, #1080, commentaire 8185095911,
// règle 1 ; réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance » : désactivées par défaut). Pour
// l'abonnement et pour la location financée : AUCUNE, DEVELOPPE (taux en pourcentage des paiements prévus sur l'engagement, plus
// de 0 et au plus 100) ou PRISE_COMMANDE (pourcentage du montant mensuel, plus de 0 ; 150 vaut 1,5 mois : saisie à deux
// décimales, N-1 de l'avis de l'expert-comptable). Aucune valeur par défaut autre qu'AUCUNE. Aucun montant n'est calculé ici.
export const MODES_RECURRENTS = ['AUCUNE', 'DEVELOPPE', 'PRISE_COMMANDE'] as const;
export type ModeRecurrent = (typeof MODES_RECURRENTS)[number];
export const REFUS_MODE_RECURRENT = 'Le mode des commissions sur contrat est « Aucune », « En développé » ou « À la prise de commande ».';
export const REFUS_VALEUR_DEVELOPPE = 'En développé, le taux est un pourcentage de plus de 0 et d’au plus 100, à deux décimales au plus.';
export const REFUS_VALEUR_PRISE_COMMANDE = 'À la prise de commande, le pourcentage du montant mensuel est un nombre de plus de 0, à deux décimales au plus (150 pour 1,5 mois).';
export const REFUS_VALEUR_SANS_MODE = 'Sans commission sur contrat (« Aucune »), aucune valeur n’est attendue.';
export const REFUS_CASE_RETRACTATION = 'La case « la rétractation du client annule la commission » attend vrai ou faux.';

export class RefusPlanCommercial extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}

// Nom d'un plan : texte non vide, 80 caractères au plus, espaces de bord retirés.
export function lireNomPlan(valeur: unknown): string {
  const nom = typeof valeur === 'string' ? valeur.trim() : '';
  // Compté en caractères (points de code), comme la contrainte CHECK de la base (char_length).
  if (!nom || [...nom].length > 80) throw new RefusPlanCommercial(400, REFUS_NOM_PLAN);
  return nom;
}

// Date d'effet : une date seule (JJ-MM-AAAA, ou AAAA-MM-JJ des champs natifs), rendue en AAAA-MM-JJ. Une date-heure est
// refusée : la date d'effet est un jour civil de la société, sans heure.
export function lireDateEffet(valeur: unknown): string {
  const iso = typeof valeur === 'string' && valeur.trim().length <= 10 ? dateIsoStricte(valeur.trim()) : null;
  if (!iso) throw new RefusPlanCommercial(400, REFUS_DATE_EFFET);
  return iso.slice(0, 10);
}

// Contenu d'une version, validé par les règles des réglages de rémunération actuels (barèmes : tranches croissantes, une seule
// sans plafond, la dernière ; montants positifs ou nuls au centime). Aucune valeur par défaut autre que zéro pour un montant
// absent, comme les réglages actuels ; un barème vide ne donne aucune commission.
export function lireContenuVersion(corps: Record<string, unknown>) {
  return {
    baremeStandard: serialiseBareme(validerBareme(corps.baremeStandard, 'Barème standard')),
    baremeReduit: serialiseBareme(validerBareme(corps.baremeReduit, 'Barème réduit')),
    objectifCaMensuel: montantPositif(corps.objectifCaMensuel, 'Objectif de CA mensuel'),
    primeObjectifCa: montantPositif(corps.primeObjectifCa, 'Prime d’objectif de CA'),
    objectifMargeMensuel: montantPositif(corps.objectifMargeMensuel, 'Objectif de marge mensuel'),
    primeObjectifMarge: montantPositif(corps.primeObjectifMarge, 'Prime d’objectif de marge'),
    primeSuiviAdministratif: montantPositif(corps.primeSuiviAdministratif, 'Prime de suivi administratif'),
    ...lireReglageRecurrent(corps.recurrentAbonnementMode, corps.recurrentAbonnementValeur, 'recurrentAbonnement'),
    ...lireReglageRecurrent(corps.recurrentLocationMode, corps.recurrentLocationValeur, 'recurrentLocation'),
    retractationAnnuleCommission: lireCaseRetractation(corps.retractationAnnuleCommission),
  };
}

// Case de la rétractation (sous-lot I-4b-1 ; réponse de Nelson du 30-12-2026 à la carte C-5, « Selon une case du plan ») : un booléen ;
// absente ou vide, décochée (versions créées avant I-4b-1, écrans qui ne l'envoient pas).
function lireCaseRetractation(valeur: unknown): boolean {
  if (valeur === undefined || valeur === null || valeur === '') return false;
  if (typeof valeur !== 'boolean') throw new RefusPlanCommercial(400, REFUS_CASE_RETRACTATION);
  return valeur;
}

// Mode et valeur d'un type de contrat. Mode absent ou vide : AUCUNE (versions créées avant I-4a, écrans qui ne l'envoient pas).
// Valeur : nombre ou texte décimal (virgule admise), deux décimales au plus, bornée par la colonne (DECIMAL(7,2)).
function lireReglageRecurrent<P extends 'recurrentAbonnement' | 'recurrentLocation'>(modeBrut: unknown, valeurBrute: unknown, prefixe: P) {
  const mode = modeBrut === undefined || modeBrut === null || modeBrut === '' ? 'AUCUNE' : modeBrut;
  if (typeof mode !== 'string' || !(MODES_RECURRENTS as readonly string[]).includes(mode)) throw new RefusPlanCommercial(400, REFUS_MODE_RECURRENT);
  const vide = valeurBrute === undefined || valeurBrute === null || valeurBrute === '';
  let valeur: Prisma.Decimal | null = null;
  if (mode === 'AUCUNE') {
    if (!vide) throw new RefusPlanCommercial(400, REFUS_VALEUR_SANS_MODE);
  } else {
    const refus = mode === 'DEVELOPPE' ? REFUS_VALEUR_DEVELOPPE : REFUS_VALEUR_PRISE_COMMANDE;
    const texte = typeof valeurBrute === 'number' && Number.isFinite(valeurBrute) ? String(valeurBrute) : typeof valeurBrute === 'string' ? valeurBrute.trim().replace(',', '.') : '';
    if (!/^\d{1,5}(\.\d{1,2})?$/.test(texte)) throw new RefusPlanCommercial(400, refus);
    valeur = new Prisma.Decimal(texte);
    if (valeur.lte(0) || (mode === 'DEVELOPPE' && valeur.gt(100))) throw new RefusPlanCommercial(400, refus);
  }
  // Valeur rendue en nombre, comme les montants de la version (montantPositif) : deux décimales au plus, exactes en écriture.
  return { [`${prefixe}Mode`]: mode as ModeRecurrent, [`${prefixe}Valeur`]: valeur === null ? null : valeur.toNumber() } as Record<`${P}Mode`, ModeRecurrent> & Record<`${P}Valeur`, number | null>;
}

// Fait générateur : une des trois valeurs, ou vide (null). Jour de coupure : entier de 1 à 28 (texte à chiffres seuls admis), ou
// vide (null : rattachement au mois civil).
export function lireFaitGenerateur(valeur: unknown): FaitGenerateurCommission | null {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  if (typeof valeur !== 'string' || !(FAITS_GENERATEURS_COMMISSION as readonly string[]).includes(valeur)) {
    throw new RefusPlanCommercial(400, REFUS_FAIT_GENERATEUR);
  }
  return valeur as FaitGenerateurCommission;
}
export function lireJourCoupure(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  const texte = typeof valeur === 'number' ? String(valeur) : typeof valeur === 'string' ? valeur.trim() : '';
  if (!/^\d{1,2}$/.test(texte)) throw new RefusPlanCommercial(400, REFUS_JOUR_COUPURE);
  const jour = Number(texte);
  if (jour < 1 || jour > 28) throw new RefusPlanCommercial(400, REFUS_JOUR_COUPURE);
  return jour;
}

type VersionLue = {
  id: string; planId: string; dateEffet: Date; baremeStandard: Prisma.JsonValue; baremeReduit: Prisma.JsonValue;
  objectifCaMensuel: Prisma.Decimal; primeObjectifCa: Prisma.Decimal; objectifMargeMensuel: Prisma.Decimal; primeObjectifMarge: Prisma.Decimal;
  primeSuiviAdministratif: Prisma.Decimal; createdAt: Date;
  recurrentAbonnementMode: string; recurrentAbonnementValeur: Prisma.Decimal | null; recurrentLocationMode: string; recurrentLocationValeur: Prisma.Decimal | null;
  retractationAnnuleCommission: boolean;
};

// Version rendue par l'API : date d'effet en AAAA-MM-JJ, montants en nombres, barèmes au format d'écriture (plafond null pour la
// dernière tranche).
export function versionLisible(v: VersionLue) {
  const montant = (d: Prisma.Decimal): number => decimalToNumber(d);
  return {
    id: v.id,
    dateEffet: jourDe(v.dateEffet),
    baremeStandard: serialiseBareme(parseBareme(v.baremeStandard)),
    baremeReduit: serialiseBareme(parseBareme(v.baremeReduit)),
    objectifCaMensuel: montant(v.objectifCaMensuel),
    primeObjectifCa: montant(v.primeObjectifCa),
    objectifMargeMensuel: montant(v.objectifMargeMensuel),
    primeObjectifMarge: montant(v.primeObjectifMarge),
    primeSuiviAdministratif: montant(v.primeSuiviAdministratif),
    recurrentAbonnementMode: v.recurrentAbonnementMode as ModeRecurrent,
    recurrentAbonnementValeur: v.recurrentAbonnementValeur === null ? null : montant(v.recurrentAbonnementValeur),
    recurrentLocationMode: v.recurrentLocationMode as ModeRecurrent,
    recurrentLocationValeur: v.recurrentLocationValeur === null ? null : montant(v.recurrentLocationValeur),
    retractationAnnuleCommission: v.retractationAnnuleCommission,
    createdAt: v.createdAt,
  };
}

// Jour civil de la société (AAAA-MM-JJ), qui borne les dates d'effet : au plus tôt le lendemain (Q-I-15, sous-lot I-2a-1).
export async function jourSociete(): Promise<string> {
  return jourCivilEntreprise(new Date(), (await getCompanySettings()).fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
}

// Jour AAAA-MM-JJ d'une colonne DATE (lue par Prisma à minuit UTC).
export function jourDe(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// Élément daté en vigueur un jour donné : le dernier dont la date d'effet est au plus ce jour (dates AAAA-MM-JJ, comparables en
// texte). Sert aux versions d'un plan comme aux attributions d'un commercial ; null avant la première.
export function enVigueur<T extends { dateEffet: string }>(elements: readonly T[], jour: string): T | null {
  let retenu: T | null = null;
  for (const e of elements) {
    if (e.dateEffet <= jour && (!retenu || e.dateEffet > retenu.dateEffet)) retenu = e;
  }
  return retenu;
}

// Désactivation d'un compte, retrait de « aussi commercial » ou changement de type qui lui fait quitter les commerciaux : ses
// attributions à venir (après le jour de la société) sont annulées dans la même transaction, et le journal le dit (règle 7 du
// cadrage #1080, validée par Nelson le 27-12-2026 à Q-I-11). L'attribution en vigueur reste : un fait générateur antérieur au
// départ reste dû (sous-lot I-2). Sans effet pour un compte qui reste un commercial actif.
export async function annulerAttributionsSiPlusCommercial(
  tx: Prisma.TransactionClient, req: AuthRequest,
  compte: { id: string; name: string; role: string; estCommercial: boolean | null; actif: boolean }, motif: string,
  etaitSuperAdmin = false,
): Promise<void> {
  if (compte.actif && isCommercialLike(compte)) return;
  const jour = await jourSociete();
  const aVenir = await tx.attributionPlanCommercial.findMany({
    where: { commercialId: compte.id, dateEffet: { gt: new Date(`${jour}T00:00:00.000Z`) } },
    select: { id: true, dateEffet: true, plan: { select: { nom: true } } },
    orderBy: { dateEffet: 'asc' },
  });
  if (!aVenir.length) return;
  // Refus à soi-même (audit des droits de #1081, R1) : un compte qui se retire lui-même des commerciaux n'annule pas ses propres
  // attributions à venir, que seul un autre super administrateur supprime ; la transaction de la route est annulée.
  if (req.user?.id === compte.id) throw new RefusPlanCommercial(403, REFUS_QUITTER_COMMERCIAUX_SOI);
  await tx.attributionPlanCommercial.deleteMany({ where: { id: { in: aVenir.map((a) => a.id) } } });
  await journaliserAdministration(tx, req, {
    domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: compte.id, cibleLibelle: compte.name,
    avant: { attributionsAVenir: aVenir.map((a) => ({ dateEffet: jourDe(a.dateEffet), plan: a.plan?.nom ?? null })) },
    detail: `Attributions de plan commercial à venir annulées : ${motif}.`,
    // Un super administrateur rétrogradé reste « concerné » : l'entrée suit la visibilité de celle du changement de type (audit
    // des droits de #1081, N6).
    concerneSuperAdmin: etaitSuperAdmin || isSuperAdminRole(compte.role),
  });
}
