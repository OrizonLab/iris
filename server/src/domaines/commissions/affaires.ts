import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { AFFAIRE_NON_ANNULEE } from '../../droits/perimetres';
import { decimalToNumber } from '../../commun/montants';
import { dateSeuleEnJourCivil, jourCivilEntreprise } from '../../commun/dates';
import type { Parametres } from '../parametres/metier';
import { computeChantierMetrics } from '../chantiers/suivi';
import { avecCoutsSuites, interventionsDuDevisDesChantiers } from '../chantiers/coutsSuites';
import { joursPaiementComplet } from './paiementComplet';

// ---------------------------------------------------------------------------
// Affaires d'un mois de commission (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, version 1 § 3 et version 2).
// - Affaire : chantier non annulé qui a un commercial (règle 5 adoptée et M6 : une affaire annulée est exclue). Un devis converti
//   en intervention ou en contrat seul ne donne aucune commission. La commission suit le commercial du chantier (règle 6).
// - Fait générateur (réglage de la société, décision A5 du 16-10-2026) :
//   - commande : jour de la signature du devis converti en chantier (DevisSignature.signeLe, dans le fuseau actuel de la
//     société) ; base = total HT de ce devis ; chantier sans devis signé : fin des travaux, sur la marge (règle 4) ;
//   - fin des travaux : première clôture (Chantier.premiereClotureLe), à défaut, pour un chantier Terminé sans première clôture
//     (clos avant le lot), sa date de fin (B4) ; un chantier en cours sans première clôture n'est jamais compté ; réouverture et
//     date corrigée sans effet (règle 3) ; base = marge commerciale réelle ;
//   - paiement complet : ./paiementComplet.ts ; base = marge commerciale réelle.
// - Marge commerciale réelle : vendu moins dépenses, coûts des suites et de l'intervention du devis compris (avecCoutsSuites),
//   calculée sans la condition margeCommercialeActive (règle 13, M7).
// - Base nette (réponses de Nelson du 27-12-2026 à Q-I-5, « CA à la commande, marge sinon », et à Q-I-18, avoirs partiels
//   seulement) : moins le HT des avoirs partiels émis sur les factures du chantier et sur celles de l'intervention issue du même
//   devis, dont le prix est dans la base (réponse de Nelson du 28-12-2026 à Q-I-23, « Oui, comme ceux du chantier ») ; ni ceux
//   d'une suite, dont le prix n'y est pas, ni un avoir d'annulation. Comme pour la marge (avecCoutsSuites), l'intervention du
//   devis ne compte que rattachée au chantier de son devis (choix par défaut, à confirmer).
//   Les avoirs émis à la date du calcul sont tous déduits (montants indicatifs, recalculés à chaque lecture ; choix par défaut).
// - Chiffre d'affaires de l'affaire, pour l'objectif de CA (M10) : base commande, total HT du devis ; base marge, vendu ; net
//   des mêmes avoirs partiels.
// - Jour du plan (réponses à Q-I-2 et Q-I-17) : jour de la signature du devis ; chantier sans devis signé : jour de sa création.
// ---------------------------------------------------------------------------

export type FaitGenerateur = 'COMMANDE' | 'FIN_TRAVAUX' | 'PAIEMENT_COMPLET';

// Détail de la base, figé à l'arrêté (R-I2-5, R-1100-2 a) : vendu ou total HT du devis, avoirs partiels déduits (numéro, jour,
// HT, facture d'origine), et, pour une base marge, dépenses par poste, heures comprises, et marge commerciale réelle.
export type AvoirDeduit = { numero: string | null; jour: string; totalHt: number; factureOrigine: string | null; origine: 'CHANTIER' | 'INTERVENTION_DEVIS' };
export type DetailBase = {
  vendu: number;
  avoirs: AvoirDeduit[];
  depenses: { materielReel: number; mainOeuvreReelle: number; totalDepenses: number; heuresRealisees: number } | null;
  marge: number | null;
};

