import { PLAFOND_MONTANT, centimesProrataLigne } from '../../commun/montants';
import { ajouterJoursCivils, ajouterMoisUTC, dateSeuleEnJourCivil } from '../../commun/dates';
import { arrondiCentimes, contratRemisable, prixExactPeriode, texteDecimal } from './remise';

// Échéancier de facturation prévisionnel d'un contrat récurrent (lot (k), sous-lot K-1a-4 ; montants corrigés selon la
// règle de Nelson du 05-12-2026). Fonction pure des options et des lignes du contrat : rien n'est stocké ni facturé (la
// facture d'une échéance viendra avec K-1b) ; le montant d'une échéance ne sera figé qu'à la création de sa facture
// (principe 7 de la proposition du lot (k)).
//
// Règles décidées par Nelson (mots cités dans l'historique ; lectures retenues consignées, à corriger par Nelson si besoin) :
// - « L'année ne se compte plus au jour. » (05-12-2026 ; remplace les réponses « 1. B » et « 2. B » du 29-11-2026,
//   « 1. Oui, A, A » du 30-11-2026, points 1 et 2, et « 5 bis. A » du 28-11-2026 pour les abonnements) ;
// - périodes calées sur le calendrier civil : la première va du jour de début à la fin du mois, du trimestre, du semestre
//   ou de l'année civils, puis les périodes suivent le calendrier (28-11-2026 : question 2 « B », question 6 « C ») ;
// - une période entière vaut toujours le même montant ; « Une période incomplète (début ou fin en cours de période) est au
//   prorata des jours de cette période, jamais des jours de l'année. Exemple : du 15 au 31 mars, 17 jours sur 31. » :
//   F = somme, mois par mois, des jours couverts sur les jours du mois (Q4, option A, retenue par Nelson le 06-12-2026) ; ligne ajoutée
//   ou close en cours de période comprise (questions 8 et 11, « A ») ;
// - montant HT de la ligne arrondi au centime, d'un seul tenant, quantité comprise (question 9 « A » ; 29-11-2026, question
//   5 « A ») ;
// - abonnement (prix par mois seulement) : période de P mois = prix exact de la période (remise.ts : remise du contrat
//   remisable ou prix saisi à la main) × F / P, arrondi une fois ; la remise s'applique aussi au prorata (Q7, option A,
//   retenue le 06-12-2026) ; aucun rattrapage, aucune régularisation ;
// - maintenance, prix par mois : période entière arrondi(q × pu × P), incomplète arrondi(q × pu × F) ; prix par an
//   (A = q × pu) : période entière arrondi(A × P / 12), incomplète arrondi(A / 12 × F) ; sur une année civile entièrement
//   couverte par la ligne (après bornage par l'engagement) et facturée par mois, trimestre ou semestre, la période qui
//   finit le 31-12 vaut arrondi(A) moins la somme des autres périodes de l'année (« la dernière facture de l'année porte
//   l'écart, avec une mention de régularisation » ; année civile, confirmation du 28-11-2026 à 17:10:22 UTC). Une année
//   incomplète n'est pas régularisée (Q8, option A, retenue le 06-12-2026). Drapeau `regularisation` vrai seulement si ce
//   montant diffère de la part ordinaire (lecture retenue : la mention suit à K-1b) ;
// - une ligne « par an » d'abonnement déjà en base (données de test, règle 4) suit la règle de la maintenance à prix
//   annuel, sans remise ni prix saisi ;
// - aucun montant négatif : un prix annuel qui rendrait négative la régularisation est refusé à la saisie et au changement
//   de périodicité (remise.ts, Q6 option B) ; l'échéancier refuse de rendre un montant négatif (défense en profondeur) ;
// - fin de la facturation (29-11-2026, question 3) : sans reconduction tacite, à la fin de l'engagement (3a) ; avec
//   reconduction, ou sans engagement, jusqu'à la date de fin des lignes (3b ; question 7) ;
// - fin d'engagement : la veille du même jour, N mois plus tard, le jour étant ramené au dernier jour d'un mois plus court
//   (29-11-2026, question 6, « A » : le calcul des échéances des contrats de maintenance) ;
// - terme (NK-04) : à échoir, facture prévue au premier jour de la période ; échu, à son dernier jour.
// Chaque ligne d'échéance expose aussi, en vue de K-1b (N7 du contrôle de cohérence), `montantBaseHt`, le même calcul sans
// remise ni prix saisi, et `remiseHt` = `montantBaseHt` − `montantHt` ; hors d'un contrat remisable, ou pour une ligne à
// prix annuel, `montantBaseHt` = `montantHt` et `remiseHt` = 0.
//
// Choix d'affichage (choix par défaut, à confirmer) : un contrat annulé n'a pas d'échéancier ; ce qui court sans fin connue
// est calculé jusqu'à la fin de la période qui contient la fin du douzième mois civil après le mois du jour, ou de la date de
// début si elle est plus tardive. Montants hors taxes seulement : la TVA se calcule à la facture (K-1b).

