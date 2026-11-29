import { PLAFOND_MONTANT, centimesProrataLigne } from '../../commun/montants';
import { ajouterJoursCivils, ajouterMoisUTC, dateSeuleEnJourCivil } from '../../commun/dates';

// Échéancier de facturation prévisionnel d'un contrat récurrent (lot (k), sous-lot K-1a-4). Fonction pure des options
// et des lignes du contrat : rien n'est stocké ni facturé (la facture d'une échéance viendra avec K-1b, après QK-01) ;
// le montant d'une échéance ne sera figé qu'à la création de sa facture (principe 7 de la proposition du lot (k)).
//
// Règles décidées par Nelson (mots cités dans l'historique ; lectures retenues consignées, à corriger par Nelson si besoin) :
// - périodes calées sur le calendrier civil : la première va du jour de début à la fin du mois, du trimestre, du semestre
//   ou de l'année civils, puis les périodes suivent le calendrier (28-11-2026 : question 2 « B », question 6 « C ») ;
// - dernière période incomplète, ligne ajoutée ou close en cours de période : au prorata des jours (questions 8 et 11, « A ») ;
// - montant HT de la ligne arrondi au centime, d'un seul tenant, quantité comprise (question 9 « A » ; 29-11-2026, question 5 « A ») ;
// - prix par mois ou par an (question 5 bis « A ») : un prix mensuel se facture tel quel, un mois incomplet au prorata de
//   ses jours (lecture retenue, montrée à Nelson le 29-11-2026 dans la question 1) ;
// - prix annuel (29-11-2026, questions 1 et 2, « B ») : une période civile entière vaut sa part en mois (1/12, 3/12, 6/12,
//   12/12) ; une période incomplète vaut ses jours sur les jours de l'année (365 ou 366) ; la dernière facture de la ligne
//   dans chaque année civile, qui est aussi sa dernière tout court, rattrape l'écart avec le total de l'année compté au jour
//   (jours couverts sur jours de l'année ; le prix entier pour une année complète) (« Facture qui rattrape », 28-11-2026) ;
// - fin de la facturation (29-11-2026, question 3) : sans reconduction tacite, à la fin de l'engagement (3a) ; avec
//   reconduction, ou sans engagement, jusqu'à la date de fin des lignes (3b ; question 7) ;
// - fin d'engagement : la veille du même jour, N mois plus tard, le jour étant ramené au dernier jour d'un mois plus court
//   (29-11-2026, question 6, « A » : le calcul des échéances des contrats de maintenance) ;
// - terme (NK-04) : à échoir, facture prévue au premier jour de la période ; échu, à son dernier jour.
//
// Choix d'affichage (choix par défaut, à confirmer) : un contrat annulé n'a pas d'échéancier ; ce qui court sans fin connue
// est calculé jusqu'à la fin de la période qui contient la fin du douzième mois civil après le mois du jour, ou de la date de
// début si elle est plus tardive. Montants hors taxes seulement : la TVA se calcule à la facture (K-1b).

export type ContratPourEcheancier = {
  statut: string;
  dateDebut: Date | string;
  periodiciteFacturationMois: number;
  terme: string;
  dureeEngagementMois: number | null;
  reconductionTacite: boolean | null;
};

export type LignePourEcheancier = {
  id: string;
  ordre: number;
  designation: string;
  quantite: unknown;
  prixUnitaireHt: unknown;
  periodePrix: string;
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
  tauxTva: number;
  rattrapage: boolean;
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
  finFacturation: string | null;
  calculeJusquAu: string | null;
  sansFinConnue: boolean;
  periodes: PeriodeEcheancier[];
};

