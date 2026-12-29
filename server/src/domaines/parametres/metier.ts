import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { decimalToNumber } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';

// --- Paramètres globaux (singleton) ---
export interface Parametres {
  margeCommercialeActive: boolean; planningActif: boolean; tauxAcompteDefaut: number; seuilMargeFaible: number | null; joursSansSaisie: number | null;
  rentabiliteConducteur: boolean; rentabiliteHierarchie: boolean; rentabiliteDirecteurs: boolean; rentabiliteAssistantesTechniques: boolean;
  journalConservationJours: number; conservationSansLienComptableAns: number; conservationComptesRendusSupplementAns: number; anticipationVisitesJours: number | null; pasTempsPasseMinutes: number | null;
  tempsMinimumMinutes: number; modeEnvoi: string; engagementMinMois: number; engagementMaxMois: number;
  tauxRemiseTrimestrielle: number | null; tauxRemiseSemestrielle: number | null; tauxRemiseAnnuelle: number | null; tauxAugmentationAbonnements: number;
  mentionRegularisation: string; delaiPaiementJours: number; seuilEcheancePaiementJours: number | null;
  // Jour d'activation de la facturation automatique (lot K-2a), au format AAAA-MM-JJ, ou null (désactivée).
  facturationAutomatiqueDepuis: string | null;
  // Calendrier de la société (lot K-2c ; commun/calendrier.ts) : jours ouvrés (1 = lundi … 7 = dimanche) et jours fériés retenus.
  joursOuvres: number[]; joursFeries: string[];
  // Horaires de la société (lot J-1 ; commun/horaires.ts) : HH:MM ou null.
  horaireMatinDebut: string | null; horaireMatinFin: string | null; horaireApresMidiDebut: string | null; horaireApresMidiFin: string | null;
  // Astreintes (lot J-2 ; domaines/astreintes/) : module, relève hebdomadaire (jour ISO et heure HH:MM, ou null).
  astreintesActives: boolean; releveAstreinteJour: number | null; releveAstreinteHeure: string | null;
}

// Réglage unique (singleton) créé à sa première lecture. Avec un `update` vide, Prisma
// n'exécute pas l'upsert comme un INSERT … ON CONFLICT atomique : il lit, puis crée. Deux
// premières requêtes simultanées peuvent donc toutes deux tenter la création ; celle qui perd
// (violation d'unicité, P2002) rejoue l'upsert, qui trouve alors la ligne créée par l'autre.
export async function upsertSingleton<T>(upsert: () => Promise<T>): Promise<T> {
  try {
    return await upsert();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return upsert();
    throw error;
  }
}

// Retourne les paramètres avec les Decimal convertis en nombres.
export async function getParametres(): Promise<Parametres> {
  const p = await upsertSingleton(() => prisma.parametres.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton' },
  }));
  return parametresLisibles(p);
}

// Paramètres rendus par les routes : Decimal en nombres, jour d'activation de la facturation automatique en AAAA-MM-JJ.
export function parametresLisibles(p: Prisma.ParametresGetPayload<object>): Parametres {
  const { facturationAutomatiqueDepuis, ...reste } = p;
  return { ...decimalToNumber(reste), facturationAutomatiqueDepuis: facturationAutomatiqueDepuis ? facturationAutomatiqueDepuis.toISOString().slice(0, 10) : null } as Parametres;
}

// Refus d'une saisie des règles de rémunération : son message est rendu en 400 ; toute autre erreur répond un message
// générique, sans le détail interne de l'exception (#414).
export class SaisieRemunerationInvalide extends Error {}

