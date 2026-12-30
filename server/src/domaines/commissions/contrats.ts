import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { entierDecimal } from '../../commun/montants';
import { arrondiCentimes, prixExactPeriode, texteDecimal } from '../contratsRecurrents/remise';
import type { Version } from './calcul';

// ---------------------------------------------------------------------------
// Commissions sur contrats récurrents, en lecture (lot (i), sous-lot I-4b-1 ; cadrage d'I-4, version 2, #1080, commentaire
// 8185095911, règles 4 à 10 ; avis de l'expert-comptable sur le cadrage, commentaire 8185077143). Réponses de Nelson : Q-I-7 A
// (« Dans le plan, hors maintenance » : réglage de la version par type de contrat), Q-I-8 A (une résiliation ne change rien),
// Q-I-16 (fin du contrat du commercial, préavis compris), et du 30-12-2026 (commentaire 8213041674) aux cartes C-1 (« Celles du
// début, tout l'engagement ») et C-5 (« Selon une case du plan »).
// - Contrats : abonnements (location de matériel en propre comprise) et locations financées, jamais la maintenance ; un contrat
//   annulé (statut ANNULE) n'est ni compté ni listé ; un contrat résilié, de toute nature, reste compté (R-I4-2), sauf une
//   rétractation quand la version applicable porte la case « la rétractation du client annule la commission » (C-5) : il n'est
//   alors pas compté et se liste sans montant, au motif définitif RETRACTATION (recommandation 2 de l'avis sur #1134).
// - Date : le jour de signature, rangé dans son mois de commission selon le jour de coupure ; le fait générateur des affaires ne
//   s'applique pas (règle 4). Version : celle du plan du commercial du contrat au jour de signature (règle 5), sans le repli des
//   affaires sur le fait générateur. Sans commercial : ni compté ni listé. Mode « Aucune » pour ce type : ni compté ni listé.
// - Base « en développé » (règle 6, C-1, C-2 en lecture retenue) : abonnement, somme des prix de la période des lignes dont la
//   validité couvre le jour du début du contrat, chacun tel que la fiche du contrat l'affiche (prixExactPeriode, remise ou prix
//   saisi compris, arrondi une fois par ligne au centime), multipliée par le nombre de périodes de l'engagement (engagement ÷
//   périodicité, fraction exacte) ; location financée, loyer HT × engagement ÷ périodicité. Augmentation exclue : une ligne ouverte
//   par une augmentation commence après le début.
// - Base « à la prise de commande » (règle 7, C-3 en lecture retenue) : montant mensuel = prix de la période des mêmes lignes ÷ mois
//   de la période (location financée : loyer HT ÷ mois de la période) ; possible sans engagement.
// - Arrondi (avis, § 3.2, recommandation suivie, choix par défaut à confirmer) : la base (en développé) ou le montant mensuel (à la
//   prise de commande) est arrondi au centime, demi au-dessus, puis affiché ; la commission se calcule sur ce montant affiché et
//   s'arrondit une seule fois au centime, contrat par contrat (règle 9, T25), avant de s'ajouter au montant dû du mois, hors barème
//   et hors objectifs (règle 8).
// - Sans montant (T21, T22) : signature à saisir ; loyer HT à saisir (location financée) ; aucun plan en vigueur à la signature ;
//   commercial parti avant la signature ; contrat sans engagement en mode « en développé ».
// - Arrêté (sous-lot I-4b-2a ; règles 11 et 12 ; R-I4-3) : un contrat compté avec un montant à un arrêté est figé
//   (LigneContratCommission.contratCompteId) et n'est plus jamais lu ici ; un contrat signé dans un mois arrêté ou réputé arrêté,
//   jamais compté, est compté entier au premier mois ouvert, avec son mois d'origine, selon la version et le commercial du jour de
//   signature (contratsTardifs, T23) ; sans montant, il n'y est listé que s'il n'a encore figuré sur aucun relevé figé.
// - Contrat remplacé (sous-lot I-4b-2b ; réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne l'ancien ») : un contrat
//   qui désigne un contrat annulé déjà compté ne reçoit que la différence entre sa commission et celle déjà comptée, jamais
//   négative d'office (T27 a) ; une différence négative se corrige par une régularisation motivée.
// Fonctions pures, en entiers exacts (BigInt), comme remise.ts ; la lecture en base est faite par contratsDuMois et contratsTardifs.
// ---------------------------------------------------------------------------

