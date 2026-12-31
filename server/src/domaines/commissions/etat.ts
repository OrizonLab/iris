import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, dateSeuleEnJourCivil, jourCivilEntreprise } from '../../commun/dates';
import { type LigneExercice, exerciceDe, listeExercices, statutExercice } from '../administration/exercices';
import { getCompanySettings } from '../administration/metier';
import { jourDe } from '../plansCommerciaux/metier';
import { auCentime } from './bareme';
import { type FaitGenerateur, joursDesAffaires } from './affaires';
import { type ArreteResume, TARDIVE, bornesMoisOuvert, bornesMoisRepute, moisDeLAffaire, moisOuvert, statutMois } from './arretes';
import { AVERTISSEMENT_SANS_FAIT_GENERATEUR, type AffaireCalculee, type Version, alertesRemplacement, calculerCompte, calculerMoisExact } from './calcul';
import { type ContratCompte } from './contrats';
import { type ContratEtat, type ContratSansMontantEtat, type GroupeEtat, type RegleEtat, contratsDuCalcul, contratsFiges, contratsSansCommercial, moisDesContrats, ordreContrats } from './etatContrats';
import { lireArretes } from './releve';

// ---------------------------------------------------------------------------
// État des commissions acquises à une date (lot (i), sous-lot I-3c-3a ; cadrage d'I-3c-3, version 2, #1080, commentaire
// 8177113281 ; avis de l'expert-comptable sur la version 1, commentaire 8177035121, réserves R-I3c3-1 à 4). Lecture seule, pour
// aider le cabinet de la société à estimer les charges à payer à la clôture d'un exercice : Iris ne passe aucune écriture, ne
// connaît pas la paie et ne calcule ni charges sociales ni congés payés.
// - Unités de montant (R-I3c3-3, E6) : commission du mois M (arrondie une fois au centime : relevé figé repris tel quel, ou calcul
//   indicatif), complément d'origine O, régularisation ; les totaux en sont la somme, jamais celle des parts d'affaires. La part
//   d'une affaire tardive est une information : le montant dû est le complément.
// - Rattachement : M ; O pour un complément ; le mois d'origine d'une régularisation, à défaut sa date. Mois dû : M, ou le mois
//   du relevé qui a figé le complément ou la régularisation, ou le premier mois ouvert.
// - Unité retenue (R-I3c3-1, recommandation (c)) : rattachement qui commence au plus tard à la date et qui chevauche l'exercice de
//   la date, ou dont le mois dû n'est pas arrêté à la date ; « exercice antérieur » si le rattachement finit avant le premier jour
//   de l'exercice. Sans exercice qui contienne la date : seules les unités non arrêtées à la date, avec un avertissement.
// - Arrêtée à la date : jour civil de création de l'arrêté du mois dû (fuseau de la société) au plus tard à la date ; groupes
//   « arrêté au plus tard à la date », « arrêté après la date », « non arrêté » (R-I3c3-4, E5).
// - Mois à cheval sur le premier jour de l'exercice : repris entier, son montant étant une seule créance (Q-I-14) et le relevé
//   l'unité de la paie (E6) ; ses affaires antérieures sont marquées (lecture de Claude Code, soumise à l'avis sur la PR).
// - Mois à cheval sur la date (R-I3c3-2, E2, E3) : part du mois (toutes les affaires connues du mois) et part à la date (mêmes
//   versions, barèmes, bases et répartition, sur les seules affaires dont le fait générateur tombe au plus tard à la date) ; deux
//   montants arrondis une fois chacun, primes exclues ; primes listées à part avec leurs données, sans prorata.
// - Affaire figée : jour et fait générateur figés, noms du relevé ; elle reste même si son chantier est annulé ensuite. Une
//   affaire non figée annulée n'entre pas (joursDesAffaires, affairesDuMois).
// - Affaire comptée dans un mois qui commence après son jour (fait générateur changé après un arrêté : premier mois ouvert, sans
//   complément) : son mois est retenu dès qu'elle tombe au plus tard à la date, comme un mois à cheval (R1 du contrôle de
//   cohérence de #1125).
// - Complément dont aucune affaire comptée ne tombe au plus tard à la date : aucune commission n'était acquise à la date, il est
//   exclu (R-1125-1 de l'avis de l'expert-comptable sur #1125, voie (a)) ; un complément dont des affaires suivent la date compte
//   entier dans les deux estimations, signalé (aChevalSurLaDate), sans être scindé.
// - Commissions sur contrats (sous-lot I-4b-3, etatContrats.ts) : une unité CONTRAT par contrat figé ou chiffré, rattachée à son
//   jour de signature, au même montant dans les deux estimations (R-I4-5) ; contrats sans montant listés à part, hors des totaux.
// ---------------------------------------------------------------------------