export type ContratPourEcheancier = {
  statut: string;
  type?: string;
  tauxRemise?: unknown;
  dateDebut: Date | string;
  periodiciteFacturationMois: number;
  terme: string;
  dureeEngagementMois: number | null;
  reconductionTacite: boolean | null;
  // Date d'effet d'une résiliation notée (lot K-3a-2a) : dernier jour du service, inclus ; absente ou vide sans résiliation.
  resiliationEffetLe: Date | string | null;
  // Facturation jusqu'au terme (lot K-3a-3a) : le choix et le terme, notés avec la résiliation ; absents sans elle.
  resiliationJusquAuTerme?: boolean | null;
  resiliationTermeLe?: Date | string | null;
};

export type LignePourEcheancier = {
  id: string;
  ordre: number;
  designation: string;
  quantite: unknown;
  prixUnitaireHt: unknown;
  periodePrix: string;
  prixPeriodeHt?: unknown;
  tauxTva: unknown;
  dateDebut: Date | string;
  dateFin: Date | string | null;
};

export type LigneEcheance = {
  ligneId: string;
  ordre: number;
  designation: string;
  debut: string;
  fin: string;
  montantHt: number;
  montantBaseHt: number;
  remiseHt: number;
  tauxTva: number;
  regularisation: boolean;
};

export type PeriodeEcheancier = {
  debut: string;
  fin: string;
  dateFacturationPrevue: string;
  lignes: LigneEcheance[];
  totalHt: number;
};

export type Echeancier = {
  finEngagement: string | null;
  // Fin de la facturation du contrat (finFacturationContrat) ; `finResiliation` : la date d'effet d'une résiliation notée
  // (lot K-3a-2a), qui est alors cette fin.
  finFacturation: string | null;
  finResiliation: string | null;
  calculeJusquAu: string | null;
  sansFinConnue: boolean;
  periodes: PeriodeEcheancier[];
};

export class EcheancierHorsLimites extends Error {}
export const MESSAGE_MONTANT_NEGATIF = 'Montant d’échéance négatif : la régularisation de fin d’année d’une ligne à prix annuel serait négative.';

// Borne de sûreté du calcul, et non règle métier : au plus 1 200 périodes civiles parcourues, cent ans de facturation
// mensuelle. Une date de fin lointaine (31-12-9999, par exemple, que la clôture d'une ligne admet et qui ne se corrige plus)
// donnerait sinon un échéancier démesuré, recalculé à chaque lecture de la fiche ; il est refusé comme un montant hors limites.
export const PERIODES_MAX = 1200;
export const MESSAGE_ECHEANCIER_TROP_LONG = 'Échéancier trop long : plus de 1 200 périodes à calculer.';
// Dernier jour d'une date-seule à quatre chiffres (`dateIsoStricte` n'admet pas d'année au-delà de 9999) : l'horizon et la fin
// d'engagement s'y arrêtent. Le jour suivant s'écrirait « +010000-01-01 », qui se classe avant toute date AAAA-MM-JJ (audit
// des droits de #718, R1).
const DERNIER_JOUR_CALENDRIER = '9999-12-31';