// Affaire tardive (arretes.ts) : listée au premier mois ouvert avec le jour de son fait générateur et son mois d'origine ; son
// complément (complements.ts, I-2b-2b) se calcule sur le détail de sa base (AffaireTardiveDetaillee).
export type AffaireTardive = { chantierId: string; chantier: string; commercialId: string; faitGenerateur: FaitGenerateur; jourFaitGenerateur: string; moisOrigine: string };

export type AffaireDuMois = {
  chantierId: string;
  chantier: string;
  devis: { id: string; numero: string; version: number } | null;
  commercialId: string;
  baremeReduit: boolean;
  faitGenerateur: FaitGenerateur;
  jourFaitGenerateur: string;
  jourPlan: string;
  nature: 'CA' | 'MARGE';
  base: Prisma.Decimal;
  chiffreAffaires: Prisma.Decimal;
  avoirsPartielsHt: Prisma.Decimal;
  detail: DetailBase;
};

// Jour d'une date métier : une date-seule (minuit UTC) est lue telle quelle, un instant dans le fuseau de la société.
function jourMetier(date: Date, fuseau: string): string {
  return date.toISOString().endsWith('T00:00:00.000Z') ? dateSeuleEnJourCivil(date) : jourCivilEntreprise(date, fuseau);
}

// Jour de clôture retenu par le calcul (B4), ou null pour un chantier non clos.
export function jourClotureCalcul(c: { premiereClotureLe: Date | null; statut: string; dateFin: Date | null }, fuseau: string): string | null {
  if (c.premiereClotureLe) return dateSeuleEnJourCivil(c.premiereClotureLe);
  if (c.statut === 'TERMINE' && c.dateFin) return jourMetier(c.dateFin, fuseau);
  return null;
}

export type AffaireTardiveDetaillee = AffaireDuMois & { moisOrigine: string };

// Jour du fait générateur de chaque affaire jamais figée (règle 2) : chantiers non annulés qui ont un commercial. Avec
// `figeesComprises` (statistiques des commerciaux, I-3c-2), les affaires figées par un arrêté aussi, au jour que leur donne le
// réglage actuel.
export async function joursDesAffaires(options: { faitGenerateur: FaitGenerateur; fuseau: string; commercialId?: string; figeesComprises?: boolean }) {
  const { faitGenerateur, fuseau } = options;
  const chantiers = await prisma.chantier.findMany({
    where: {
      ...AFFAIRE_NON_ANNULEE, commercialId: options.commercialId ?? { not: null }, ...(options.figeesComprises ? {} : { ligneArreteCommission: { is: null } }),
    },
    select: {
      id: true, nom: true, client: true, commercialId: true, baremeReduit: true, statut: true, dateFin: true, premiereClotureLe: true, createdAt: true, budgetGlobalVendu: true,
    },
  });
  const conversions = await prisma.devisConversion.findMany({
    where: { cibleType: 'CHANTIER', cibleId: { in: chantiers.map((c) => c.id) } },
    select: { cibleId: true, devis: { select: { id: true, numero: true, version: true, totalHt: true, signature: { select: { signeLe: true } } } } },
  });
  const devisDuChantier = new Map(conversions.filter((c) => c.devis.signature).map((c) => [c.cibleId, c.devis]));

  // Jour du fait générateur de chaque chantier.
  const clos = new Map<string, string>();
  for (const c of chantiers) { const jour = jourClotureCalcul(c, fuseau); if (jour) clos.set(c.id, jour); }
  const paiements = faitGenerateur === 'PAIEMENT_COMPLET' ? await joursPaiementComplet(clos, fuseau) : new Map<string, string>();
  const jours: Array<{ c: typeof chantiers[number]; fait: FaitGenerateur; jour: string }> = [];
  for (const c of chantiers) {
    const devis = devisDuChantier.get(c.id);
    let fait: FaitGenerateur = faitGenerateur;
    let jour: string | null | undefined;
    if (faitGenerateur === 'COMMANDE' && devis?.signature) jour = jourCivilEntreprise(devis.signature.signeLe, fuseau);
    else if (faitGenerateur === 'PAIEMENT_COMPLET') jour = paiements.get(c.id);
    else { fait = 'FIN_TRAVAUX'; jour = clos.get(c.id); }
    if (jour) jours.push({ c, fait, jour });
  }
  return { devisDuChantier, jours };
}