export const TYPES_CONTRATS_COMMISSIONNES = ['ABONNEMENT', 'LOCATION'] as const;
export type TypeContratCommissionne = typeof TYPES_CONTRATS_COMMISSIONNES[number];
export type ModeContrat = 'DEVELOPPE' | 'PRISE_COMMANDE';
export type MotifContratSansMontant = 'SIGNATURE_A_SAISIR' | 'LOYER_A_SAISIR' | 'SANS_PLAN' | 'APRES_FIN_CONTRAT' | 'SANS_ENGAGEMENT' | 'RETRACTATION';
// Motif qui peut être levé par une saisie (T21) ; les autres sont définitifs (T22).
export const MOTIFS_LEVABLES: readonly MotifContratSansMontant[] = ['SIGNATURE_A_SAISIR', 'LOYER_A_SAISIR'];

type LigneLue = { designation: string; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal; prixPeriodeHt: Prisma.Decimal | null; periodePrix: string; dateDebut: Date; dateFin: Date | null };
export type ContratLu = {
  id: string; libelle: string; type: TypeContratCommissionne; commercialId: string; client: { id: string; nom: string };
  jourSignature: string | null; jourDebut: string; periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null;
  tauxRemise: Prisma.Decimal | null; loyerHt: Prisma.Decimal | null; retracte: boolean; lignes: LigneLue[];
  // Contrat remplacé, avec sa commission déjà comptée et le mois de l'arrêté qui l'a figée (I-4b-2b) ; null sinon.
  remplace: { contratId: string; libelle: string; mois: string; commission: Prisma.Decimal } | null;
};

const jour = (d: Date) => d.toISOString().slice(0, 10);
const centimes = (v: Prisma.Decimal) => entierDecimal(texteDecimal(v, 2), 2);
const euros = (c: bigint) => new Prisma.Decimal(c.toString()).dividedBy(100);

// Mode et valeur de la version pour un type de contrat ; null pour « Aucune ».
export function reglageDuType(version: Version, type: TypeContratCommissionne): { mode: ModeContrat; valeur: Prisma.Decimal } | null {
  const mode = type === 'LOCATION' ? version.recurrentLocationMode : version.recurrentAbonnementMode;
  const valeur = type === 'LOCATION' ? version.recurrentLocationValeur : version.recurrentAbonnementValeur;
  if ((mode !== 'DEVELOPPE' && mode !== 'PRISE_COMMANDE') || valeur === null) return null;
  return { mode, valeur: new Prisma.Decimal(valeur) };
}

// Contrat exclu par la case de la rétractation (C-5) de la version applicable.
export const exclusParRetractation = (contrat: Pick<ContratLu, 'retracte'>, version: Version | null): boolean => !!version && contrat.retracte && version.retractationAnnuleCommission === true;

// Lignes retenues d'un abonnement (C-1) : prix « par mois » dont la validité couvre le jour du début (date de début au plus ce jour,
// date de fin vide ou au moins ce jour) ; une ligne retirée (fin la veille de son début) ne couvre aucun jour. Une ligne « par an »
// d'abonnement n'existe qu'en données de test (avis, R-I4-1 ; règle 4) : ignorée.
export function lignesRetenues(contrat: Pick<ContratLu, 'jourDebut' | 'lignes'>): LigneLue[] {
  return contrat.lignes.filter((l) => l.periodePrix === 'MOIS' && jour(l.dateDebut) <= contrat.jourDebut && (!l.dateFin || jour(l.dateFin) >= contrat.jourDebut));
}

