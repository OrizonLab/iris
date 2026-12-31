import { prisma } from '../../db';
import { dateSeuleEnJourCivil } from '../../commun/dates';
import { type FaitGenerateur } from './affaires';
import { type ArreteResume, TARDIVE, dernierJourArrete, moisDeLAffaire, moisOuvert, statutMois } from './arretes';
import { type CommercialExact } from './calcul';
import { type ContratCompte, type DetailBaseContrat, MOTIFS_LEVABLES, type ModeContrat, type MotifContratSansMontant, TYPES_CONTRATS_COMMISSIONNES, type TypeContratCommissionne } from './contrats';
import { moisDuJour } from './moisCommission';

// ---------------------------------------------------------------------------
// Commissions sur contrats dans l'état à une date (lot (i), sous-lot I-4b-3 ; cadrage d'I-4b-3, version 2, #1080, commentaire
// 8239484092 ; réserve R-I4-5 et textes T30 à T33 de l'avis de l'expert-comptable sur le cadrage d'I-4, commentaire 8185077143 ;
// recommandations N-1136-2, N-1138-6 et N-1140-3 des avis sur #1136, #1138 et #1140). Lecture seule.
// - Termes : figé (compté avec un montant à un arrêté, LigneContratCommission.contratCompteId), chiffré (non figé, avec un montant
//   au calcul indicatif de son mois non arrêté), compté (l'un ou l'autre), sans montant (ni l'un ni l'autre).
// - Commission de contrat : une unité à part par contrat compté, hors barème ; sa commission au centime (après déduction pour un
//   contrat qui en remplace un autre, N-1138-6), la même dans les deux estimations (R-I4-5).
// - Retenue : signature au plus tard à la date, quel que soit le mois où le contrat est compté ; rattachement au jour de signature
//   (T33 : exercice de la signature) : retenue si la signature tombe dans l'exercice de la date ou si son mois dû n'est pas arrêté à
//   la date ; « exercice antérieur » si elle précède le premier jour de l'exercice.
// - Ligne figée : lue à part, pour toute date, même si le mois du relevé commence après la date ; retenue même si le contrat est
//   annulé, remplacé ou résilié ensuite (T24, Q-I-8 A). Date retenue : la date de signature actuelle du contrat, avec le montant
//   figé ; la date figée au relevé est rendue quand elle diffère ; date vidée après le compte : la date figée, signalée (N-1140-3).
// - Sans montant (T33, N-1136-2) : chaque contrat une fois, hors des totaux ; tardifs déjà listés compris (motif recalculé), contrats
//   sans date de signature (filtre du calcul), et contrats actifs sans commercial signés dans un mois non arrêté, au plus tard à la
//   date, ou sans date de signature (motif COMMERCIAL_A_SAISIR : le commercial peut encore se saisir, règle 3 du cadrage d'I-4 ; un
//   contrat terminé ne le peut plus, REFUS_COMMERCIAL_CONTRAT_TERMINAL de contratsRecurrents/commercial.ts).
// ---------------------------------------------------------------------------

export type GroupeEtat = 'ARRETE_AU_PLUS_TARD' | 'ARRETE_APRES' | 'NON_ARRETE';
export type MotifContratEtat = MotifContratSansMontant | 'COMMERCIAL_A_SAISIR';
export const MOTIFS_LEVABLES_ETAT: readonly MotifContratEtat[] = [...MOTIFS_LEVABLES, 'COMMERCIAL_A_SAISIR'];

type VersionLue = { id: string; dateEffet: string; plan: { id: string; nom: string } } | null;
type Client = { id: string; nom: string };
export type ContratEtat = {
  contratId: string; libelle: string; type: TypeContratCommissionne; client: Client; commercialId: string; commercial: string;
  // Date retenue ; date figée au relevé quand elle diffère, ou quand la date du contrat a été vidée après le compte.
  jourSignature: string; jourSignatureFigee: string | null; signatureVidee: boolean; jourDebut: string;
  version: VersionLue; mode: ModeContrat; valeur: number; detail: DetailBaseContrat; commission: number;
  // Mois de commission de la signature (mois d'origine d'un contrat tardif), et mois où le montant est dû.
  mois: string; moisDu: string; statutMois: 'ARRETE' | 'REPUTE_ARRETE' | 'OUVERT'; tardif: boolean; fige: boolean;
  groupe: GroupeEtat; arreteLe: string | null; exerciceAnterieur: boolean;
  alerteRemplacement?: { libelle: string; mois: string };
};
export type ContratSansMontantEtat = {
  contratId: string; libelle: string; type: TypeContratCommissionne; client: Client; commercialId: string | null; commercial: string | null;
  jourSignature: string | null; jourDebut: string; version: VersionLue; motif: MotifContratEtat; levable: boolean;
  // Mois où le contrat se compterait (mois d'origine d'un contrat tardif) ; null sans date de signature.
  mois: string | null; exerciceAnterieur: boolean;
};

