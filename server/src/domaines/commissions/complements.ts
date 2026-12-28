import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { jourDe } from '../plansCommerciaux/metier';
import { auCentime } from './bareme';
import type { AffaireTardiveDetaillee, FaitGenerateur } from './affaires';
import { type ArreteResume, bornesMoisRepute, moisOrigineTardive } from './arretes';
import { type AffaireCalculee, type Attribution, type Version, calculerCompte, versionDuJour } from './calcul';

// ---------------------------------------------------------------------------
// Compléments des affaires tardives (lot (i), sous-lot I-2b-2b ; cadrage d'I-2b, version 3, § 3.10, #1080, commentaire
// 8145394636 ; version 4, § 1, commentaire 8149529018). Réponse de Nelson du 27-12-2026 à Q-I-4 (« Arrêté, puis complément ou
// correction »). Pour chaque commercial et chaque mois d'origine k de ses affaires tardives, au premier mois ouvert :
//   Cₖ = max(0 ; arrondi(recalcul de k) − montant calculé arrêté de k − compléments déjà figés pour k).
// - Recalcul de k (commission et primes, hors compléments et régularisations) : affaires comptées figées par l'arrêté de k et
//   affaires tardives de k déjà payées par un complément, sur leurs bases figées, avoirs compris, sans déduire à nouveau un
//   avoir émis depuis (R-1100-2 c) ; plus ses affaires tardives non figées, sur leurs bases du jour. Versions de la base
//   (immuables) ; objectifs et prime de suivi figés sur le relevé de k (sans relevé : version du premier jour de k et prime de
//   suivi marquée pour k) ; fait générateur figé de k.
// - Mois réputé arrêté (antérieur au premier arrêté) : montant arrêté nul ; bornes et fait générateur du premier arrêté
//   (R-1102-1 de l'avis de l'expert-comptable sur #1102 : complément calculé mois par mois, coupure figée du premier arrêté).
// - Une affaire tardive sans plan, ou postérieure à la date de fin du contrat, est listée sans montant avec son mois d'origine
//   (montant par différence après la fin du contrat, comme au mois) ; figée avec le complément, elle ne compte plus (règle 2).
//   Date de fin du contrat : celle appliquée au mois d'origine, figée sur son relevé (§ 2.5 et § 3.10 : « refait sur ses données
//   figées ») ; sans relevé de k, celle du compte au jour du calcul. Une date reportée ou effacée après l'arrêté de k (report par
//   le super administrateur, retour du compte aux commerciaux) ne fait pas payer une affaire de k que son relevé excluait.
// - Complément jamais négatif ; dû au commercial parti. Une affaire tardive en perte, figée avec un complément nul, reste dans le
//   recalcul de son mois d'origine et réduit les compléments suivants de ce mois ; elle ne se régularise pas, sinon elle serait
//   déduite deux fois (option (A) de R-1106-1 de l'avis de l'expert-comptable sur #1106, confirmée par Nelson le 28-12-2026 :
//   « Oui, ne pas la régulariser », #1080, commentaire 8161952880).
// ---------------------------------------------------------------------------

type AffaireRecalcul = AffaireCalculee & { tardive: AffaireTardiveDetaillee | null };
export type ComplementExact = {
  moisOrigine: string;
  statutOrigine: 'ARRETE' | 'REPUTE_ARRETE';
  recalculExact: Prisma.Decimal;
  montantArreteOrigine: Prisma.Decimal;
  complementsAnterieurs: Prisma.Decimal;
  montant: Prisma.Decimal;
  lignes: Array<{ affaire: AffaireTardiveDetaillee; version: Version; part: Prisma.Decimal }>;
  sansMontant: Array<{ affaire: AffaireTardiveDetaillee; motif: 'SANS_PLAN' | 'APRES_FIN_CONTRAT'; version: Version | null; difference: Prisma.Decimal | null }>;
};
export type CompteComplement = { id: string; finContrat: string | null; attributions: readonly Attribution[] };

const zero = () => new Prisma.Decimal(0);
const versionDeLaBase = (v: Prisma.VersionPlanCommercialGetPayload<object>): Version => ({ ...v, dateEffet: jourDe(v.dateEffet) });