export type DetailBaseContrat = {
  periodiciteMois: number; dureeEngagementMois: number | null; tauxRemise: number | null;
  // Abonnement : chaque ligne retenue et son prix de la période au centime ; location financée : liste vide.
  lignes: Array<{ designation: string; quantite: number; prixPeriode: number }>;
  // Prix de la période (somme des lignes) ou loyer HT de la période.
  prixPeriode: number;
  // En développé : nombre de périodes (engagement ÷ périodicité, fraction exacte, lue à quatre décimales) et base au centime.
  periodes: number | null; base: number | null;
  // À la prise de commande : montant mensuel au centime.
  montantMensuel: number | null;
  // Contrat remplacé (I-4b-2b) : commission calculée de ce contrat, commission déjà comptée pour l'autre, différence (signée).
  remplacement?: { contratId: string; libelle: string; mois: string; commissionCalculee: number; commissionComptee: number; difference: number };
};
export type CommissionContrat =
  | { compte: true; mode: ModeContrat; valeur: Prisma.Decimal; detail: DetailBaseContrat; commission: Prisma.Decimal }
  | { compte: false; motif: MotifContratSansMontant };

// Commission d'un contrat signé, sa version applicable connue (mode autre que « Aucune ») : base, détail et commission au centime, ou
// motif sans montant. Le départ du commercial et l'absence de plan se lisent avant (commissionDuContrat).
export function calculerCommissionContrat(contrat: ContratLu, reglage: { mode: ModeContrat; valeur: Prisma.Decimal }): CommissionContrat {
  const P = BigInt(contrat.periodiciteFacturationMois);
  const t = entierDecimal(texteDecimal(reglage.valeur, 2), 2); // centièmes de pour cent
  let prix: bigint;
  let lignes: DetailBaseContrat['lignes'] = [];
  if (contrat.type === 'LOCATION') {
    if (contrat.loyerHt === null) return { compte: false, motif: 'LOYER_A_SAISIR' };
    prix = centimes(contrat.loyerHt);
  } else {
    const retenues = lignesRetenues(contrat).map((l) => {
      const exact = prixExactPeriode(l, { type: contrat.type, terme: contrat.terme, periodiciteFacturationMois: contrat.periodiciteFacturationMois, tauxRemise: contrat.tauxRemise });
      return { designation: l.designation, quantite: l.quantite.toNumber(), centimes: arrondiCentimes(exact.n, exact.d) };
    });
    prix = retenues.reduce((s, l) => s + l.centimes, 0n);
    lignes = retenues.map((l) => ({ designation: l.designation, quantite: l.quantite, prixPeriode: euros(l.centimes).toNumber() }));
  }
  const commun = {
    periodiciteMois: contrat.periodiciteFacturationMois, dureeEngagementMois: contrat.dureeEngagementMois,
    tauxRemise: contrat.tauxRemise === null ? null : contrat.tauxRemise.toNumber(), lignes, prixPeriode: euros(prix).toNumber(),
  };
  if (reglage.mode === 'DEVELOPPE') {
    if (contrat.dureeEngagementMois === null) return { compte: false, motif: 'SANS_ENGAGEMENT' };
    const E = BigInt(contrat.dureeEngagementMois);
    const base = arrondiCentimes(prix * E, P);
    const commission = arrondiCentimes(base * t, 10000n);
    return {
      compte: true, mode: 'DEVELOPPE', valeur: reglage.valeur, commission: euros(commission),
      detail: { ...commun, periodes: Math.round((contrat.dureeEngagementMois / contrat.periodiciteFacturationMois) * 10000) / 10000, base: euros(base).toNumber(), montantMensuel: null },
    };
  }
  const mensuel = arrondiCentimes(prix, P);
  return {
    compte: true, mode: 'PRISE_COMMANDE', valeur: reglage.valeur, commission: euros(arrondiCentimes(mensuel * t, 10000n)),
    detail: { ...commun, periodes: null, base: null, montantMensuel: euros(mensuel).toNumber() },
  };
}

// moisOrigine : mois de commission d'un contrat tardif (signé dans un mois arrêté ou réputé arrêté), null sinon.
export type ContratCompte = { contrat: ContratLu; version: Version; mode: ModeContrat; valeur: Prisma.Decimal; detail: DetailBaseContrat; commission: Prisma.Decimal; moisOrigine?: string | null };
export type ContratSansMontant = { contrat: ContratLu; version: Version | null; motif: MotifContratSansMontant; moisOrigine?: string | null };