const PLAFOND_CENTIMES = BigInt(Math.round(PLAFOND_MONTANT * 100));
const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const annee = (j: string) => Number(j.slice(0, 4));
const mois = (j: string) => Number(j.slice(5, 7));
const max = (a: string, b: string) => (a > b ? a : b);
const min = (a: string, b: string) => (a < b ? a : b);
const finDuMois = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
const joursDuMois = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const joursEntre = (debut: string, fin: string) => Math.round((enDate(fin).getTime() - enDate(debut).getTime()) / 86400000) + 1;
const euros = (centimes: bigint) => Number(centimes) / 100;

// Bloc civil de `periodicite` mois qui contient le jour : janvier à décembre découpés en blocs de 1, 3, 6 ou 12 mois.
// Exporté pour les tests du découpage (témoin) ; depuis le lot CR-S3, la borne de l'ajout d'une ligne ne s'en sert plus
// (fin_bloc_civil retirée de la base).
export function blocCivil(j: string, periodicite: number): { debut: string; fin: string } {
  const a = annee(j);
  const premierMois = Math.floor((mois(j) - 1) / periodicite) * periodicite + 1;
  const dernierMois = premierMois + periodicite - 1;
  return { debut: `${a}-${String(premierMois).padStart(2, '0')}-01`, fin: finDuMois(a, dernierMois) };
}

// Fin d'engagement : veille du même jour, N mois après la date de début (question 6, « A »).
export function finEngagement(dateDebut: Date | string, dureeEngagementMois: number | null): string | null {
  if (!dureeEngagementMois) return null;
  const anniversaire = ajouterMoisUTC(enDate(jour(dateDebut)), dureeEngagementMois);
  if (anniversaire.getUTCFullYear() > 9999) return DERNIER_JOUR_CALENDRIER;
  return ajouterJoursCivils(anniversaire.toISOString().slice(0, 10), -1);
}

// Fin de la facturation du contrat, seule borne que lisent l'échéancier, la facture d'une échéance, la facturation automatique,
// la clôture et les augmentations : la plus proche de la fin de l'engagement sans reconduction tacite (question 3a) et de la
// date d'effet d'une résiliation notée (lot K-3a-2a ; réponse de Nelson du 22-12-2026, « Oui, la date d'effet arrête tout »).
// null : aucune des deux.
export function finFacturationContrat(contrat: Pick<ContratPourEcheancier, 'dateDebut' | 'dureeEngagementMois' | 'reconductionTacite' | 'resiliationEffetLe'>): string | null {
  const engagement = contrat.reconductionTacite === false ? finEngagement(contrat.dateDebut, contrat.dureeEngagementMois) : null;
  const resiliation = contrat.resiliationEffetLe ? jour(contrat.resiliationEffetLe) : null;
  return engagement && resiliation ? min(engagement, resiliation) : (engagement ?? resiliation);
}

// Borne des sommes dues d'une résiliation notée (lot K-3a-3a ; B5 du contrôle du cadrage, N19) : le terme de l'engagement
// quand la résiliation est notée avec la facturation jusqu'au terme, sinon sa date d'effet ; null sans résiliation. La date
// d'effet arrête toujours l'échéancier (finFacturationContrat) ; la borne décide de ce qui reste dû : facture de l'engagement
// restant entre les deux, part à créditer au-delà (avoir de résiliation, liste des périodes facturées au-delà, clôture).
export function borneSommesDues(contrat: Pick<ContratPourEcheancier, 'resiliationEffetLe' | 'resiliationJusquAuTerme' | 'resiliationTermeLe'>): string | null {
  if (!contrat.resiliationEffetLe) return null;
  if (contrat.resiliationJusquAuTerme && contrat.resiliationTermeLe) return jour(contrat.resiliationTermeLe);
  return jour(contrat.resiliationEffetLe);
}

// Dernier jour facturé d'une ligne : sa date de fin, bornée par la fin de la facturation du contrat (finFacturationContrat).
// null : la ligne court sans fin connue. Une ligne retirée (aucun jour couvert) ou entièrement hors de cette borne n'a aucun
// jour facturé (`debut` > `fin`).
export function intervalleFactureLigne(contrat: ContratPourEcheancier, ligne: Pick<LignePourEcheancier, 'dateDebut' | 'dateFin'>): { debut: string; fin: string | null } {
  const finContrat = finFacturationContrat(contrat);
  const debut = max(jour(ligne.dateDebut), jour(contrat.dateDebut));
  const finLigne = ligne.dateFin ? jour(ligne.dateFin) : null;
  const fin = finLigne && finContrat ? min(finLigne, finContrat) : (finLigne ?? finContrat);
  return { debut, fin };
}