// Valide un barème envoyé par le client. Un barème vide est accepté (aucune commission) ;
// ce qui est refusé, c'est un barème incohérent, qui produirait des montants faux en
// silence : taux hors de [0, 100], plafonds non croissants, ou plusieurs tranches non
// plafonnées — seule la dernière peut l'être, sinon les suivantes ne servent à rien.
export function validerBareme(valeur: unknown, champ: string): TrancheBareme[] {
  if (!Array.isArray(valeur)) throw new SaisieRemunerationInvalide(`${champ} : un tableau de tranches est attendu.`);
  if (valeur.length > 20) throw new SaisieRemunerationInvalide(`${champ} : 20 tranches au maximum.`);
  // Taux et plafond lus par la règle commune des saisies (#394) : virgule ou point décimal, deux décimales au plus,
  // notation scientifique refusée. Un taux vide ou absent est refusé (choix par défaut, à confirmer, le plus
  // restrictif) : `Number` le lisait 0 %, et l'écran, en convertissant une saisie à la virgule, envoyait null,
  // enregistré comme 0 % sans aucun refus (C2 du contrôle de cohérence de #394). Un plafond vide ou absent signifie
  // toujours « sans plafond ».
  const tranches: TrancheBareme[] = valeur.map((t: any, i: number) => {
    const taux = nombreDecimalNonNegatif(t?.taux, 3, true);
    if (taux === null || taux > 100) {
      throw new SaisieRemunerationInvalide(`${champ}, tranche ${i + 1} : le taux doit être compris entre 0 et 100, deux décimales au plus.`);
    }
    const brut = t?.plafond;
    const plafond = brut === null || brut === undefined || brut === '' ? Infinity : nombreDecimalNonNegatif(brut, 10);
    if (plafond === null) {
      throw new SaisieRemunerationInvalide(`${champ}, tranche ${i + 1} : le plafond doit être un montant positif, deux décimales au plus, ou vide pour la dernière tranche.`);
    }
    return { plafond, taux };
  });
  // Ce contrôle passe AVANT celui de la croissance : deux tranches sans plafond valent
  // toutes deux Infinity, donc « non croissantes » — un message exact mais incompréhensible
  // pour qui vient simplement de laisser deux plafonds vides.
  if (tranches.filter((t) => t.plafond === Infinity).length > 1) {
    throw new SaisieRemunerationInvalide(`${champ} : une seule tranche peut être sans plafond, et ce doit être la dernière.`);
  }
  for (let i = 1; i < tranches.length; i++) {
    if (tranches[i].plafond <= tranches[i - 1].plafond) {
      throw new SaisieRemunerationInvalide(`${champ} : les plafonds doivent être strictement croissants.`);
    }
  }
  return tranches;
}

// Objectif ou prime de rémunération, positif ou nul, au centime, dix chiffres avant la virgule (colonne Decimal(12, 2)),
// lu par la règle commune des saisies (#394) : « 1250,50 » est admis, « 1e3 » et « 12.345 » refusés. Une valeur
// absente ou vide vaut 0, comme avant.
export function montantPositif(valeur: unknown, champ: string): number {
  if (valeur === undefined || valeur === null || (typeof valeur === 'string' && valeur.trim() === '')) return 0;
  const n = nombreDecimalNonNegatif(valeur, 10, true);
  if (n === null) throw new SaisieRemunerationInvalide(`${champ} : montant invalide.`);
  return n;
}

// --- Système de rémunération commerciale : barème progressif mensuel ---
// Chaque tranche de marge du MOIS est commissionnée à son propre taux, comme un barème
// d'impôt progressif : atteindre la tranche haute ne fait pas basculer toute la marge à
// son taux, seule la fraction qui la dépasse l'est.
//
// Les taux, seuils et primes ne sont pas écrits dans le code : ils se règlent par plan commercial (VersionPlanCommercial, lot
// (i)). Les anciennes règles générales de ParametresRemuneration (barèmes, objectifs, primes), sans effet sur un montant depuis
// la décision du 17-10-2026, sont retirées de la base (migration 20261229080000 ; M8 du cadrage d'I-2, version 2) : seul le
// libellé du barème réduit reste réglé ici. Les aides de barème ci-dessous servent aux versions des plans.
interface TrancheBareme { plafond: number; taux: number }

interface ReglesRemuneration {
  libelleBaremeReduit: string;
}

// Repli de lecture si la ligne de paramètres n'existe pas encore (base créée avant la migration, ou vidée à la main). Un objet
// neuf à chaque appel.
export function remunerationNeutre(): ReglesRemuneration {
  return { libelleBaremeReduit: 'Barème réduit' };
}

// Une tranche stockée avec `plafond: null` est la tranche non plafonnée : JSON ne sait pas
// représenter Infinity, on le rétablit à la lecture. Les tranches sont triées par plafond
// croissant, le calcul progressif en dépendant.
export function parseBareme(valeur: unknown): TrancheBareme[] {
  if (!Array.isArray(valeur)) return [];
  return valeur
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
    .map((t) => ({
      plafond: t.plafond === null || t.plafond === undefined ? Infinity : Number(t.plafond),
      taux: Number(t.taux),
    }))
    .filter((t) => Number.isFinite(t.taux) && t.taux >= 0 && (t.plafond === Infinity || Number.isFinite(t.plafond)))
    .sort((a, b) => a.plafond - b.plafond);
}

export async function getReglesRemuneration(): Promise<ReglesRemuneration> {
  const p = await prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { libelleBaremeReduit: true } });
  return p ? { libelleBaremeReduit: p.libelleBaremeReduit } : remunerationNeutre();
}

// Sérialisation inverse, pour l'écriture : Infinity redevient null.
export function serialiseBareme(bareme: TrancheBareme[]) {
  return bareme.map((t) => ({ plafond: t.plafond === Infinity ? null : t.plafond, taux: t.taux }));
}