// Règles de l'état communes aux unités (etat.ts) : date, premier jour de l'exercice, groupe et jour d'arrêté d'un mois dû.
export type RegleEtat = {
  date: string; debut: string | null; arretes: readonly ArreteResume[];
  groupe: (moisDu: string) => GroupeEtat; arreteLe: (moisDu: string) => string | null;
};
const retenu = (r: RegleEtat, jour: string, moisDu: string) =>
  jour <= r.date && ((r.debut !== null && jour >= r.debut) || r.groupe(moisDu) !== 'ARRETE_AU_PLUS_TARD');
const anterieur = (r: RegleEtat, jour: string | null) => r.debut !== null && jour !== null && jour < r.debut;
const statut = (r: RegleEtat, mois: string) => statutMois(mois, r.arretes) as ContratEtat['statutMois'];
const nomClient = (c: { id: string; raisonSociale: string; nomCommercial: string | null }): Client => ({ id: c.id, nom: c.nomCommercial || c.raisonSociale });
const filtreNonFige = { type: { in: [...TYPES_CONTRATS_COMMISSIONNES] }, statut: { not: 'ANNULE' }, lignesCommission: { none: { contratCompteId: { not: null } } } };

// Contrats figés retenus à la date, chacun avec son unité.
export async function contratsFiges(r: RegleEtat): Promise<ContratEtat[]> {
  const lignes = await prisma.ligneContratCommission.findMany({
    where: { contratCompteId: { not: null } },
    include: {
      version: { select: { id: true, dateEffet: true, planId: true } },
      contratRecurrent: { select: { dateSignature: true } },
      releve: { select: { commercialId: true, commercialNom: true, arrete: { select: { mois: true } } } },
    },
    orderBy: [{ jourSignature: 'asc' }, { libelle: 'asc' }, { id: 'asc' }],
  });
  const retenus: ContratEtat[] = [];
  for (const l of lignes) {
    const figee = l.jourSignature ? dateSeuleEnJourCivil(l.jourSignature) : null;
    const actuelle = l.contratRecurrent.dateSignature ? dateSeuleEnJourCivil(l.contratRecurrent.dateSignature) : null;
    const jour = actuelle ?? figee;
    const moisDu = l.releve.arrete.mois;
    if (!jour || !retenu(r, jour, moisDu)) continue;
    const mois = l.moisOrigine ?? moisDu;
    retenus.push({
      contratId: l.contratRecurrentId, libelle: l.libelle, type: l.type as TypeContratCommissionne, client: { id: l.clientId, nom: l.clientNom },
      commercialId: l.releve.commercialId, commercial: l.releve.commercialNom,
      jourSignature: jour, jourSignatureFigee: figee !== jour || actuelle === null ? figee : null, signatureVidee: actuelle === null,
      jourDebut: dateSeuleEnJourCivil(l.jourDebut),
      version: l.version ? { id: l.version.id, dateEffet: dateSeuleEnJourCivil(l.version.dateEffet), plan: { id: l.version.planId, nom: l.planNom ?? '' } } : null,
      mode: l.mode as ModeContrat, valeur: l.valeur!.toNumber(), detail: l.detailBase as unknown as DetailBaseContrat, commission: l.commission!.toNumber(),
      mois, moisDu, statutMois: statut(r, mois), tardif: l.moisOrigine !== null, fige: true, groupe: r.groupe(moisDu), arreteLe: r.arreteLe(moisDu),
      exerciceAnterieur: anterieur(r, jour),
    });
  }
  return retenus;
}

// Mois non arrêtés à calculer pour les contrats (règle 6 du cadrage) : le mois où se compte chaque contrat non figé signé au plus
// tard à la date (un contrat tardif se compte au premier mois ouvert, déjà calculé), et le mois de référence des contrats sans
// signature (même règle que le calcul : mois de commission du jour, ou le premier mois ouvert s'il le dépasse).
export async function moisDesContrats(r: RegleEtat, faitGenerateur: FaitGenerateur, jourCoupure: number | null, aujourdhui: string): Promise<string[]> {
  const commun = { ...filtreNonFige, commercialId: { not: null } };
  const [signes, nonSignes] = await Promise.all([
    prisma.contratRecurrent.findMany({ where: { ...commun, dateSignature: { lte: new Date(`${r.date}T00:00:00.000Z`) } }, select: { dateSignature: true } }),
    prisma.contratRecurrent.count({ where: { ...commun, dateSignature: null } }),
  ]);
  const mois = new Set<string>();
  for (const c of signes) {
    const m = moisDeLAffaire(dateSeuleEnJourCivil(c.dateSignature!), faitGenerateur, jourCoupure, r.arretes);
    if (m !== TARDIVE) mois.add(m);
  }
  if (nonSignes) {
    const ouvert = moisOuvert(r.arretes);
    const civil = moisDuJour(aujourdhui, jourCoupure);
    mois.add(ouvert && ouvert > civil ? ouvert : civil);
  }
  return [...mois];
}