// Affaires d'un mois : celles dont le fait générateur tombe dans le mois `cle` selon `moisDe` (arretes.ts : mois d'une affaire
// d'après les arrêtés), jamais celles déjà figées par un arrêté (règle 2). Avec `origineTardive` (premier mois ouvert), les
// affaires tardives aussi, détaillées comme celles du mois, avec leur mois d'origine (I-2b-2b).
export async function affairesDuMois(options: {
  cle: string; moisDe: (jour: string) => string; faitGenerateur: FaitGenerateur; fuseau: string; parametres: Parametres; commercialId?: string;
  origineTardive?: (jour: string) => string;
}): Promise<{ affaires: AffaireDuMois[]; tardives: AffaireTardive[]; affairesTardives: AffaireTardiveDetaillee[] }> {
  const { cle, moisDe, faitGenerateur, fuseau, parametres } = options;
  const tardives: AffaireTardive[] = [];
  const { devisDuChantier, jours } = await joursDesAffaires({ faitGenerateur, fuseau, commercialId: options.commercialId });
  const retenus: Array<typeof jours[number] & { origine: string | null }> = [];
  for (const j of jours) {
    const mois = moisDe(j.jour);
    if (mois === cle) retenus.push({ ...j, origine: null });
    else if (options.origineTardive && mois === 'TARDIVE') {
      const origine = options.origineTardive(j.jour);
      retenus.push({ ...j, origine });
      tardives.push({ chantierId: j.c.id, chantier: j.c.nom, commercialId: j.c.commercialId!, faitGenerateur: j.fait, jourFaitGenerateur: j.jour, moisOrigine: origine });
    }
  }
  if (!retenus.length) return { affaires: [], tardives, affairesTardives: [] };

  const ids = retenus.map((r) => r.c.id);
  const { avoirsParChantier, detailAvoirs } = await avoirsPartielsDesChantiers(ids, fuseau);
  const { marges, depenses } = await margesReelles(retenus.filter((r) => !(r.fait === 'COMMANDE')).map((r) => r.c.id), parametres);

  const detaillees = retenus.map(({ c, fait, jour, origine }) => {
    const devis = devisDuChantier.get(c.id) ?? null;
    const avoirsPartielsHt = avoirsParChantier.get(c.id) ?? new Prisma.Decimal(0);
    const nature = fait === 'COMMANDE' ? 'CA' as const : 'MARGE' as const;
    const vendu = nature === 'CA' ? new Prisma.Decimal(devis!.totalHt) : new Prisma.Decimal(c.budgetGlobalVendu);
    const brute = nature === 'CA' ? vendu : (marges.get(c.id) ?? new Prisma.Decimal(0));
    return {
      chantierId: c.id, chantier: c.nom, commercialId: c.commercialId!, baremeReduit: c.baremeReduit,
      devis: devis ? { id: devis.id, numero: devis.numero, version: devis.version } : null,
      faitGenerateur: fait, jourFaitGenerateur: jour,
      jourPlan: devis?.signature ? jourCivilEntreprise(devis.signature.signeLe, fuseau) : jourCivilEntreprise(c.createdAt, fuseau),
      nature, base: brute.minus(avoirsPartielsHt), chiffreAffaires: vendu.minus(avoirsPartielsHt), avoirsPartielsHt,
      detail: {
        vendu: vendu.toNumber(), avoirs: detailAvoirs.get(c.id) ?? [],
        depenses: nature === 'MARGE' ? (depenses.get(c.id) ?? null) : null, marge: nature === 'MARGE' ? brute.toNumber() : null,
      },
      origine,
    };
  });
  const affaires: AffaireDuMois[] = detaillees.filter((a) => a.origine === null).map(({ origine: _o, ...a }) => a);
  const affairesTardives: AffaireTardiveDetaillee[] = detaillees.filter((a) => a.origine !== null).map(({ origine, ...a }) => ({ ...a, moisOrigine: origine! }));
  return { affaires, tardives, affairesTardives };
}

