import { Prisma, type RegularisationCommission } from '@prisma/client';
import { prisma } from '../../db';
import { dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { nombreDecimalNonNegatif } from '../../commun/validation';

// ---------------------------------------------------------------------------
// Régularisations motivées des commissions (lot (i), sous-lot I-2b-2a ; cadrage d'I-2b, version 3, § 3.11, #1080, commentaire
// 8145394636, et version 4, commentaire 8149529018). Réponse de Nelson du 27-12-2026 à Q-I-4 (« Arrêté, puis complément ou
// correction ») ; réserve 1 du lot et R-I2b-1 (aide), R-1100-2 b (seconde aide) de l'avis de l'expert-comptable.
// Une régularisation non figée appartient au mois ouvert (celui qui suit le dernier arrêté) ; l'arrêté de ce mois la fige sur
// le relevé de son commercial, annulée ou non (choix par défaut, à confirmer). Fonctions de lecture et de validation ; les routes
// sont dans regularisationRoutes.ts.
// ---------------------------------------------------------------------------

type Client = Prisma.TransactionClient | typeof prisma;

// Aides de la saisie (cadrage, version 3, § 3.11 ; textes de R-I2b-1 et de R-1100-2 b), rendues par la liste et la saisie pour les
// écrans d'I-3, qui les reprendront au relevé (R-1104-3 a de l'avis sur #1104).
export const AIDE_REGULARISATION_NEGATIVE = 'Régularisation négative : à réserver à la correction d\'une erreur ou à l\'application d\'une clause du contrat de travail ; jamais une sanction (C. trav. L. 1331-2). Iris ne vérifie pas les limites des retenues sur salaire, que la paie applique.';
export const AIDE_REGULARISATION_AVOIRS = 'Les avoirs partiels émis avant l\'arrêté sur les factures du chantier et de l\'intervention issue de son devis sont déjà déduits de la base. Une régularisation ne sert que pour un autre cas, par exemple un avoir émis après l\'arrêté.';
// Mois d'origine facultatif (cadrage, version 4, § 2.2) : troisième aide, texte de R-1104-2 (option B) de l'avis sur #1104.
export const AIDE_REGULARISATION_MOIS_ORIGINE = 'Indiquez le mois d\'origine quand la régularisation corrige un mois arrêté : la paie et la clôture des comptes la rattachent à cette période.';
// Affaire tardive en perte (I-2b-2b) : quatrième aide, texte de l'option (A) de R-1106-1 de l'avis sur #1106, confirmée par Nelson
// le 28-12-2026 (« Oui, ne pas la régulariser », #1080, commentaire 8161952880) : la perte figée reste dans le recalcul de son
// mois d'origine ; une régularisation la déduirait deux fois.
export const AIDE_REGULARISATION_PERTE_TARDIVE = 'Une affaire tardive en perte ne se régularise pas : elle reste dans le recalcul de son mois d\'origine et réduit les compléments suivants de ce mois. Une régularisation qui reprendrait le trop-versé serait déduite une seconde fois par ces compléments.';
export const AIDES_REGULARISATION = [AIDE_REGULARISATION_NEGATIVE, AIDE_REGULARISATION_AVOIRS, AIDE_REGULARISATION_MOIS_ORIGINE, AIDE_REGULARISATION_PERTE_TARDIVE] as const;

export const REFUS_REGULARISATION_SOI = 'Vous ne pouvez pas régulariser vos propres commissions : un autre super administrateur le fait.';
export const REFUS_ANNULATION_REGULARISATION_SOI = 'Vous ne pouvez pas annuler une régularisation de vos propres commissions : un autre super administrateur le fait.';
export const REFUS_REGULARISATION_AVANT_ARRETE = 'Aucun mois n\'est encore arrêté : une régularisation se saisit après le premier arrêté et va au mois ouvert.';
export const REFUS_REGULARISATION_COMMERCIAL = 'Ce compte n\'est pas un commercial et n\'a jamais eu de plan commercial ni de relevé.';
export const REFUS_REGULARISATION_MONTANT = 'Montant invalide : un montant non nul, positif ou négatif, au centime.';
export const REFUS_REGULARISATION_MOTIF = 'Le motif est obligatoire (500 caractères au plus).';
export const REFUS_REGULARISATION_JOUR = 'La date de la régularisation est attendue au format JJ-MM-AAAA, au plus tard aujourd\'hui.';
export const REFUS_REGULARISATION_CHANTIER = 'Chantier introuvable.';
// Sans format écrit (cadrage d'I-3, version 2, I-3b : l'écran affiche les mois en MM-AAAA et contrôle sa propre saisie ; l'API
// attend la clé AAAA-MM).
export const REFUS_REGULARISATION_MOIS_ORIGINE = 'Le mois d\'origine doit être un mois arrêté ou réputé arrêté.';
export const REFUS_REGULARISATION_FIGEE = 'Cette régularisation est figée par l\'arrêté de son mois : elle ne s\'annule plus.';
export const REFUS_REGULARISATION_DEJA_ANNULEE = 'Cette régularisation est déjà annulée.';
export const REGULARISATION_INTROUVABLE = 'Régularisation introuvable.';

export class RefusRegularisation extends Error {
  constructor(public statut: number, message: string) {
    super(message);
  }
}

// Montant signé au centime, dix chiffres avant la virgule au plus (colonne DECIMAL(12,2)), jamais nul ; virgule ou point.
export function lireMontantRegularisation(valeur: unknown): Prisma.Decimal {
  const texte = typeof valeur === 'number' ? String(valeur) : typeof valeur === 'string' ? valeur.trim() : '';
  const negatif = texte.startsWith('-');
  const chiffres = negatif ? texte.slice(1) : texte;
  // Aucun blanc entre le signe et les chiffres (« - 5 » refusé) : la règle commune retire les blancs de bord.
  if (chiffres !== chiffres.trim() || nombreDecimalNonNegatif(chiffres, 10) === null) throw new RefusRegularisation(400, REFUS_REGULARISATION_MONTANT);
  return new Prisma.Decimal(`${negatif ? '-' : ''}${chiffres.replace(',', '.')}`);
}

// Motif : texte non vide, 500 caractères au plus (comptés en points de code, comme char_length en base).
export function lireMotifRegularisation(valeur: unknown): string {
  const motif = typeof valeur === 'string' ? valeur.trim() : '';
  if (!motif || [...motif].length > 500) throw new RefusRegularisation(400, REFUS_REGULARISATION_MOTIF);
  return motif;
}

// Date saisie (JJ-MM-AAAA, ou AAAA-MM-JJ des champs natifs), au plus tard le jour de la société ; rendue en AAAA-MM-JJ.
export function lireJourRegularisation(valeur: unknown, aujourdhui: string): string {
  const iso = typeof valeur === 'string' && valeur.trim().length <= 10 ? dateIsoStricte(valeur.trim()) : null;
  if (!iso || iso.slice(0, 10) > aujourdhui) throw new RefusRegularisation(400, REFUS_REGULARISATION_JOUR);
  return iso.slice(0, 10);
}

// Total des régularisations non annulées.
export const totalRegularisations = (liste: readonly Pick<RegularisationCommission, 'montant' | 'annuleeLe'>[]): Prisma.Decimal =>
  liste.filter((r) => !r.annuleeLe).reduce((s, r) => s.plus(r.montant), new Prisma.Decimal(0));

// Régularisations non figées (celles du mois ouvert), d'un commercial ou de tous, dans l'ordre de saisie.
export function regularisationsOuvertes(client: Client = prisma, commercialId?: string) {
  return client.regularisationCommission.findMany({
    where: { releveId: null, ...(commercialId ? { commercialId } : {}) }, orderBy: [{ creeLe: 'asc' }, { id: 'asc' }],
  });
}

// Forme rendue par l'API (lecture du mois, liste, saisie) : montant en nombre, jour AAAA-MM-JJ, annulation et figement.
export function regularisationLue(r: RegularisationCommission) {
  return {
    id: r.id, commercial: { id: r.commercialId, name: r.commercialNom }, montant: Number(r.montant.toString()), motif: r.motif,
    jour: dateSeuleEnJourCivil(r.jour), chantier: r.chantierId ? { id: r.chantierId, nom: r.chantierNom ?? '' } : null, moisOrigine: r.moisOrigine,
    auteur: r.auteurNom, creeLe: r.creeLe.toISOString(),
    annulation: r.annuleeLe ? { le: r.annuleeLe.toISOString(), par: r.annuleeParNom ?? '', motif: r.motifAnnulation ?? '' } : null,
    figee: r.releveId !== null,
  };
}