// Contrats chiffrés et sans montant du calcul indicatif d'un mois non arrêté (calculerMoisExact avec tardifsDejaListes).
export function contratsDuCalcul(r: RegleEtat, m: string, c: CommercialExact, nomPlan: ReadonlyMap<string, string>) {
  const versionLue = (v: ContratCompte['version'] | null): VersionLue => (v ? { id: v.id, dateEffet: v.dateEffet, plan: { id: v.planId, nom: nomPlan.get(v.planId) ?? '' } } : null);
  const chiffres: Array<{ ligne: ContratEtat; compte: ContratCompte }> = [];
  for (const k of c.contrats) {
    const jour = k.contrat.jourSignature;
    if (!jour || !retenu(r, jour, m)) continue;
    const mois = k.moisOrigine ?? m;
    chiffres.push({
      compte: k,
      ligne: {
        contratId: k.contrat.id, libelle: k.contrat.libelle, type: k.contrat.type, client: k.contrat.client, commercialId: c.compte.id, commercial: c.compte.name,
        jourSignature: jour, jourSignatureFigee: null, signatureVidee: false, jourDebut: k.contrat.jourDebut, version: versionLue(k.version),
        mode: k.mode, valeur: k.valeur.toNumber(), detail: k.detail, commission: k.commission.toNumber(),
        mois, moisDu: m, statutMois: statut(r, mois), tardif: !!k.moisOrigine, fige: false, groupe: r.groupe(m), arreteLe: r.arreteLe(m),
        exerciceAnterieur: anterieur(r, jour),
      },
    });
  }
  const sansMontant: ContratSansMontantEtat[] = [];
  for (const k of c.contratsSansMontant) {
    const jour = k.contrat.jourSignature;
    if (jour && jour > r.date) continue;
    sansMontant.push({
      contratId: k.contrat.id, libelle: k.contrat.libelle, type: k.contrat.type, client: k.contrat.client, commercialId: c.compte.id, commercial: c.compte.name,
      jourSignature: jour, jourDebut: k.contrat.jourDebut, version: versionLue(k.version), motif: k.motif, levable: MOTIFS_LEVABLES_ETAT.includes(k.motif),
      mois: jour ? (k.moisOrigine ?? m) : null, exerciceAnterieur: anterieur(r, jour),
    });
  }
  return { chiffres, sansMontant };
}

// Contrats sans commercial dont le commercial peut encore se saisir (règle 5 c du cadrage) : actifs, signés dans un mois non arrêté
// au plus tard à la date, ou sans date de signature. Un contrat sans commercial signé dans un mois arrêté n'est pas listé, ni un
// contrat terminé : son commercial ne se saisit plus (PATCH /api/contrats-recurrents/:id/commercial, 409).
export async function contratsSansCommercial(r: RegleEtat, faitGenerateur: FaitGenerateur, jourCoupure: number | null): Promise<ContratSansMontantEtat[]> {
  const dernier = dernierJourArrete(r.arretes);
  const signature = { lte: new Date(`${r.date}T00:00:00.000Z`), ...(dernier ? { gt: new Date(`${dernier}T00:00:00.000Z`) } : {}) };
  const lus = await prisma.contratRecurrent.findMany({
    where: { ...filtreNonFige, statut: 'ACTIF', commercialId: null, OR: [{ dateSignature: null }, { dateSignature: signature }] },
    select: { id: true, libelle: true, type: true, dateSignature: true, dateDebut: true, client: { select: { id: true, raisonSociale: true, nomCommercial: true } } },
    orderBy: [{ dateSignature: 'asc' }, { libelle: 'asc' }, { id: 'asc' }],
  });
  return lus.map((c) => {
    const jour = c.dateSignature ? dateSeuleEnJourCivil(c.dateSignature) : null;
    const m = jour ? moisDeLAffaire(jour, faitGenerateur, jourCoupure, r.arretes) : null;
    return {
      contratId: c.id, libelle: c.libelle, type: c.type as TypeContratCommissionne, client: nomClient(c.client), commercialId: null, commercial: null,
      jourSignature: jour, jourDebut: dateSeuleEnJourCivil(c.dateDebut), version: null, motif: 'COMMERCIAL_A_SAISIR' as const, levable: true,
      mois: m && m !== TARDIVE ? m : null, exerciceAnterieur: anterieur(r, jour),
    };
  });
}

// Tri des listes rendues : par date de signature (sans date en dernier), commercial, libellé.
export const ordreContrats = <T extends { jourSignature: string | null; commercial: string | null; libelle: string }>(x: T, y: T) =>
  (x.jourSignature ?? '9999').localeCompare(y.jourSignature ?? '9999') || (x.commercial ?? '').localeCompare(y.commercial ?? '', 'fr') || x.libelle.localeCompare(y.libelle, 'fr');