// Compléments du premier mois ouvert, par commercial, rangés par mois d'origine.
export async function complementsDuMois(options: {
  arretes: readonly ArreteResume[];
  tardives: readonly AffaireTardiveDetaillee[];
  comptes: readonly CompteComplement[];
  versionsParPlan: ReadonlyMap<string, Version[]>;
}): Promise<Map<string, ComplementExact[]>> {
  const { arretes, tardives, versionsParPlan } = options;
  const resultat = new Map<string, ComplementExact[]>();
  if (!tardives.length) return resultat;
  const ids = [...new Set(tardives.map((t) => t.commercialId))];
  const moisOrigines = [...new Set(tardives.map((t) => t.moisOrigine))];
  const [releves, lignesComplements, complementsFiges, suivisReputes] = await Promise.all([
    prisma.releveCommission.findMany({
      where: { commercialId: { in: ids }, arrete: { mois: { in: moisOrigines } } },
      select: {
        commercialId: true, totalExact: true, objectifs: true, dateFinContrat: true, arrete: { select: { mois: true } },
        lignes: { where: { source: 'MOIS', part: { not: null } }, select: { versionId: true, bareme: true, base: true, chiffreAffaires: true } },
      },
    }),
    prisma.ligneArreteCommission.findMany({
      where: { source: 'COMPLEMENT', moisOrigine: { in: moisOrigines }, part: { not: null }, releve: { commercialId: { in: ids } } },
      select: { moisOrigine: true, versionId: true, bareme: true, base: true, chiffreAffaires: true, releve: { select: { commercialId: true } } },
    }),
    prisma.complementCommission.findMany({
      where: { moisOrigine: { in: moisOrigines }, releve: { commercialId: { in: ids } } },
      select: { moisOrigine: true, montant: true, releve: { select: { commercialId: true } } },
    }),
    prisma.primeMensuelleCommercial.findMany({
      where: { commercialId: { in: ids }, periode: { in: moisOrigines.filter((k) => k < arretes[0].mois) }, suiviAdministratif: true },
      select: { commercialId: true, periode: true },
    }),
  ]);
  const objectifsFiges = (r: (typeof releves)[number]) => r.objectifs as { version: { id: string } | null; suiviAdministratif: boolean };
  const idsVersions = new Set<string>();
  for (const r of releves) {
    for (const l of r.lignes) idsVersions.add(l.versionId!);
    const v = objectifsFiges(r).version;
    if (v) idsVersions.add(v.id);
  }
  for (const l of lignesComplements) idsVersions.add(l.versionId!);
  const versions = new Map((await prisma.versionPlanCommercial.findMany({ where: { id: { in: [...idsVersions] } } })).map((v) => [v.id, versionDeLaBase(v)]));
  const figee = (l: { versionId: string | null; bareme: string; base: Prisma.Decimal; chiffreAffaires: Prisma.Decimal }) => ({
    affaire: { baremeReduit: l.bareme === 'REDUIT', base: new Prisma.Decimal(l.base.toString()), chiffreAffaires: new Prisma.Decimal(l.chiffreAffaires.toString()), tardive: null } as AffaireRecalcul,
    version: versions.get(l.versionId!)!,
  });

  for (const compte of options.comptes) {
    const siennes = tardives.filter((t) => t.commercialId === compte.id);
    if (!siennes.length) continue;
    const complements: ComplementExact[] = [];
    for (const k of [...new Set(siennes.map((t) => t.moisOrigine))].sort()) {
      const deK = siennes.filter((t) => t.moisOrigine === k);
      const arrete = arretes.find((a) => a.mois === k);
      const statutOrigine = arrete ? 'ARRETE' as const : 'REPUTE_ARRETE' as const;
      const premierJour = arrete ? arrete.premierJour : bornesMoisRepute(k, arretes).premierJour;
      const faitGenerateur: FaitGenerateur = (arrete ?? arretes[0]).faitGenerateur;
      const releve = releves.find((r) => r.commercialId === compte.id && r.arrete.mois === k);
      const finContrat = releve ? (releve.dateFinContrat ? jourDe(releve.dateFinContrat) : null) : compte.finContrat;
      const comptees: Array<{ affaire: AffaireRecalcul; version: Version }> = [
        ...(releve?.lignes ?? []).map(figee),
        ...lignesComplements.filter((l) => l.moisOrigine === k && l.releve.commercialId === compte.id).map(figee),
      ];
      const sansMontant: ComplementExact['sansMontant'] = [];
      for (const affaire of deK) {
        const version = versionDuJour(compte.attributions, versionsParPlan, affaire.jourPlan) ?? versionDuJour(compte.attributions, versionsParPlan, affaire.jourFaitGenerateur);
        if (finContrat && affaire.jourFaitGenerateur > finContrat) sansMontant.push({ affaire, motif: 'APRES_FIN_CONTRAT', version, difference: null });
        else if (!version) sansMontant.push({ affaire, motif: 'SANS_PLAN', version: null, difference: null });
        else comptees.push({ affaire: { ...affaire, tardive: affaire }, version });
      }
      let versionObjectifs: Version | null;
      let suiviMarque: boolean;
      if (releve) {
        const o = objectifsFiges(releve);
        versionObjectifs = o.version ? (versions.get(o.version.id) ?? null) : null;
        suiviMarque = o.suiviAdministratif;
      } else {
        versionObjectifs = compte.finContrat && premierJour > compte.finContrat ? null : versionDuJour(compte.attributions, versionsParPlan, premierJour);
        suiviMarque = !arrete && suivisReputes.some((s) => s.commercialId === compte.id && s.periode === k);
      }
      const recalcul = calculerCompte(comptees, versionObjectifs, suiviMarque, faitGenerateur);
      for (const s of sansMontant) {
        if (s.motif === 'APRES_FIN_CONTRAT' && s.version) {
          s.difference = calculerCompte([...comptees, { affaire: { ...s.affaire, tardive: s.affaire }, version: s.version }], versionObjectifs, suiviMarque, faitGenerateur).totalExact.minus(recalcul.totalExact);
        }
      }
      const montantArreteOrigine = releve ? auCentime(new Prisma.Decimal(releve.totalExact.toString())) : zero();
      const complementsAnterieurs = complementsFiges.filter((c) => c.moisOrigine === k && c.releve.commercialId === compte.id).reduce((s, c) => s.plus(c.montant.toString()), zero());
      const brut = recalcul.montantDu.minus(montantArreteOrigine).minus(complementsAnterieurs);
      complements.push({
        moisOrigine: k, statutOrigine, recalculExact: recalcul.totalExact, montantArreteOrigine, complementsAnterieurs,
        montant: brut.gt(0) ? brut : zero(),
        lignes: recalcul.lignes.filter((l) => l.affaire.tardive).map((l) => ({ affaire: l.affaire.tardive!, version: l.version, part: l.part })),
        sansMontant,
      });
    }
    resultat.set(compte.id, complements);
  }
  return resultat;
}

// Mois d'origine des affaires tardives (arretes.ts), pour affairesDuMois.
export const origineDesTardives = (arretes: readonly ArreteResume[]) => (jour: string) => moisOrigineTardive(jour, arretes).mois;