export const REFUS_DATE_ETAT = 'La date de l’état est invalide (JJ-MM-AAAA).';
export const REFUS_DATE_ETAT_FUTURE = 'La date de l’état ne peut pas suivre aujourd’hui : les affaires à venir ne sont pas connues.';
export const AVERTISSEMENT_SANS_EXERCICE = 'Aucun exercice renseigné ne contient cette date : l’état ne montre que les montants non arrêtés à la date. Pour y ajouter ceux de l’exercice, le super administrateur renseigne la date de clôture de l’exercice (écran Société).';

export type { GroupeEtat } from './etatContrats';
type Bornes = { premierJour: string; dernierJour: string };
type Motif = 'SANS_PLAN' | 'APRES_FIN_CONTRAT';

export type LigneEtat = {
  commercialId: string; commercial: string; chantierId: string; chantier: string;
  faitGenerateur: string; jourFaitGenerateur: string;
  // Mois de rattachement (mois de commission, ou mois d'origine d'une affaire tardive), et mois où son montant est dû.
  mois: string; moisDu: string; statutMois: 'ARRETE' | 'REPUTE_ARRETE' | 'OUVERT'; tardive: boolean;
  nature: 'CA' | 'MARGE'; base: number; baseFigeeLe: string | null;
  // Parts au centime ; null : sans montant, ou part à la date d'une affaire tardive (le complément n'est pas scindé).
  partMois: number | null; partDate: number | null; motifSansMontant: Motif | null;
  exerciceAnterieur: boolean; avantDebutExercice: boolean; apresLaDate: boolean;
};
export type UniteEtat = {
  type: 'MOIS' | 'COMPLEMENT' | 'REGULARISATION' | 'CONTRAT'; commercialId: string; commercial: string;
  mois: string | null; jour: string | null; moisDu: string; groupe: GroupeEtat; arreteLe: string | null;
  exerciceAnterieur: boolean; aChevalSurLaDate: boolean; aChevalSurDebut: boolean;
  montantMois: number; montantDate: number; annulee: boolean; motif: string | null; regularisationId: string | null;
  // Contrat d'une unité CONTRAT (I-4b-3), null sinon.
  contratId: string | null;
};
export type PrimesACheval = {
  commercialId: string; commercial: string; mois: string; figees: boolean;
  version: { id: string; dateEffet: string } | null;
  objectifCa: number | null; primeObjectifCa: number | null; objectifMarge: number | null; primeObjectifMarge: number | null; objectifMargeSansEffet: boolean;
  caALaDate: number; caDuMois: number; margeALaDate: number; margeDuMois: number; suiviMarque: boolean; primeSuivi: number | null;
};
type Totaux = { groupes: Record<GroupeEtat, number>; total: number; dontExerciceAnterieur: number };

// Précision du calcul des relevés (calcul.ts, Exact) pour la somme des parts d'un mois à cheval.
const Exact = Prisma.Decimal.clone({ precision: 60 });
const zero = () => new Prisma.Decimal(0);
const dec = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v.toString());
const centime = (d: Prisma.Decimal) => auCentime(d).toNumber();
const joursEntre = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000) + 1;

type Calcul = Pick<ReturnType<typeof calculerCompte<AffaireCalculee>>, 'S' | 'R' | 'Pstandard' | 'Preduit' | 'parVersion'>;
// Somme exacte des parts du mois des affaires retenues : formule du total du barème (calcul.ts), restreinte à ces affaires.
function sommeDesParts(calcul: Calcul, retenues: ReadonlyArray<{ affaire: AffaireCalculee; version: Version }>): Prisma.Decimal {
  const barreme = (reduit: boolean, total: Prisma.Decimal, poids: Prisma.Decimal) => {
    if (!total.gt(0)) return new Exact(0);
    return retenues.filter((r) => r.affaire.baremeReduit === reduit && r.affaire.base.gt(0)).reduce((s, r) => {
      const b = calcul.parVersion.find((v) => v.version.id === r.version.id)!.bareme;
      return s.plus(new Exact(reduit ? b.reduit : b.standard).times(r.affaire.base));
    }, new Exact(0)).dividedBy(poids);
  };
  return barreme(false, calcul.S, calcul.Pstandard).plus(barreme(true, calcul.R, calcul.Preduit));
}

