import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { dateSeuleEnJourCivil, jourCivilEntreprise } from '../../commun/dates';
import { interventionsDuDevisDesChantiers } from '../chantiers/coutsSuites';

// ---------------------------------------------------------------------------
// Fait générateur « paiement complet » (lot (i), sous-lot I-2a-2 ; réponse de Nelson du 27-12-2026 à Q-I-6, « Terminée et
// factures payées » ; réserve R-I2-2 de l'expert-comptable ; B2, B3 et M13 du cadrage d'I-2a, version 2).
// - Factures prises en compte : celles du chantier, de l'intervention issue du même devis et des suites dont les coûts entrent
//   dans sa marge (chantiers/coutsSuites.ts), et non celles des autres interventions de l'affaire (lecture retenue, à corriger
//   par Nelson si besoin).
// - Conditions, à la fin d'un jour D de la société : chantier clos au plus tard ce jour ; au moins une facture émise dont le
//   total n'est pas couvert en totalité par ses avoirs émis (totaux ou partiels) ; reste dû nul ou négatif sur toutes les
//   factures émises (TTC, moins avoirs émis, moins règlements datés au plus tard D et non contre-passés à cette date, comme
//   soldesFactures de reglements/metier.ts lu à la date D).
// - Date : le premier jour où ces conditions sont réunies, soit celui de l'événement qui solde la dernière facture (règlement,
//   avoir), ou la clôture si elle est postérieure. Posée une fois : un événement postérieur (facture émise, contre-passation)
//   ne la déplace ni ne l'efface (lecture retenue, R-I2-2). Lue sur l'historique daté, à chaque calcul.
// ---------------------------------------------------------------------------

type FactureHistorique = {
  jourEmission: string;
  totalTtc: Prisma.Decimal;
  avoirs: Array<{ jour: string; totalTtc: Prisma.Decimal }>;
  reglements: Array<{ jour: string; montant: Prisma.Decimal; jourContrepassation: string | null }>;
};

// Premier jour où le paiement est complet, ou null. Fonction pure.
export function jourPaiementComplet(jourCloture: string, factures: readonly FactureHistorique[]): string | null {
  const jours = new Set<string>([jourCloture]);
  for (const f of factures) {
    jours.add(f.jourEmission);
    for (const a of f.avoirs) jours.add(a.jour);
    for (const r of f.reglements) { jours.add(r.jour); if (r.jourContrepassation) jours.add(r.jourContrepassation); }
  }
  for (const jour of [...jours].filter((j) => j >= jourCloture).sort()) {
    const emises = factures.filter((f) => f.jourEmission <= jour);
    if (!emises.length) continue;
    let nonCouverte = false;
    let solde = true;
    for (const f of emises) {
      const avoirs = f.avoirs.filter((a) => a.jour <= jour).reduce((s, a) => s.plus(a.totalTtc), new Prisma.Decimal(0));
      const regle = f.reglements
        .filter((r) => r.jour <= jour && !(r.jourContrepassation && r.jourContrepassation <= jour))
        .reduce((s, r) => s.plus(r.montant), new Prisma.Decimal(0));
      if (avoirs.lt(f.totalTtc)) nonCouverte = true;
      if (f.totalTtc.minus(avoirs).minus(regle).gt(0)) { solde = false; break; }
    }
    if (nonCouverte && solde) return jour;
  }
  return null;
}

// Jours de paiement complet des chantiers clos donnés (identifiant → jour de clôture), lus en base.
export async function joursPaiementComplet(closParChantier: ReadonlyMap<string, string>, fuseau: string): Promise<Map<string, string>> {
  const resultat = new Map<string, string>();
  const chantierIds = [...closParChantier.keys()];
  if (!chantierIds.length) return resultat;
  const interventionsDevis = await interventionsDuDevisDesChantiers(prisma, chantierIds);
  const interventions = await prisma.intervention.findMany({
    where: { chantierId: { in: chantierIds }, OR: [{ interventionInitialeId: { not: null } }, { id: { in: [...interventionsDevis.keys()] } }] },
    select: { id: true, chantierId: true },
  });
  const chantierDeIntervention = new Map(interventions.map((i) => [i.id, i.chantierId!]));
  const factures = await prisma.facture.findMany({
    where: {
      type: 'FACTURE', statut: { in: ['EMISE', 'REGLEE', 'ANNULEE'] },
      OR: [{ chantierId: { in: chantierIds } }, { interventionId: { in: [...chantierDeIntervention.keys()] } }],
    },
    select: {
      chantierId: true, interventionId: true, dateEmission: true, totalTtc: true,
      avoirs: { where: { type: 'AVOIR', statut: { not: 'BROUILLON' } }, select: { dateEmission: true, totalTtc: true } },
      affectationsReglement: { select: { montant: true, reglement: { select: { dateReglement: true, statut: true, contrepasseLe: true } } } },
    },
  });
  const parChantier = new Map<string, FactureHistorique[]>();
  for (const f of factures) {
    const chantierId = f.chantierId && closParChantier.has(f.chantierId) ? f.chantierId : (f.interventionId ? chantierDeIntervention.get(f.interventionId) : undefined);
    if (!chantierId) continue;
    const liste = parChantier.get(chantierId) ?? [];
    liste.push({
      jourEmission: dateSeuleEnJourCivil(f.dateEmission),
      totalTtc: new Prisma.Decimal(f.totalTtc),
      avoirs: f.avoirs.map((a) => ({ jour: dateSeuleEnJourCivil(a.dateEmission), totalTtc: new Prisma.Decimal(a.totalTtc) })),
      reglements: f.affectationsReglement.map((a) => ({
        jour: dateSeuleEnJourCivil(a.reglement.dateReglement),
        montant: new Prisma.Decimal(a.montant),
        // Un règlement contre-passé sans date connue est réputé l'avoir été dès son enregistrement (le plus prudent).
        jourContrepassation: a.reglement.statut === 'CONTREPASSE'
          ? (a.reglement.contrepasseLe ? jourCivilEntreprise(a.reglement.contrepasseLe, fuseau) : dateSeuleEnJourCivil(a.reglement.dateReglement))
          : null,
      })),
    });
    parChantier.set(chantierId, liste);
  }
  for (const [chantierId, jourCloture] of closParChantier) {
    const jour = jourPaiementComplet(jourCloture, parChantier.get(chantierId) ?? []);
    if (jour) resultat.set(chantierId, jour);
  }
  return resultat;
}
