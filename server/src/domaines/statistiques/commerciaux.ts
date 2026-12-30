import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { COMMERCIAL_OR_FILTER } from '../../droits/roles';
import { FUSEAU_HORAIRE_PAR_DEFAUT, jourCivilDeReference } from '../../commun/dates';
import { getCompanySettings } from '../administration/metier';
import { getParametres } from '../parametres/metier';
import { type FaitGenerateur, avoirsPartielsDesChantiers, joursDesAffaires, margesReelles } from '../commissions/affaires';
import { type ArreteResume, bornesMoisOuvert, bornesMoisRepute, moisOrigineTardive, statutMois } from '../commissions/arretes';
import { AVERTISSEMENT_SANS_FAIT_GENERATEUR, MENTION_INDICATIVE, calculerMoisExact } from '../commissions/calcul';
import { bornesMois, moisDecale, moisDuJour } from '../commissions/moisCommission';
import { lireArretes } from '../commissions/releve';

// ---------------------------------------------------------------------------
// Statistiques des commerciaux (lot (i), sous-lot I-3c-2 ; cadrage d'I-3c-2 sur #1080, version 1, commentaire 8167961111, et
// version 2, commentaire 8168089002 ; réponse de Nelson du 29-12-2026 à la carte « Quel CA et quelle marge montrer dans les
// statistiques des commerciaux ? » : « Ceux des affaires du mois », commentaire 8169854466). Remplace l'ancien calcul (chantiers
// Terminés et Encaissés, mois civil de leur clôture, commission toujours nulle) de GET /api/stats/commerciaux et /api/stats/global.
// - Période (choix par défaut 1, à confirmer) : « mois » = le mois de commission du jour de référence (jour de coupure et arrêtés
//   compris : un jour déjà arrêté appartient au mois arrêté qui le couvre, comme le mois d'origine d'une affaire tardive) ;
//   « trimestre » et « année » = les mois de commission dont la clé tombe dans le trimestre ou l'année civils de cette clé.
//   Bornes de chaque mois : figées pour un mois arrêté, celles du premier arrêté pour un mois réputé arrêté, celles du mois ouvert
//   sinon (premier mois ouvert compris) ; les mois se suivent sans trou.
// - Affaires de la période (B1, B2) : celles dont le jour du fait générateur (réglage actuel de la société) tombe entre le premier
//   jour du premier mois et le dernier jour du dernier, affaires figées comprises, affaires annulées exclues ; une affaire
//   tardive compte à son propre jour ; les affaires sans plan et celles postérieures à la fin du contrat comptent aussi. Sans
//   fait générateur réglé : aucune affaire, avec l'avertissement du calcul.
// - CA d'une affaire : celui du calcul (total HT du devis signé pour la commande, sinon vendu), avoirs partiels déduits. Marge :
//   marge commerciale réelle à la lecture, avoirs partiels déduits, pour toutes les affaires (M10). CA et marge sont lus à la
//   date de lecture, mois arrêtés compris (ils ne reprennent pas le relevé figé).
// - Commission d'une période : somme, en décimal, des montants dus de ses mois de commission : relevé figé d'un mois arrêté,
//   calcul indicatif d'un mois ouvert (commissions sur contrats, primes, compléments et régularisations compris), 0 pour un mois
//   réputé arrêté, sans relevé.
// - Commerciaux listés (administration) : les comptes commerciaux actifs (COMMERCIAL_OR_FILTER), et tout autre compte qui a une
//   affaire ou un montant dû non nul sur la période.
// ---------------------------------------------------------------------------

export type PeriodeStatistiques = 'month' | 'quarter' | 'year';
export type StatutMoisStatistiques = 'ARRETE' | 'REPUTE_ARRETE' | 'OUVERT';
export type MoisStatistiques = { mois: string; premierJour: string; dernierJour: string; statut: StatutMoisStatistiques };
export type AffairePeriode = {
  chantierId: string; chantier: string; client: string; baremeReduit: boolean; faitGenerateur: FaitGenerateur; jourFaitGenerateur: string;
  chiffreAffaires: number; marge: number | null;
};
export type LigneStatistiques = {
  id: string; name: string; email: string | null; actif: boolean;
  nbAffaires: number; caTotal: number; margeTotal: number | null; commissionTotal: number; affaires: AffairePeriode[];
};

