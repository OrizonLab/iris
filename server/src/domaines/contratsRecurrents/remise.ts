import { entierDecimal } from '../../commun/montants';

// Prix d'une période et remise pour paiement d'avance des contrats récurrents (correctif des montants du lot (k)).
// Fonctions pures, sans base, en entiers exacts (BigInt) : un seul arrondi par montant, au centime le plus proche, demi
// au-dessus, quantité comprise avant l'arrondi (réponse « 9. A » du 28-11-2026, « 5. A » du 29-11-2026), comme
// `centimesProrataLigne` (commun/montants.ts). L'échéancier (echeancier.ts) et la fiche du contrat (routes.ts) s'en
// servent ; l'écran n'en a qu'un aperçu, pour l'affichage seul (client/src/lib/contratsRecurrents.ts).
//
// Règle appliquée (message de Nelson du 05-12-2026, « RÈGLE DES MONTANTS », mots cités) :
// - abonnement : « Le prix de base d'une ligne est toujours mensuel. » ; « Une remise dépend de la périodicité de
//   facturation du contrat : trimestrielle, semestrielle, annuelle. Aucune remise en mensuel. » ; « Prix d'une période =
//   prix mensuel × nombre de mois × (1 − remise), arrondi une seule fois. » ; « La remise ne s'applique qu'au terme « à
//   échoir » (paiement d'avance), jamais à terme échu. » ; « Sur le contrat, le prix de la période reste modifiable à la
//   main pour tomber sur un prix rond. La remise affichée est alors recalculée. » ; « L'écran montre toujours trois
//   chiffres : le prix mensuel de base, le prix de la période, et l'équivalent par mois. » ;
// - maintenance : « Le prix reste saisi par mois ou par an » ; « Sur une année entièrement couverte, le total fait pile le
//   prix annuel et la dernière facture de l'année porte l'écart, avec une mention de régularisation. » ;
// - commun : « Il ne doit plus exister de montant négatif. »
// Réponses de Nelson du 06-12-2026 aux questions du cadrage v2 (option recommandée de chacune) : prix saisi par unité, multiplié par
// la quantité puis arrondi une fois (Q2, Q9, option A) ; borne du prix saisi au prix mensuel × nombre de mois (Q3,
// option A) ; refus d'un prix annuel qui rendrait négative la régularisation d'une année entière (Q6, option B).

// Montant exact en centimes, sous forme de fraction numérateur / dénominateur (dénominateur strictement positif).
export type Fraction = { n: bigint; d: bigint };

export type ContratPourPrix = { type?: string; terme: string; periodiciteFacturationMois: number; tauxRemise?: unknown };
export type LignePourPrix = { quantite: unknown; prixUnitaireHt: unknown; periodePrix: string; prixPeriodeHt?: unknown };

// Périodicités qui ouvrent la remise pour paiement d'avance, en mois (« trimestrielle, semestrielle, annuelle »).
export const PERIODICITES_REMISABLES = [3, 6, 12] as const;

// Arrondi au centime le plus proche, demi au-dessus, d'un montant positif exprimé en fraction de centimes.
export const arrondiCentimes = (n: bigint, d: bigint): bigint => (2n * n + d) / (2n * d);

// Texte décimal exact d'une valeur Decimal (Prisma) ou d'un nombre, à l'échelle de sa colonne, pour un calcul en entiers.
export const texteDecimal = (v: unknown, decimales: number): string => (
  typeof v === 'object' && v !== null && typeof (v as { toFixed?: unknown }).toFixed === 'function'
    ? (v as { toFixed: (n: number) => string }).toFixed(decimales)
    : Number(v).toFixed(decimales));
// Valeur vide d'une colonne facultative (null en base, absente d'un objet de test).
const vide = (v: unknown) => v === null || v === undefined;
const milliemes = (quantite: unknown) => entierDecimal(texteDecimal(quantite, 3), 3);
const centimesDe = (montant: unknown) => entierDecimal(texteDecimal(montant, 2), 2);
const euros = (centimes: bigint) => Number(centimes) / 100;

// Contrat remisable : abonnement à échoir facturé par trimestre, semestre ou année. Lui seul porte une remise et des prix
// de période saisis (CHECK et déclencheurs en base).
export function contratRemisable(contrat: Pick<ContratPourPrix, 'type' | 'terme' | 'periodiciteFacturationMois'>): boolean {
  return contrat.type === 'ABONNEMENT' && contrat.terme === 'A_ECHOIR'
    && (PERIODICITES_REMISABLES as readonly number[]).includes(contrat.periodiciteFacturationMois);
}