// Avoirs partiels émis déduits de la base de chaque chantier (Q-I-18, Q-I-23 ; règles en tête de fichier) : total HT et détail.
export async function avoirsPartielsDesChantiers(ids: string[], fuseau: string) {
  const avoirsParChantier = new Map<string, Prisma.Decimal>();
  const detailAvoirs = new Map<string, AvoirDeduit[]>();
  if (!ids.length) return { avoirsParChantier, detailAvoirs };
  const interventionsDevis = await interventionsDuDevisDesChantiers(prisma, ids);
  const avoirs = await prisma.facture.findMany({
    where: {
      type: 'AVOIR', estAvoirAnnulation: false, statut: { not: 'BROUILLON' },
      factureOrigine: { OR: [{ chantierId: { in: ids } }, { interventionId: { in: [...interventionsDevis.keys()] }, intervention: { chantierId: { in: ids } } }] },
    },
    select: {
      numero: true, dateEmission: true, totalHt: true,
      factureOrigine: { select: { numero: true, chantierId: true, interventionId: true, intervention: { select: { chantierId: true } } } },
    },
    orderBy: [{ dateEmission: 'asc' }, { numero: 'asc' }],
  });
  for (const a of avoirs) {
    const origine = a.factureOrigine!;
    const duDevis = origine.interventionId ? interventionsDevis.get(origine.interventionId) : undefined;
    const id = origine.chantierId && ids.includes(origine.chantierId) ? origine.chantierId : (duDevis && origine.intervention?.chantierId === duDevis ? duDevis : undefined);
    if (!id) continue;
    avoirsParChantier.set(id, (avoirsParChantier.get(id) ?? new Prisma.Decimal(0)).plus(a.totalHt));
    const liste = detailAvoirs.get(id) ?? [];
    liste.push({
      numero: a.numero, jour: jourMetier(a.dateEmission, fuseau), totalHt: new Prisma.Decimal(a.totalHt).toNumber(), factureOrigine: origine.numero,
      origine: origine.chantierId === id ? 'CHANTIER' : 'INTERVENTION_DEVIS',
    });
    detailAvoirs.set(id, liste);
  }
  return { avoirsParChantier, detailAvoirs };
}

// Marge commerciale réelle de chaque chantier (vendu moins dépenses, coûts des suites et de l'intervention du devis compris),
// calculée sans la condition margeCommercialeActive (règle 13, M7), et ses dépenses par poste.
export async function margesReelles(ids: string[], parametres: Parametres) {
  const marges = new Map<string, Prisma.Decimal>();
  const depenses = new Map<string, NonNullable<DetailBase['depenses']>>();
  if (!ids.length) return { marges, depenses };
  const complets = await avecCoutsSuites(decimalToNumber(await prisma.chantier.findMany({
    where: { id: { in: ids } },
    include: { achats: { where: { archivedAt: null } }, pointages: { where: { archivedAt: null } } },
  })) as Array<{ id: string }>);
  for (const c of complets) {
    const m = computeChantierMetrics(c, { ...parametres, margeCommercialeActive: true }, true);
    marges.set(c.id, new Prisma.Decimal(String(m.margeCommerciale ?? 0)));
    depenses.set(c.id, { materielReel: m.materielReel, mainOeuvreReelle: m.moReel, totalDepenses: m.totalDepenses, heuresRealisees: m.heuresRealisees });
  }
  return { marges, depenses };
}