// Sort d'un contrat signé d'un commercial dans son mois (règles 5 et 10) : ignoré (null : mode « Aucune »), compté, ou listé sans
// montant ; une rétractation exclue par la case du plan est listée avec un motif définitif (recommandation 2 de l'avis de
// l'expert-comptable sur #1134).
// Commission d'un contrat qui en remplace un autre (I-4b-2b, T27 a) : la différence avec la commission déjà comptée, ramenée à 0 si
// elle est négative ; le détail garde la commission calculée, celle déjà comptée et la différence.
function avecRemplacement(c: ContratCompte): ContratCompte {
  const r = c.contrat.remplace;
  if (!r) return c;
  const difference = c.commission.minus(r.commission);
  return {
    ...c, commission: difference.isNegative() ? new Prisma.Decimal(0) : difference,
    detail: { ...c.detail, remplacement: { contratId: r.contratId, libelle: r.libelle, mois: r.mois, commissionCalculee: c.commission.toNumber(), commissionComptee: r.commission.toNumber(), difference: difference.toNumber() } },
  };
}

export function commissionDuContrat(contrat: ContratLu, version: Version | null, finContrat: string | null): ContratCompte | ContratSansMontant | null {
  const reglage = version ? reglageDuType(version, contrat.type) : null;
  if (version && !reglage) return null;
  if (exclusParRetractation(contrat, version)) return { contrat, version, motif: 'RETRACTATION' };
  if (finContrat && contrat.jourSignature && contrat.jourSignature > finContrat) return { contrat, version, motif: 'APRES_FIN_CONTRAT' };
  if (!version || !reglage) return { contrat, version: null, motif: 'SANS_PLAN' };
  const calcul = calculerCommissionContrat(contrat, reglage);
  if (!calcul.compte) return { contrat, version, motif: calcul.motif };
  return avecRemplacement({ contrat, version, mode: calcul.mode, valeur: calcul.valeur, detail: calcul.detail, commission: calcul.commission });
}

export const estCompte = (c: ContratCompte | ContratSansMontant): c is ContratCompte => 'commission' in c;

const SELECT_CONTRAT = {
  id: true, libelle: true, type: true, commercialId: true, dateSignature: true, dateDebut: true, periodiciteFacturationMois: true, terme: true,
  dureeEngagementMois: true, tauxRemise: true, loyerHt: true, resiliationNature: true,
  client: { select: { id: true, raisonSociale: true, nomCommercial: true } },
  lignes: { select: { designation: true, quantite: true, prixUnitaireHt: true, prixPeriodeHt: true, periodePrix: true, dateDebut: true, dateFin: true }, orderBy: { ordre: 'asc' } },
  remplaceContrat: {
    select: {
      id: true, libelle: true, remplaceContratId: true,
      lignesCommission: { where: { contratCompteId: { not: null } }, select: { commission: true, releve: { select: { arrete: { select: { mois: true } } } } } },
    },
  },
} as const;
type ContratBrut = Prisma.ContratRecurrentGetPayload<{ select: typeof SELECT_CONTRAT }>;

const contratLu = (c: ContratBrut): ContratLu => ({
  id: c.id, libelle: c.libelle, type: c.type as TypeContratCommissionne, commercialId: c.commercialId!,
  client: { id: c.client.id, nom: c.client.nomCommercial || c.client.raisonSociale },
  jourSignature: c.dateSignature ? jour(c.dateSignature) : null, jourDebut: jour(c.dateDebut), periodiciteFacturationMois: c.periodiciteFacturationMois,
  terme: c.terme, dureeEngagementMois: c.dureeEngagementMois, tauxRemise: c.tauxRemise, loyerHt: c.loyerHt, retracte: c.resiliationNature === 'RETRACTATION',
  lignes: c.lignes,
  remplace: c.remplaceContrat?.lignesCommission[0]
    ? { contratId: c.remplaceContrat.id, libelle: c.remplaceContrat.libelle, mois: c.remplaceContrat.lignesCommission[0].releve.arrete.mois, commission: new Prisma.Decimal(c.remplaceContrat.lignesCommission[0].commission!.toString()) }
    : null,
});