async function lireLignesExercices(): Promise<LigneExercice[]> {
  const lignes = await prisma.exerciceComptable.findMany({ orderBy: { debut: 'asc' } });
  return lignes.map((l) => ({ id: l.id, debut: dateSeuleEnJourCivil(l.debut), cloture: dateSeuleEnJourCivil(l.cloture), finFevrier: l.finFevrier }));
}

// Jour de la société et date par défaut : clôture du dernier exercice clos, sinon le jour de la société (choix par défaut).
export async function contexteEtat() {
  const [societe, lignes] = await Promise.all([getCompanySettings(), lireLignesExercices()]);
  const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
  const aujourdhui = aujourdHuiEntreprise(fuseau);
  const clos = listeExercices(lignes, aujourdhui).filter((e) => statutExercice(e, aujourdhui) === 'CLOS');
  return { fuseau, aujourdhui, lignes, dateParDefaut: clos.length ? clos[clos.length - 1].cloture : aujourdhui };
}

export async function etatDesCommissions(date: string, contexte: Awaited<ReturnType<typeof contexteEtat>>) {
  const { fuseau, lignes: lignesExercices } = contexte;
  const [reglages, arretes, creations] = await Promise.all([
    prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } }),
    lireArretes(),
    prisma.arreteCommission.findMany({ select: { id: true, mois: true, creeLe: true } }),
  ]);
  const faitGenerateur = (reglages?.commissionFaitGenerateur ?? null) as FaitGenerateur | null;
  const jourCoupure = reglages?.commissionJourCoupure ?? null;
  const exercice = exerciceDe(lignesExercices, date);
  const debut = exercice?.debut ?? null;
  const avertissements: string[] = [];
  if (!exercice) avertissements.push(AVERTISSEMENT_SANS_EXERCICE);
  if (!faitGenerateur) avertissements.push(AVERTISSEMENT_SANS_FAIT_GENERATEUR);

  const arreteLe = new Map(creations.map((a) => [a.mois, jourCivilEntreprise(a.creeLe, fuseau)]));
  const idArrete = new Map(creations.map((a) => [a.mois, a.id]));
  const bornes = (cle: string): Bornes => {
    const a = arretes.find((x) => x.mois === cle);
    if (a) return { premierJour: a.premierJour, dernierJour: a.dernierJour };
    return statutMois(cle, arretes) === 'REPUTE_ARRETE' ? bornesMoisRepute(cle, arretes) : bornesMoisOuvert(cle, jourCoupure, arretes);
  };
  const groupe = (moisDu: string): GroupeEtat => {
    const le = arreteLe.get(moisDu);
    if (!le) return 'NON_ARRETE';
    return le <= date ? 'ARRETE_AU_PLUS_TARD' : 'ARRETE_APRES';
  };
  const retenue = (r: Bornes, moisDu: string) => r.premierJour <= date && ((debut !== null && r.dernierJour >= debut) || groupe(moisDu) !== 'ARRETE_AU_PLUS_TARD');
  const anterieur = (r: Bornes) => debut !== null && r.dernierJour < debut;
  const aChevalSurDebut = (r: Bornes) => debut !== null && r.premierJour < debut && r.dernierJour >= debut;

  const lignes: LigneEtat[] = [];
  const unites: UniteEtat[] = [];
  const primes: PrimesACheval[] = [];
  const unite = (u: Omit<UniteEtat, 'groupe' | 'arreteLe' | 'annulee' | 'motif' | 'regularisationId' | 'montantDate' | 'contratId'> & Partial<Pick<UniteEtat, 'annulee' | 'motif' | 'regularisationId' | 'montantDate' | 'contratId'>>) =>
    unites.push({ annulee: false, motif: null, regularisationId: null, contratId: null, montantDate: u.montantMois, ...u, groupe: groupe(u.moisDu), arreteLe: arreteLe.get(u.moisDu) ?? null });
  // Commissions sur contrats (I-4b-3) : une unité par contrat compté, au même montant dans les deux estimations (R-I4-5).
  const regleContrats: RegleEtat = { date, debut, arretes, groupe, arreteLe: (m) => arreteLe.get(m) ?? null };
  const contrats: ContratEtat[] = [];
  const contratsSansMontant = new Map<string, ContratSansMontantEtat>();
  const uniteContrat = (k: ContratEtat) => {
    contrats.push(k);
    unite({
      type: 'CONTRAT', commercialId: k.commercialId, commercial: k.commercial, mois: null, jour: k.jourSignature, moisDu: k.moisDu,
      exerciceAnterieur: k.exerciceAnterieur, aChevalSurLaDate: false, aChevalSurDebut: false, montantMois: k.commission, contratId: k.contratId,
    });
  };
  const regularisation = (r: { id: string; commercialId: string; commercialNom: string; montant: Prisma.Decimal; motif: string; jour: Date; moisOrigine: string | null; annuleeLe: Date | null }, moisDu: string) => {
    const jour = dateSeuleEnJourCivil(r.jour);
    const ratt = r.moisOrigine ? bornes(r.moisOrigine) : { premierJour: jour, dernierJour: jour };
    if (!retenue(ratt, moisDu)) return;
    unite({
      type: 'REGULARISATION', commercialId: r.commercialId, commercial: r.commercialNom, mois: r.moisOrigine, jour, moisDu,
      exerciceAnterieur: anterieur(ratt), aChevalSurLaDate: ratt.dernierJour > date, aChevalSurDebut: aChevalSurDebut(ratt), montantMois: centime(dec(r.montant)),
      annulee: r.annuleeLe !== null, motif: r.motif, regularisationId: r.id,
    });
  };

  // 1. Mois arrêtés : commission du mois figée (relevé repris tel quel ; mois à cheval sur la date : deux estimations).
  // Affaire comptée dans un mois qui commence après son jour (fait générateur changé après un arrêté : règle 2 d'arretes.ts,
  // premier mois ouvert sans complément) : son mois est retenu dès qu'elle tombe au plus tard à la date.
  const precoces = await prisma.ligneArreteCommission.findMany({
    where: { source: 'MOIS', jourFaitGenerateur: { lte: new Date(`${date}T00:00:00.000Z`) } }, select: { releve: { select: { arrete: { select: { mois: true } } } } },
  });
  const moisPrecoces = new Set(precoces.map((l) => l.releve.arrete.mois));
  const arretesRetenus = arretes.filter((a) => retenue(a, a.mois) || (moisPrecoces.has(a.mois) && retenue({ premierJour: date, dernierJour: a.dernierJour }, a.mois)));
  const releves = arretesRetenus.length ? await prisma.releveCommission.findMany({
    where: { arreteId: { in: arretesRetenus.map((a) => idArrete.get(a.mois)!) } },
    include: { arrete: { select: { mois: true } }, lignes: { where: { source: 'MOIS' } } },
  }) : [];
  const idsVersions = new Set<string>();
  for (const r of releves) {
    for (const l of r.lignes) if (l.versionId) idsVersions.add(l.versionId);
    const v = (r.objectifs as { version: { id: string } | null }).version;
    if (v) idsVersions.add(v.id);
  }
  const versionsFigees = new Map((await prisma.versionPlanCommercial.findMany({ where: { id: { in: [...idsVersions] } } })).map((v) => [v.id, { ...v, dateEffet: jourDe(v.dateEffet) } as Version]));
  for (const r of releves) {
    const a = arretes.find((x) => x.mois === r.arrete.mois)!;
    const aCheval = a.dernierJour > date;
    const lues = r.lignes.filter((l) => dateSeuleEnJourCivil(l.jourFaitGenerateur) <= date);
    const comptee = (l: (typeof r.lignes)[number]) => ({
      affaire: { baremeReduit: l.bareme === 'REDUIT', base: dec(l.base), chiffreAffaires: dec(l.chiffreAffaires) }, version: versionsFigees.get(l.versionId!)!, ligne: l,
    });
    const retenues = lues.filter((l) => l.part !== null).map(comptee);
    let montantMois = centime(dec(r.totalExact)), montantDate = montantMois;
    const partsDate = new Map<string, Prisma.Decimal>();
    if (aCheval) {
      const toutes = r.lignes.filter((l) => l.part !== null).map(comptee);
      const duMois = calculerCompte(toutes, null, false, a.faitGenerateur);
      const aLaDate = calculerCompte(retenues, null, false, a.faitGenerateur);
      montantMois = centime(sommeDesParts(duMois, retenues));
      montantDate = centime(aLaDate.commission);
      aLaDate.lignes.forEach((l, i) => partsDate.set(retenues[i].ligne.id, l.part));
      const o = r.objectifs as { version: { id: string; dateEffet: string } | null; suiviAdministratif: boolean };
      const version = o.version ? versionsFigees.get(o.version.id) ?? null : null;
      if (a.premierJour <= date && (version || o.suiviAdministratif)) primes.push(primesDuMois({
        commercialId: r.commercialId, commercial: r.commercialNom, mois: a.mois, figees: true, version, suiviMarque: o.suiviAdministratif, faitGenerateur: a.faitGenerateur,
        caALaDate: retenues.reduce((s, c) => s.plus(c.affaire.chiffreAffaires), zero()), caDuMois: dec(r.chiffreAffaires),
        margeALaDate: retenues.reduce((s, c) => s.plus(c.affaire.base), zero()), margeDuMois: dec(r.baseStandard).plus(dec(r.baseReduite)),
      }));
    }
    if (!lues.length && montantMois === 0 && montantDate === 0) continue;
    const exerciceAnterieur = anterieur(a);
    unite({
      type: 'MOIS', commercialId: r.commercialId, commercial: r.commercialNom, mois: a.mois, jour: null, moisDu: a.mois,
      exerciceAnterieur, aChevalSurLaDate: aCheval, aChevalSurDebut: aChevalSurDebut(a), montantMois, montantDate,
    });
    for (const l of lues) {
      const jour = dateSeuleEnJourCivil(l.jourFaitGenerateur);
      const part = l.part === null ? null : dec(l.part);
      lignes.push({
        commercialId: r.commercialId, commercial: r.commercialNom, chantierId: l.chantierId, chantier: l.chantierNom, faitGenerateur: l.faitGenerateur, jourFaitGenerateur: jour,
        mois: a.mois, moisDu: a.mois, statutMois: 'ARRETE', tardive: false, nature: l.nature as 'CA' | 'MARGE', base: dec(l.base).toNumber(), baseFigeeLe: arreteLe.get(a.mois) ?? null,
        partMois: part === null ? null : centime(part), partDate: part === null ? null : centime(aCheval ? partsDate.get(l.id)! : part),
        motifSansMontant: (l.motifSansMontant as Motif | null) ?? null, exerciceAnterieur, avantDebutExercice: debut !== null && jour < debut, apresLaDate: false,
      });
    }
  }

  // 2. Compléments et régularisations figés : retenus d'après leur rattachement et l'arrêté du mois qui les a figés.
  const [complementsFiges, regularisationsFigees] = await Promise.all([
    prisma.complementCommission.findMany({ include: { releve: { select: { id: true, commercialId: true, commercialNom: true, arrete: { select: { mois: true } } } } } }),
    prisma.regularisationCommission.findMany({ where: { releveId: { not: null } }, include: { releve: { select: { arrete: { select: { mois: true } } } } } }),
  ]);
  const complementsRetenus = complementsFiges.filter((k) => retenue(bornes(k.moisOrigine), k.releve.arrete.mois));
  const lignesComplements = complementsRetenus.length ? await prisma.ligneArreteCommission.findMany({
    where: { source: 'COMPLEMENT', OR: complementsRetenus.map((k) => ({ releveId: k.releveId, moisOrigine: k.moisOrigine })) },
  }) : [];
  for (const k of complementsRetenus) {
    const P = k.releve.arrete.mois;
    const ratt = bornes(k.moisOrigine);
    const siennes = lignesComplements.filter((l) => l.releveId === k.releveId && l.moisOrigine === k.moisOrigine);
    if (!siennes.some((l) => l.part !== null && dateSeuleEnJourCivil(l.jourFaitGenerateur) <= date)) continue;
    const exerciceAnterieur = anterieur(ratt);
    unite({
      type: 'COMPLEMENT', commercialId: k.releve.commercialId, commercial: k.releve.commercialNom, mois: k.moisOrigine, jour: null, moisDu: P, exerciceAnterieur,
      aChevalSurLaDate: siennes.some((l) => dateSeuleEnJourCivil(l.jourFaitGenerateur) > date), aChevalSurDebut: aChevalSurDebut(ratt), montantMois: centime(dec(k.montant)),
    });
    for (const l of siennes) {
      const jour = dateSeuleEnJourCivil(l.jourFaitGenerateur);
      lignes.push({
        commercialId: k.releve.commercialId, commercial: k.releve.commercialNom, chantierId: l.chantierId, chantier: l.chantierNom, faitGenerateur: l.faitGenerateur, jourFaitGenerateur: jour,
        mois: k.moisOrigine, moisDu: P, statutMois: statutMois(k.moisOrigine, arretes) as LigneEtat['statutMois'], tardive: true, nature: l.nature as 'CA' | 'MARGE',
        base: dec(l.base).toNumber(), baseFigeeLe: arreteLe.get(P) ?? null, partMois: l.part === null ? null : centime(dec(l.part)), partDate: null,
        motifSansMontant: (l.motifSansMontant as Motif | null) ?? null, exerciceAnterieur, avantDebutExercice: debut !== null && jour < debut, apresLaDate: jour > date,
      });
    }
  }
  for (const r of regularisationsFigees) regularisation(r, r.releve!.arrete.mois);
  // Contrats figés : lus à part, pour toute date, selon leur date de signature actuelle (etatContrats.ts).
  for (const k of await contratsFiges(regleContrats)) uniteContrat(k);

  // 3. Mois non arrêtés : calcul indicatif du premier mois ouvert (compléments et régularisations), des mois des affaires non
  //    figées dont le fait générateur tombe au plus tard à la date, du mois à cheval sur la date, des mois à prime de suivi et
  //    (I-4b-3, règle 6) du mois de commission de chaque contrat non figé signé au plus tard à la date, ainsi que du mois de
  //    référence des contrats sans date de signature.
  if (faitGenerateur) {
    const ouvert = moisOuvert(arretes);
    const candidats = new Set<string>(ouvert ? [ouvert] : []);
    const { jours } = await joursDesAffaires({ faitGenerateur, fuseau, figeesComprises: false });
    for (const j of jours) {
      if (j.jour > date) continue;
      const m = moisDeLAffaire(j.jour, faitGenerateur, jourCoupure, arretes);
      if (m !== TARDIVE) candidats.add(m);
    }
    const dernierArrete = arretes.length ? arretes[arretes.length - 1].dernierJour : null;
    if (!dernierArrete || date > dernierArrete) {
      const m = moisDeLAffaire(date, faitGenerateur, jourCoupure, arretes);
      if (m !== TARDIVE) candidats.add(m);
    }
    const suivis = await prisma.primeMensuelleCommercial.findMany({ where: { suiviAdministratif: true, ...(ouvert ? { periode: { gte: ouvert } } : {}) }, select: { periode: true } });
    for (const s of suivis) if (statutMois(s.periode, arretes) === 'OUVERT' && bornes(s.periode).premierJour <= date) candidats.add(s.periode);
    for (const m of await moisDesContrats(regleContrats, faitGenerateur, jourCoupure, contexte.aujourdhui)) candidats.add(m);
    const nomPlan = new Map((await prisma.planCommercial.findMany({ select: { id: true, nom: true } })).map((p) => [p.id, p.nom]));
    const chiffres: ContratCompte[] = [];

    for (const m of [...candidats].sort()) {
      const calcul = await calculerMoisExact(m, arretes, { reglages: reglages ?? null, tardifsDejaListes: true });
      const ratt = { premierJour: calcul.premierJour, dernierJour: calcul.dernierJour };
      const aCheval = calcul.dernierJour > date;
      for (const c of calcul.commerciaux) {
        const nom = c.compte.name;
        if (ratt.premierJour <= date || c.exact.lignes.some((l) => l.affaire.jourFaitGenerateur <= date) || c.sansMontant.some((s) => s.affaire.jourFaitGenerateur <= date)) {
          const retenues = c.exact.lignes.filter((l) => l.affaire.jourFaitGenerateur <= date);
          const sans = c.sansMontant.filter((s) => s.affaire.jourFaitGenerateur <= date);
          let montantMois = centime(c.exact.totalExact), montantDate = montantMois;
          let partsDate = retenues.map((l) => l.part);
          if (aCheval) {
            const aLaDate = calculerCompte(retenues.map((l) => ({ affaire: l.affaire, version: l.version })), null, false, faitGenerateur);
            montantMois = centime(sommeDesParts(c.exact, retenues));
            montantDate = centime(aLaDate.commission);
            partsDate = aLaDate.lignes.map((l) => l.part);
            const o = c.exact.objectifs;
            if (ratt.premierJour <= date && (o.version || o.suiviMarque)) {
              primes.push(primesDuMois({
                commercialId: c.compte.id, commercial: nom, mois: m, figees: false, version: o.version, suiviMarque: o.suiviMarque, faitGenerateur,
                caALaDate: retenues.reduce((s, l) => s.plus(l.affaire.chiffreAffaires), zero()), caDuMois: c.exact.chiffreAffaires,
                margeALaDate: retenues.reduce((s, l) => s.plus(l.affaire.base), zero()), margeDuMois: c.exact.S.plus(c.exact.R),
              }));
            }
          }
          if (retenues.length || sans.length || montantMois !== 0 || montantDate !== 0) {
            const exerciceAnterieur = anterieur(ratt);
            unite({
              type: 'MOIS', commercialId: c.compte.id, commercial: nom, mois: m, jour: null, moisDu: m, exerciceAnterieur, aChevalSurLaDate: aCheval,
              aChevalSurDebut: aChevalSurDebut(ratt), montantMois, montantDate,
            });
            const ligneLue = (a: (typeof retenues)[number]['affaire'], partMois: Prisma.Decimal | null, partDate: Prisma.Decimal | null, motif: Motif | null): LigneEtat => ({
              commercialId: c.compte.id, commercial: nom, chantierId: a.chantierId, chantier: a.chantier, faitGenerateur: a.faitGenerateur, jourFaitGenerateur: a.jourFaitGenerateur,
              mois: m, moisDu: m, statutMois: 'OUVERT', tardive: false, nature: a.nature, base: a.base.toNumber(), baseFigeeLe: null,
              partMois: partMois === null ? null : centime(partMois), partDate: partDate === null ? null : centime(partDate), motifSansMontant: motif,
              exerciceAnterieur, avantDebutExercice: debut !== null && a.jourFaitGenerateur < debut, apresLaDate: false,
            });
            retenues.forEach((l, i) => lignes.push(ligneLue(l.affaire, l.part, partsDate[i], null)));
            for (const s of sans) lignes.push(ligneLue(s.affaire, null, null, s.motif));
          }
        }
        for (const k of c.complements) {
          const rk = bornes(k.moisOrigine);
          if (!retenue(rk, m) || !k.lignes.some((l) => l.affaire.jourFaitGenerateur <= date)) continue;
          const exerciceAnterieur = anterieur(rk);
          const toutes = [...k.lignes.map((l) => ({ affaire: l.affaire, part: l.part as Prisma.Decimal | null, motif: null as Motif | null })), ...k.sansMontant.map((s) => ({ affaire: s.affaire, part: null, motif: s.motif }))];
          unite({
            type: 'COMPLEMENT', commercialId: c.compte.id, commercial: nom, mois: k.moisOrigine, jour: null, moisDu: m, exerciceAnterieur,
            aChevalSurLaDate: toutes.some((t) => t.affaire.jourFaitGenerateur > date), aChevalSurDebut: aChevalSurDebut(rk), montantMois: centime(k.montant),
          });
          for (const t of toutes) {
            lignes.push({
              commercialId: c.compte.id, commercial: nom, chantierId: t.affaire.chantierId, chantier: t.affaire.chantier, faitGenerateur: t.affaire.faitGenerateur,
              jourFaitGenerateur: t.affaire.jourFaitGenerateur, mois: k.moisOrigine, moisDu: m, statutMois: k.statutOrigine, tardive: true, nature: t.affaire.nature,
              base: t.affaire.base.toNumber(), baseFigeeLe: null, partMois: t.part === null ? null : centime(t.part), partDate: null, motifSansMontant: t.motif,
              exerciceAnterieur, avantDebutExercice: debut !== null && t.affaire.jourFaitGenerateur < debut, apresLaDate: t.affaire.jourFaitGenerateur > date,
            });
          }
        }
        for (const r of c.regularisations) regularisation(r, m);
        const duCalcul = contratsDuCalcul(regleContrats, m, c, nomPlan);
        for (const k of duCalcul.chiffres) { uniteContrat(k.ligne); chiffres.push(k.compte); }
        for (const k of duCalcul.sansMontant) if (!contratsSansMontant.has(k.contratId)) contratsSansMontant.set(k.contratId, k);
      }
    }
    // Alerte du contrat peut-être recréé (I-4b-2b), comme au relevé indicatif ; contrats sans commercial (règle 5 c du cadrage).
    const alertes = await alertesRemplacement(chiffres);
    for (const k of contrats) if (!k.fige && alertes.has(k.contratId)) k.alerteRemplacement = alertes.get(k.contratId);
    for (const k of await contratsSansCommercial(regleContrats, faitGenerateur, jourCoupure)) if (!contratsSansMontant.has(k.contratId)) contratsSansMontant.set(k.contratId, k);
  }

  lignes.sort((x, y) => x.jourFaitGenerateur.localeCompare(y.jourFaitGenerateur) || x.commercial.localeCompare(y.commercial, 'fr') || x.chantier.localeCompare(y.chantier, 'fr'));
  unites.sort((x, y) => x.commercial.localeCompare(y.commercial, 'fr') || (x.mois ?? x.jour ?? '').localeCompare(y.mois ?? y.jour ?? '') || x.type.localeCompare(y.type));
  const comptees = unites.filter((u) => !u.annulee);
  const totaux = (liste: readonly UniteEtat[], champ: 'montantMois' | 'montantDate'): Totaux => {
    const somme = (filtre: (u: UniteEtat) => boolean) => liste.filter(filtre).reduce((s, u) => s.plus(u[champ]), zero()).toNumber();
    return {
      groupes: { ARRETE_AU_PLUS_TARD: somme((u) => u.groupe === 'ARRETE_AU_PLUS_TARD'), ARRETE_APRES: somme((u) => u.groupe === 'ARRETE_APRES'), NON_ARRETE: somme((u) => u.groupe === 'NON_ARRETE') },
      total: somme(() => true), dontExerciceAnterieur: somme((u) => u.exerciceAnterieur),
    };
  };
  const commerciaux = [...new Map(unites.map((u) => [u.commercialId, u.commercial])).entries()]
    .map(([commercialId, commercial]) => {
      const siennes = comptees.filter((u) => u.commercialId === commercialId);
      return { commercialId, commercial, partMois: totaux(siennes, 'montantMois'), partDate: totaux(siennes, 'montantDate') };
    })
    .sort((x, y) => x.commercial.localeCompare(y.commercial, 'fr'));
  const moisACheval = moisAChevalSurLaDate(date, arretes, faitGenerateur, jourCoupure, bornes, arreteLe);
  return {
    date, aujourdhui: contexte.aujourdhui, lectureLe: new Date().toISOString(),
    exercice: exercice ? { debut: exercice.debut, cloture: exercice.cloture } : null,
    reglages: { faitGenerateur, jourCoupure }, avertissements, moisACheval,
    lignes, unites, primes: primes.sort((x, y) => x.commercial.localeCompare(y.commercial, 'fr')),
    contrats: contrats.sort(ordreContrats), contratsSansMontant: [...contratsSansMontant.values()].sort(ordreContrats),
    totaux: { partMois: totaux(comptees, 'montantMois'), partDate: totaux(comptees, 'montantDate') }, commerciaux,
  };
}