// Taux de la société pour une périodicité (réglages Parametres.tauxRemise…), qui préremplit un contrat remisable à sa
// création ; null en mensuel, ou réglage vide.
export type RemisesSociete = { tauxRemiseTrimestrielle: number | null; tauxRemiseSemestrielle: number | null; tauxRemiseAnnuelle: number | null };
export function tauxRemiseSociete(remises: RemisesSociete, periodiciteFacturationMois: number): number | null {
  if (periodiciteFacturationMois === 3) return remises.tauxRemiseTrimestrielle;
  if (periodiciteFacturationMois === 6) return remises.tauxRemiseSemestrielle;
  if (periodiciteFacturationMois === 12) return remises.tauxRemiseAnnuelle;
  return null;
}

// Prix exact, non arrondi, d'une période entière d'une ligne « par mois », en centimes :
// - contrat remisable, prix saisi à la main : quantité × prix saisi d'une unité (Q9, option A) ;
// - contrat remisable, sinon : quantité × prix mensuel × nombre de mois × (1 − taux / 100), un taux vide valant 0 ;
// - contrat non remisable : quantité × prix mensuel × nombre de mois. Un prix saisi resté sur une ligne d'un contrat qui ne
//   serait plus remisable est ignoré (défense en profondeur : la base refuse ce cas, déclencheur contrat_recurrent_fige).
// Une période incomplète en vaut la part F / P (echeancier.ts), avant l'unique arrondi : la remise ou le prix saisi
// s'appliquent au prorata (Q4 et Q7, option A).
export function prixExactPeriode(ligne: Pick<LignePourPrix, 'quantite' | 'prixUnitaireHt' | 'prixPeriodeHt'>, contrat: ContratPourPrix): Fraction {
  const q = milliemes(ligne.quantite);
  const periodicite = BigInt(contrat.periodiciteFacturationMois);
  if (contratRemisable(contrat)) {
    if (!vide(ligne.prixPeriodeHt)) return { n: q * centimesDe(ligne.prixPeriodeHt), d: 1000n };
    const taux = vide(contrat.tauxRemise) ? 0n : centimesDe(contrat.tauxRemise); // en centièmes de pour cent
    return { n: q * centimesDe(ligne.prixUnitaireHt) * periodicite * (10000n - taux), d: 1000n * 10000n };
  }
  return { n: q * centimesDe(ligne.prixUnitaireHt) * periodicite, d: 1000n };
}

// Borne haute d'un prix de période saisi pour une unité : le prix mensuel × le nombre de mois de la période, exact au
// centime (Q3, option A : pas de majoration). Rend des centimes.
export const prixPeriodeMaximumCentimes = (prixUnitaireHt: unknown, periodiciteFacturationMois: number): bigint =>
  centimesDe(prixUnitaireHt) * BigInt(periodiciteFacturationMois);

// Les trois chiffres d'une ligne d'abonnement « par mois », et la remise affichée, calculés par le serveur pour la fiche :
// - prixMensuelBase : quantité × prix mensuel, au centime ;
// - prixPeriode : prix d'une période entière, au centime (prix saisi ou remise du contrat compris) ;
// - equivalentMensuel : prix de la période ÷ nombre de mois, au centime ;
// - remiseAffichee : 1 − prix de la période ÷ (quantité × prix mensuel × nombre de mois, au centime), en pour cent à deux
//   décimales ; null si cette base est nulle. Elle peut s'écarter du taux du contrat par l'arrondi.
// Montrés aussi quand ils sont égaux (mensuel ou contrat non remisable), par ligne et non pour le total du contrat (choix
// d'affichage par défaut, à confirmer). Rien pour une ligne de maintenance, ni pour une ligne « par an » d'abonnement déjà
// en base (données de test, règle 4 ; elle suit la règle de la maintenance à prix annuel) : tous les champs sont null.
export type PrixAffichesLigne = { prixMensuelBase: number | null; prixPeriode: number | null; equivalentMensuel: number | null; remiseAffichee: number | null };
export function prixAffichesLigne(ligne: LignePourPrix, contrat: ContratPourPrix): PrixAffichesLigne {
  if (contrat.type !== 'ABONNEMENT' || ligne.periodePrix !== 'MOIS') {
    return { prixMensuelBase: null, prixPeriode: null, equivalentMensuel: null, remiseAffichee: null };
  }
  const produit = milliemes(ligne.quantite) * centimesDe(ligne.prixUnitaireHt);
  const periodicite = BigInt(contrat.periodiciteFacturationMois);
  const exact = prixExactPeriode(ligne, contrat);
  const prixPeriode = arrondiCentimes(exact.n, exact.d);
  const base = arrondiCentimes(produit * periodicite, 1000n);
  return {
    prixMensuelBase: euros(arrondiCentimes(produit, 1000n)),
    prixPeriode: euros(prixPeriode),
    equivalentMensuel: euros(arrondiCentimes(prixPeriode, periodicite)),
    // (base − prix) × 10 000 ÷ base : centièmes de pour cent, arrondis demi au-dessus (le prix ne dépasse jamais la base).
    remiseAffichee: base === 0n ? null : Number(arrondiCentimes((base - prixPeriode) * 10000n, base)) / 100,
  };
}