export function lirePeriode(valeur: unknown): PeriodeStatistiques {
  return valeur === 'quarter' || valeur === 'year' ? valeur : 'month';
}

// Clé du mois de commission d'un jour, arrêtés compris.
export function cleDuJour(jour: string, jourCoupure: number | null, arretes: readonly ArreteResume[]): string {
  const dernier = arretes.length ? arretes[arretes.length - 1] : null;
  if (!dernier) return moisDuJour(jour, jourCoupure);
  if (jour <= dernier.dernierJour) return moisOrigineTardive(jour, arretes).mois;
  const ouvert = moisDecale(dernier.mois, 1);
  return jour <= bornesMois(ouvert, jourCoupure).dernierJour ? ouvert : moisDuJour(jour, jourCoupure);
}

// Clés des mois de commission de la période.
export function clesDeLaPeriode(period: PeriodeStatistiques, cle: string): string[] {
  const annee = cle.slice(0, 4);
  const mois = Number(cle.slice(5, 7));
  if (period === 'month') return [cle];
  const premier = period === 'year' ? 1 : Math.floor((mois - 1) / 3) * 3 + 1;
  const nombre = period === 'year' ? 12 : 3;
  return Array.from({ length: nombre }, (_, i) => `${annee}-${String(premier + i).padStart(2, '0')}`);
}

// Bornes et statut d'un mois de commission.
export function moisLu(cle: string, jourCoupure: number | null, arretes: readonly ArreteResume[]): MoisStatistiques {
  const statut = statutMois(cle, arretes);
  if (statut === 'ARRETE') {
    const a = arretes.find((x) => x.mois === cle)!;
    return { mois: cle, premierJour: a.premierJour, dernierJour: a.dernierJour, statut };
  }
  const bornes = statut === 'REPUTE_ARRETE' ? bornesMoisRepute(cle, arretes) : bornesMoisOuvert(cle, jourCoupure, arretes);
  return { mois: cle, ...bornes, statut };
}

const zero = () => new Prisma.Decimal(0);
const nombre = (d: Prisma.Decimal) => d.toNumber();