// Dernier jour facturé du contrat (question 4 « C » : un contrat ne se clôt qu'une fois ce jour atteint).
// null : une ligne court sans fin connue ; '' : aucune ligne n'a de jour facturé.
export function dernierJourFacture(contrat: ContratPourEcheancier, lignes: Pick<LignePourEcheancier, 'dateDebut' | 'dateFin'>[]): string | null {
  let dernier = '';
  for (const ligne of lignes) {
    const intervalle = intervalleFactureLigne(contrat, ligne);
    if (intervalle.fin === null) return null;
    if (intervalle.debut <= intervalle.fin) dernier = max(dernier, intervalle.fin);
  }
  return dernier;
}

// Fraction exacte d'un prix mensuel pour [debut, fin] : somme, mois par mois, des jours couverts sur les jours du mois.
// Exportée pour le test qui la compare au texte de l'état des périodes à cheval (administration/etatPeriodesACheval.ts).
export function fractionMensuelle(debut: string, fin: string): [bigint, bigint] {
  let numerateur = 0n;
  let denominateur = 1n;
  let curseur = debut;
  while (curseur <= fin) {
    const a = annee(curseur);
    const m = mois(curseur);
    const finMois = min(finDuMois(a, m), fin);
    const couverts = BigInt(joursEntre(curseur, finMois));
    const joursMois = BigInt(joursDuMois(a, m));
    numerateur = numerateur * joursMois + couverts * denominateur;
    denominateur *= joursMois;
    if (finMois >= fin) break; // même raison que la boucle des périodes : pas de lendemain du 31-12-9999
    curseur = ajouterJoursCivils(finMois, 1);
  }
  return [numerateur, denominateur];
}