export class EcheancierHorsLimites extends Error {}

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
const joursDeLAnnee = (a: number) => ((a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 366 : 365);
const joursEntre = (debut: string, fin: string) => Math.round((enDate(fin).getTime() - enDate(debut).getTime()) / 86400000) + 1;
const euros = (centimes: bigint) => Number(centimes) / 100;
// Texte décimal exact d'une valeur Decimal (Prisma) ou d'un nombre, pour le calcul en entiers de `centimesProrataLigne`.
const texteDecimal = (v: unknown, decimales: number): string => (
  typeof v === 'object' && v !== null && typeof (v as { toFixed?: unknown }).toFixed === 'function'
    ? (v as { toFixed: (n: number) => string }).toFixed(decimales)
    : Number(v).toFixed(decimales));

// Bloc civil de `periodicite` mois qui contient le jour : janvier à décembre découpés en blocs de 1, 3, 6 ou 12 mois.
function blocCivil(j: string, periodicite: number): { debut: string; fin: string } {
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

// Dernier jour facturé d'une ligne : sa date de fin, bornée par la fin de l'engagement sans reconduction (question 3a).
// null : la ligne court sans fin connue. Une ligne retirée (aucun jour couvert) ou entièrement hors de l'engagement
// sans reconduction n'a aucun jour facturé (`debut` > `fin`).
export function intervalleFactureLigne(contrat: ContratPourEcheancier, ligne: Pick<LignePourEcheancier, 'dateDebut' | 'dateFin'>): { debut: string; fin: string | null } {
  const finContrat = contrat.reconductionTacite === false ? finEngagement(contrat.dateDebut, contrat.dureeEngagementMois) : null;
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
function fractionMensuelle(debut: string, fin: string): [bigint, bigint] {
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
  const finFacturation = contrat.reconductionTacite === false ? engagement : null;
  const vide = (calculeJusquAu: string | null, sansFinConnue: boolean): Echeancier => ({ finEngagement: engagement, finFacturation, calculeJusquAu, sansFinConnue, periodes: [] });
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

  // Centimes déjà prévus pour chaque ligne à prix annuel, par année civile (rattrapage de sa dernière facture de l'année).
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
      const finReelle = fin;
      const s = max(debut, debutPeriode);
      const e = min(finReelle ?? horizon, finPeriode);
      if (s > e) continue;
      const quantite = texteDecimal(ligne.quantite, 3);
      const prix = texteDecimal(ligne.prixUnitaireHt, 2);
      let centimes: bigint;
      let rattrapage = false;
      if (ligne.periodePrix === 'MOIS') {
        const [n, d] = fractionMensuelle(s, e);
        centimes = centimesProrataLigne(quantite, prix, n, d);
      } else {
        const a = annee(s);
        const entiere = s === bloc.debut && e === bloc.fin;
        centimes = entiere
          ? centimesProrataLigne(quantite, prix, BigInt(periodicite), 12n)
          : centimesProrataLigne(quantite, prix, BigInt(joursEntre(s, e)), BigInt(joursDeLAnnee(a)));
        const finAnnee = `${a}-12-31`;
        const cle = `${ligne.id}:${a}`;
        const dejaPrevus = cumulAnnuel.get(cle) ?? 0n;
        // Dernière facture de la ligne dans l'année : la période atteint le 31 décembre ou le dernier jour facturé de la ligne.
        if (e === (finReelle === null ? finAnnee : min(finAnnee, finReelle))) {
          const debutAnnee = max(debut, `${a}-01-01`);
          const finCouverte = finReelle === null ? finAnnee : min(finAnnee, finReelle);
          const totalAnnee = centimesProrataLigne(quantite, prix, BigInt(joursEntre(debutAnnee, finCouverte)), BigInt(joursDeLAnnee(a)));
          const rattrape = totalAnnee - dejaPrevus;
          rattrapage = rattrape !== centimes;
          centimes = rattrape;
        }
        cumulAnnuel.set(cle, dejaPrevus + centimes);
      }
      if (centimes > PLAFOND_CENTIMES || -centimes > PLAFOND_CENTIMES) throw new EcheancierHorsLimites('Montant d’échéance hors des limites acceptées.');
      totalCentimes += centimes;
      lignesPeriode.push({
        ligneId: ligne.id, ordre: ligne.ordre, designation: ligne.designation, debut: s, fin: e,
        montantHt: euros(centimes), tauxTva: Number(String(ligne.tauxTva)), rattrapage,
      });
    }
    if (lignesPeriode.length > 0) {
      if (totalCentimes > PLAFOND_CENTIMES || -totalCentimes > PLAFOND_CENTIMES) throw new EcheancierHorsLimites('Montant d’échéance hors des limites acceptées.');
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
  return { finEngagement: engagement, finFacturation, calculeJusquAu: horizon, sansFinConnue, periodes };
}