// Données des primes d'un mois à cheval sur la date (E3, T6) : version des objectifs du premier jour du mois, montants de la
// version, CA et marge à la date et sur le mois ; aucun prorata.
function primesDuMois(p: {
  commercialId: string; commercial: string; mois: string; figees: boolean; version: Version | null; suiviMarque: boolean; faitGenerateur: string;
  caALaDate: Prisma.Decimal; caDuMois: Prisma.Decimal; margeALaDate: Prisma.Decimal; margeDuMois: Prisma.Decimal;
}): PrimesACheval {
  const v = p.version;
  const montant = (d: Prisma.Decimal | undefined) => (d === undefined ? null : dec(d).toNumber());
  return {
    commercialId: p.commercialId, commercial: p.commercial, mois: p.mois, figees: p.figees, version: v ? { id: v.id, dateEffet: v.dateEffet } : null,
    objectifCa: montant(v?.objectifCaMensuel), primeObjectifCa: montant(v?.primeObjectifCa), objectifMarge: montant(v?.objectifMargeMensuel), primeObjectifMarge: montant(v?.primeObjectifMarge),
    objectifMargeSansEffet: p.faitGenerateur === 'COMMANDE', caALaDate: p.caALaDate.toNumber(), caDuMois: p.caDuMois.toNumber(),
    margeALaDate: p.margeALaDate.toNumber(), margeDuMois: p.margeDuMois.toNumber(), suiviMarque: p.suiviMarque, primeSuivi: montant(v?.primeSuiviAdministratif),
  };
}

// Mois de commission qui contient la date et finit après elle : bornes, jours écoulés à la date, statut à la lecture.
function moisAChevalSurLaDate(
  date: string, arretes: readonly ArreteResume[], faitGenerateur: FaitGenerateur | null, jourCoupure: number | null,
  bornes: (cle: string) => Bornes, arreteLe: ReadonlyMap<string, string>,
) {
  let mois: string | null = arretes.find((a) => a.premierJour <= date && date <= a.dernierJour)?.mois ?? null;
  if (!mois && (!arretes.length || date > arretes[arretes.length - 1].dernierJour) && faitGenerateur) {
    const m = moisDeLAffaire(date, faitGenerateur, jourCoupure, arretes);
    mois = m === TARDIVE ? null : m;
  }
  if (!mois) return null;
  const b = bornes(mois);
  if (b.dernierJour <= date) return null;
  return {
    mois, ...b, joursDuMois: joursEntre(b.premierJour, b.dernierJour), joursEcoules: joursEntre(b.premierJour, date),
    statut: statutMois(mois, arretes), arreteLe: arreteLe.get(mois) ?? null,
  };
}