export function calculerEcheancier(contrat: ContratPourEcheancier, lignes: LignePourEcheancier[], aujourdhui: string): Echeancier {
  const engagement = finEngagement(contrat.dateDebut, contrat.dureeEngagementMois);
  const finFacturation = finFacturationContrat(contrat);
  const finResiliation = contrat.resiliationEffetLe ? jour(contrat.resiliationEffetLe) : null;
  const vide = (calculeJusquAu: string | null, sansFinConnue: boolean): Echeancier => ({ finEngagement: engagement, finFacturation, finResiliation, calculeJusquAu, sansFinConnue, periodes: [] });
  if (contrat.statut === 'ANNULE') return vide(null, false);
  const periodicite = contrat.periodiciteFacturationMois;
  const debutContrat = jour(contrat.dateDebut);

  const facturees = lignes
    .map((ligne) => ({ ligne, ...intervalleFactureLigne(contrat, ligne) }))
    .filter((l) => l.fin === null || l.debut <= l.fin)
    .sort((a, b) => a.ligne.ordre - b.ligne.ordre);
  if (facturees.length === 0) return vide(null, false);

  const sansFinConnue = facturees.some((l) => l.fin === null);
  let horizon: string;
  if (sansFinConnue) {
    const base = max(aujourdhui, debutContrat);
    const totalMois = annee(base) * 12 + (mois(base) - 1) + 12;
    const anneeFin = Math.floor(totalMois / 12);
    horizon = anneeFin > 9999 ? DERNIER_JOUR_CALENDRIER : blocCivil(finDuMois(anneeFin, (totalMois % 12) + 1), periodicite).fin;
  } else {
    horizon = facturees.reduce((dernier, l) => max(dernier, l.fin as string), '');
  }

  // Centimes déjà prévus pour chaque ligne à prix annuel, par année civile (régularisation de la période qui finit le 31-12).
  const remisable = contratRemisable(contrat);
  const cumulAnnuel = new Map<string, bigint>();
  const periodes: PeriodeEcheancier[] = [];
  let debutPeriode = debutContrat;
  let parcourues = 0;
  while (debutPeriode <= horizon) {
    parcourues += 1;
    if (parcourues > PERIODES_MAX) throw new EcheancierHorsLimites(MESSAGE_ECHEANCIER_TROP_LONG);
    const bloc = blocCivil(debutPeriode, periodicite);
    const finPeriode = min(bloc.fin, horizon);
    const lignesPeriode: LigneEcheance[] = [];
    let totalCentimes = 0n;
    for (const { ligne, debut, fin } of facturees) {
      const s = max(debut, debutPeriode);
      const e = min(fin ?? horizon, finPeriode);
      if (s > e) continue;
      const quantite = texteDecimal(ligne.quantite, 3);
      const prix = texteDecimal(ligne.prixUnitaireHt, 2);
      // Part F de la période, en mois (P pour une période civile entière).
      const [n, d] = fractionMensuelle(s, e);
      let centimes: bigint;
      let baseCentimes: bigint;
      let regularisation = false;
      if (ligne.periodePrix === 'MOIS') {
        // Prix exact de la période entière × F / P, arrondi une fois (remise et prix saisi : contrat remisable seulement).
        const exact = prixExactPeriode(ligne, contrat);
        centimes = arrondiCentimes(exact.n * n, exact.d * d * BigInt(periodicite));
        baseCentimes = remisable ? centimesProrataLigne(quantite, prix, n, d) : centimes;
      } else {
        // Prix annuel A = q × pu : A / 12 × F, arrondi une fois.
        centimes = centimesProrataLigne(quantite, prix, n, 12n * d);
        const a = annee(s);
        const cle = `${ligne.id}:${a}`;
        const dejaPrevus = cumulAnnuel.get(cle) ?? 0n;
        // Année civile entièrement couverte par la ligne, facturée par mois, trimestre ou semestre : la période qui finit le
        // 31-12 porte l'écart d'arrondi, pour que l'année fasse pile arrondi(A).
        const anneeEntiere = debut <= `${a}-01-01` && (fin === null || fin >= `${a}-12-31`);
        if (periodicite < 12 && anneeEntiere && e === `${a}-12-31`) {
          const regularise = centimesProrataLigne(quantite, prix, 1n, 1n) - dejaPrevus;
          regularisation = regularise !== centimes;
          centimes = regularise;
        }
        cumulAnnuel.set(cle, dejaPrevus + centimes);
        baseCentimes = centimes;
      }
      if (centimes < 0n) throw new EcheancierHorsLimites(MESSAGE_MONTANT_NEGATIF);
      if (centimes > PLAFOND_CENTIMES || baseCentimes > PLAFOND_CENTIMES) throw new EcheancierHorsLimites('Montant d’échéance hors des limites acceptées.');
      totalCentimes += centimes;
      lignesPeriode.push({
        ligneId: ligne.id, ordre: ligne.ordre, designation: ligne.designation, debut: s, fin: e,
        montantHt: euros(centimes), montantBaseHt: euros(baseCentimes), remiseHt: euros(baseCentimes - centimes),
        tauxTva: Number(String(ligne.tauxTva)), regularisation,
      });
    }
    if (lignesPeriode.length > 0) {
      if (totalCentimes > PLAFOND_CENTIMES) throw new EcheancierHorsLimites('Montant d’échéance hors des limites acceptées.');
      periodes.push({
        debut: debutPeriode, fin: finPeriode,
        dateFacturationPrevue: contrat.terme === 'A_ECHOIR' ? debutPeriode : finPeriode,
        lignes: lignesPeriode, totalHt: euros(totalCentimes),
      });
    }
    // Dernière période atteinte : on s'arrête sur sa fin, sans calculer le lendemain, qui pour le 31-12-9999 s'écrirait
    // « +010000-01-01 » et se classerait avant toute date AAAA-MM-JJ (la boucle ne finirait pas).
    if (bloc.fin >= horizon) break;
    debutPeriode = ajouterJoursCivils(bloc.fin, 1);
  }
  return { finEngagement: engagement, finFacturation, finResiliation, calculeJusquAu: horizon, sansFinConnue, periodes };
}