// Fiche d'un contrat avec, pour chaque ligne, ses trois chiffres et sa remise affichée (GET /api/contrats-recurrents/:id).
export function ficheAvecPrixAffiches<L extends LignePourPrix, C extends ContratPourPrix & { lignes: L[] }>(contrat: C): C & { lignes: (L & PrixAffichesLigne)[] } {
  return { ...contrat, lignes: contrat.lignes.map((ligne) => ({ ...ligne, ...prixAffichesLigne(ligne, contrat) })) };
}

// --- Régularisation de fin d'année d'une ligne à prix annuel (maintenance) ---
// Sur une année civile entièrement couverte, facturée par mois, trimestre ou semestre, chaque période vaut sa part
// arrondie, arrondi(A × P / 12), et celle qui finit le 31-12 vaut arrondi(A) moins la somme des autres (echeancier.ts).
// Avec l'arrondi au plus proche, cette dernière devient négative pour quinze prix annuels de 0,06 € à 0,54 € au mois
// (0,10 € : onze mois à 0,01 €, le douzième à −0,01 €) et pour 0,02 € au trimestre ; aucun en semestriel. Q6, option B
// (retenue le 06-12-2026 ; une dernière période à 0,00 € reste admise, Q6-N) : la ligne, ou le changement de périodicité, qui le provoquerait est refusé (400) ; la base ne le
// vérifie pas (calcul pur), l'échéancier refuse de rendre un montant négatif (défense en profondeur).

// Régularisation d'une année entière pour X = quantité (millièmes) × prix unitaire (centimes), en millièmes de centime.
function regularisationAnnuelle(produit: bigint, periodiciteFacturationMois: number): bigint {
  const periodicite = BigInt(periodiciteFacturationMois);
  const part = arrondiCentimes(produit * periodicite, 12000n);
  return arrondiCentimes(produit, 1000n) - (12n / periodicite - 1n) * part;
}

// Vrai si la régularisation d'une année entièrement couverte serait négative pour le prix annuel A = quantité × prix
// unitaire et la périodicité P (en mois) ; faux en annuel, sans régularisation.
export function regularisationAnnuelleNegative(quantite: unknown, prixUnitaireHt: unknown, periodiciteFacturationMois: number): boolean {
  if (periodiciteFacturationMois >= 12 || 12 % periodiciteFacturationMois !== 0) return false;
  return regularisationAnnuelle(milliemes(quantite) * centimesDe(prixUnitaireHt), periodiciteFacturationMois) < 0n;
}

// Plus petit prix annuel, au centime, à partir duquel aucune régularisation n'est négative pour la périodicité : 0,55 € au
// mois, 0,03 € au trimestre (0 sans aucun cas). Au-delà de 72 000 / P² millièmes de centime, la régularisation est
// toujours positive ou nulle (chaque arrondi s'écarte d'un demi-centime au plus) : on ne cherche qu'en dessous.
const minimums = new Map<number, bigint>();
export function prixAnnuelMinimumCentimes(periodiciteFacturationMois: number): bigint {
  const connu = minimums.get(periodiciteFacturationMois);
  if (connu !== undefined) return connu;
  let minimum = 0n;
  if (periodiciteFacturationMois < 12 && 12 % periodiciteFacturationMois === 0) {
    for (let x = BigInt(Math.ceil(72000 / periodiciteFacturationMois ** 2)); x >= 0n; x -= 1n) {
      if (regularisationAnnuelle(x, periodiciteFacturationMois) < 0n) { minimum = (x + 1n + 999n) / 1000n; break; }
    }
  }
  minimums.set(periodiciteFacturationMois, minimum);
  return minimum;
}

const FACTURATION: Record<number, string> = { 1: 'mensuelle', 3: 'trimestrielle', 6: 'semestrielle', 12: 'annuelle' };
// Montant au format français, deux décimales (même forme que `formatMontantFacture` des factures, sans dépendre de ce domaine).
const montantLisible = (valeur: number) => `${valeur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
// Message du refus : le prix annuel en cause et le minimum de la périodicité.
export function messageRegularisationNegative(quantite: unknown, prixUnitaireHt: unknown, periodiciteFacturationMois: number): string {
  const prixAnnuel = euros(arrondiCentimes(milliemes(quantite) * centimesDe(prixUnitaireHt), 1000n));
  const minimum = euros(prixAnnuelMinimumCentimes(periodiciteFacturationMois));
  return `Avec une facturation ${FACTURATION[periodiciteFacturationMois] ?? `tous les ${periodiciteFacturationMois} mois`}, un prix annuel de ${montantLisible(prixAnnuel)} `
    + `(quantité × prix unitaire) rendrait négative la régularisation de fin d’année : à partir de ${montantLisible(minimum)} par an, `
    + 'aucune régularisation n’est négative pour cette périodicité.';
}