// Commission déjà comptée pour un contrat remplacé qui en remplaçait lui-même un autre (contrat recréé plusieurs fois) : la sienne et
// celles de toute la chaîne, pour que le total versé reste la commission du dernier contrat (la ligne figée d'un contrat qui en
// remplace un autre ne porte que la différence). Le premier maillon est déjà lu ; on suit les suivants.
async function chaineComptee(c: ContratBrut, lu: ContratLu): Promise<ContratLu> {
  let id = c.remplaceContrat?.remplaceContratId ?? null;
  if (!lu.remplace || !id) return lu;
  let total = lu.remplace.commission;
  const vus = new Set([lu.id, lu.remplace.contratId]);
  while (id && !vus.has(id)) {
    vus.add(id);
    const maillon: { remplaceContratId: string | null; lignesCommission: Array<{ commission: Prisma.Decimal | null }> } | null = await prisma.contratRecurrent.findUnique({
      where: { id }, select: { remplaceContratId: true, lignesCommission: { where: { contratCompteId: { not: null } }, select: { commission: true } } },
    });
    if (!maillon) break;
    const commission = maillon.lignesCommission[0]?.commission;
    if (commission) total = total.plus(commission.toString());
    id = maillon.remplaceContratId;
  }
  return { ...lu, remplace: { ...lu.remplace, commission: total } };
}
const contratsLus = (bruts: ContratBrut[]) => Promise.all(bruts.map((c) => chaineComptee(c, contratLu(c))));

// Filtre commun : type commissionné, non annulé, avec un commercial (le sien si demandé), jamais compté à un arrêté.
const filtreContrats = (commercialId?: string) => ({
  type: { in: [...TYPES_CONTRATS_COMMISSIONNES] }, statut: { not: 'ANNULE' },
  commercialId: commercialId ? commercialId : { not: null },
  lignesCommission: { none: { contratCompteId: { not: null } } },
});

// Contrats d'un mois non arrêté : signés entre ses bornes (premier mois ouvert compris, depuis le lendemain du dernier jour
// arrêté), et, pour le mois de référence de la saisie (avecNonSignes), ceux qui n'ont pas de date de signature. Un contrat signé
// dans un mois arrêté ou réputé arrêté est lu par contratsTardifs.
export async function contratsDuMois(bornes: { premierJour: string; dernierJour: string }, options: { commercialId?: string; avecNonSignes: boolean }) {
  const commun = filtreContrats(options.commercialId);
  const signature = { gte: new Date(`${bornes.premierJour}T00:00:00.000Z`), lte: new Date(`${bornes.dernierJour}T00:00:00.000Z`) };
  const [signes, nonSignes] = await Promise.all([
    prisma.contratRecurrent.findMany({ where: { ...commun, dateSignature: signature }, select: SELECT_CONTRAT, orderBy: [{ dateSignature: 'asc' }, { libelle: 'asc' }] }),
    options.avecNonSignes
      ? prisma.contratRecurrent.findMany({ where: { ...commun, dateSignature: null }, select: SELECT_CONTRAT, orderBy: [{ createdAt: 'asc' }] })
      : Promise.resolve([] as ContratBrut[]),
  ]);
  return { signes: await contratsLus(signes), nonSignes: await contratsLus(nonSignes) };
}

// Contrats tardifs du premier mois ouvert (règle 12) : signés au plus tard le dernier jour arrêté (mois arrêtés et réputés arrêtés),
// jamais comptés ; dejaListe : le contrat figure déjà, sans montant, sur un relevé figé.
export async function contratsTardifs(dernierJourArrete: string, options: { commercialId?: string }) {
  const lus = await prisma.contratRecurrent.findMany({
    where: { ...filtreContrats(options.commercialId), dateSignature: { lte: new Date(`${dernierJourArrete}T00:00:00.000Z`) } },
    select: { ...SELECT_CONTRAT, lignesCommission: { select: { id: true }, take: 1 } }, orderBy: [{ dateSignature: 'asc' }, { libelle: 'asc' }],
  });
  const contrats = await contratsLus(lus);
  return lus.map((c, i) => ({ contrat: contrats[i], dejaListe: c.lignesCommission.length > 0 }));
}