// Statistiques d'une période, pour tous les commerciaux (administration) ou pour un seul (le commercial connecté).
export async function statistiquesCommerciaux(options: { period: PeriodeStatistiques; ref: unknown; commercialId?: string }) {
  const [societe, parametres, reglages, arretes] = await Promise.all([
    getCompanySettings(), getParametres(),
    prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } }),
    lireArretes(),
  ]);
  const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
  const faitGenerateur = (reglages?.commissionFaitGenerateur ?? null) as FaitGenerateur | null;
  const jourCoupure = reglages?.commissionJourCoupure ?? null;
  // Jour de référence : une date inexistante (« 2026-13-45 ») vaut le jour de la société, comme une référence illisible, au lieu
  // de donner une clé de mois invalide (« 2026-13 »).
  const lu = jourCivilDeReference(options.ref, fuseau);
  const jourValide = !Number.isNaN(Date.parse(`${lu}T00:00:00.000Z`)) && new Date(`${lu}T00:00:00.000Z`).toISOString().slice(0, 10) === lu;
  const cle = cleDuJour(jourValide ? lu : jourCivilDeReference(undefined, fuseau), jourCoupure, arretes);
  const mois = clesDeLaPeriode(options.period, cle).map((k) => moisLu(k, jourCoupure, arretes));
  const premierJour = mois[0].premierJour;
  const dernierJour = mois[mois.length - 1].dernierJour;
  const entete = {
    period: options.period, mois: cle, periodStart: premierJour, periodEnd: dernierJour, moisDeCommission: mois,
    reglages: { faitGenerateur, jourCoupure },
    indicatif: mois.some((m) => m.statut === 'OUVERT'),
    mention: mois.some((m) => m.statut === 'OUVERT') ? MENTION_INDICATIVE : null,
    avertissements: faitGenerateur ? [] as string[] : [AVERTISSEMENT_SANS_FAIT_GENERATEUR],
  };

  // Affaires de la période, CA et marge à la lecture.
  const affaires = new Map<string, AffairePeriode[]>();
  if (faitGenerateur) {
    const { devisDuChantier, jours } = await joursDesAffaires({ faitGenerateur, fuseau, commercialId: options.commercialId, figeesComprises: true });
    const retenus = jours.filter((j) => j.jour >= premierJour && j.jour <= dernierJour);
    const ids = retenus.map((r) => r.c.id);
    const [{ avoirsParChantier }, { marges }] = await Promise.all([avoirsPartielsDesChantiers(ids, fuseau), margesReelles(ids, parametres)]);
    for (const { c, fait, jour } of retenus) {
      const avoirs = avoirsParChantier.get(c.id) ?? zero();
      const devis = devisDuChantier.get(c.id);
      const vendu = fait === 'COMMANDE' && devis ? new Prisma.Decimal(devis.totalHt) : new Prisma.Decimal(c.budgetGlobalVendu);
      const liste = affaires.get(c.commercialId!) ?? [];
      liste.push({
        chantierId: c.id, chantier: c.nom, client: c.client, baremeReduit: c.baremeReduit, faitGenerateur: fait, jourFaitGenerateur: jour,
        chiffreAffaires: nombre(vendu.minus(avoirs)), marge: nombre((marges.get(c.id) ?? zero()).minus(avoirs)),
      });
      affaires.set(c.commercialId!, liste);
    }
  }

  // Montants dus : relevés figés des mois arrêtés, calcul indicatif des mois ouverts, rien pour un mois réputé arrêté.
  const dus = new Map<string, Prisma.Decimal>();
  const ajouter = (id: string, montant: Prisma.Decimal) => dus.set(id, (dus.get(id) ?? zero()).plus(montant));
  const arretesLus = mois.filter((m) => m.statut === 'ARRETE').map((m) => m.mois);
  if (arretesLus.length) {
    const releves = await prisma.releveCommission.findMany({
      where: { arrete: { mois: { in: arretesLus } }, ...(options.commercialId ? { commercialId: options.commercialId } : {}) },
      select: { commercialId: true, montantDu: true },
    });
    for (const r of releves) ajouter(r.commercialId, new Prisma.Decimal(r.montantDu));
  }
  if (faitGenerateur) {
    for (const m of mois.filter((x) => x.statut === 'OUVERT')) {
      const calcul = await calculerMoisExact(m.mois, arretes, { commercialId: options.commercialId, reglages: reglages ?? null });
      for (const c of calcul.commerciaux) ajouter(c.compte.id, c.montantDu);
    }
  }

  // Comptes listés.
  const ids = new Set<string>([...affaires.keys(), ...[...dus.entries()].filter(([, d]) => !d.isZero()).map(([id]) => id)]);
  const comptes = await prisma.user.findMany({
    where: options.commercialId
      ? { id: options.commercialId }
      : { OR: [{ actif: true, OR: COMMERCIAL_OR_FILTER }, { id: { in: [...ids] } }] },
    select: { id: true, name: true, email: true, actif: true },
  });
  const commerciaux: LigneStatistiques[] = comptes.map((u) => {
    const siennes = (affaires.get(u.id) ?? []).sort((a, b) => b.chiffreAffaires - a.chiffreAffaires || a.jourFaitGenerateur.localeCompare(b.jourFaitGenerateur));
    const ca = siennes.reduce((s, a) => s.plus(String(a.chiffreAffaires)), zero());
    const marge = siennes.reduce((s, a) => s.plus(String(a.marge ?? 0)), zero());
    return {
      id: u.id, name: u.name, email: u.email, actif: u.actif, nbAffaires: siennes.length,
      caTotal: nombre(ca), margeTotal: nombre(marge), commissionTotal: nombre(dus.get(u.id) ?? zero()), affaires: siennes,
    };
  }).sort((a, b) => b.caTotal - a.caTotal || a.name.localeCompare(b.name));
  return { ...entete, commerciaux };
}

// Retire la marge (totaux et affaires) quand la société n'affiche pas la marge commerciale (margeCommercialeActive décochée) :
// réglage « Activer l'affichage et le calcul de la marge commerciale », pour tous les comptes, comme sur les chantiers ; le CA
// et la commission restent rendus (M1 du cadrage d'I-3c-2, version 2 ; choix par défaut, à confirmer).
export function sansMarge(ligne: LigneStatistiques): LigneStatistiques {
  return { ...ligne, margeTotal: null, affaires: ligne.affaires.map((a) => ({ ...a, marge: null })) };
}
