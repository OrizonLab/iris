import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { aujourdHuiEntreprise, FUSEAU_HORAIRE_PAR_DEFAUT } from '../../commun/dates';
import { journaliserAdministration, verrouillerReglage } from '../../commun/journal-administration';
import { isSuperAdminRole } from '../../droits/roles';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireSuperAdmin } from '../../http/gardes';
import { getCompanySettings } from '../administration/metier';
import { formatMontantFacture } from '../factures/metier';
import { type FaitGenerateur, joursDesAffaires } from './affaires';
import { AVERTISSEMENT_SANS_FAIT_GENERATEUR, calculerMoisExact } from './calcul';
import { METHODE_REPARTITION, VERROU_ARRETES, bornesMoisOuvert, lendemain, moisOuvert } from './arretes';
import { TYPES_CONTRATS_COMMISSIONNES } from './contrats';
import { REFUS_MOIS_COMMISSION, lireMoisCommission, moisDuJour } from './moisCommission';
import { figerMois, lireArretes, listerArretes } from './releve';

// ---------------------------------------------------------------------------
// Arrêté des commissions (lot (i), sous-lot I-2b-1 ; cadrage d'I-2b, version 3, § 2, #1080, commentaire 8145394636). En
// session seulement : aucune clé d'intégration, aucune route /api/v1 ; écran « Commissions » depuis I-3a.
// - POST /api/commissions/arretes { mois } : le super administrateur (droit cible remuneration.modifier) arrête un mois pour
//   tous les commerciaux (règle 10 ; Q-I-4, « Arrêté, puis complément ou correction ») ; il fige aussi les lignes d'un super
//   administrateur « aussi commercial », les siennes comprises : exception déclarée au refus « à soi-même » (choix 8 de #1081),
//   parce qu'un arrêté refusé à cause d'un seul compte bloquerait toute la société (choix par défaut, à confirmer).
//   Conditions (409) : fait générateur réglé ; mois qui suit le dernier arrêté (pour le premier arrêté, voir plus bas) ;
//   mois terminé (son dernier jour précède le jour de la société). Un arrêté ne s'annule jamais. Journal REMUNERATION, action
//   ARRETE. Verrou des arrêtés : deux arrêtés, ou un arrêté et une prime de suivi, ne se croisent pas. Depuis I-2b-2a : refus
//   (409) si le montant dû d'un commercial serait négatif (Q-I-21) ; les régularisations du mois sont figées sur les relevés.
//   Depuis I-2b-2b : les compléments des affaires tardives aussi, avec leurs affaires ; premier arrêté refusé (409) tant qu'un
//   mois plus ancien a une affaire (fait générateur dans ce mois, avec ou sans montant) ou une prime de suivi marquée (réponse
//   de Nelson du 28-12-2026 à R-1102-2, « Refuser ce premier arrêté », #1080, commentaire 8151612621) : on arrête alors depuis
//   ce mois-là, et rien ne se perd.
//   Depuis I-4b-1 (contrats.ts) : le premier arrêté est aussi refusé tant qu'un mois plus ancien a un contrat signé d'un
//   commercial (abonnement ou location financée, non annulé, avec ou sans montant), comme une affaire (règle 12 du cadrage d'I-4,
//   version 2). Depuis I-4b-2a (règles 11 et 12) : les contrats du mois et les contrats tardifs sont figés sur les relevés
//   (releve.ts). En attendant que le nouveau contrat désigne celui qu'il remplace (réponse de Nelson du 30-12-2026 à R-I4-4, sous-lot
//   I-4b-2b ; choix par défaut, à confirmer) : refus (409, texte de N-1136-3 de l'avis sur #1136) d'un mois qui compte un contrat
//   tardif quand un contrat annulé du même client, signé le même jour, a déjà été compté.
// - GET /api/commissions/arretes : l'administration (super administrateur, administrateur, directeur ; droit cible
//   remuneration.consulter), liste des arrêtés.
// - GET /api/commissions/prochain-arrete (I-3a) : l'administration, prochain mois à arrêter, avec ses bornes et l'indication
//   « terminé », le mois de commission du jour et l'indication « premier arrêté ».
// ---------------------------------------------------------------------------

export const REFUS_ARRETE_DEJA = 'Ce mois de commission est déjà arrêté.';
export const REFUS_ARRETE_ANTERIEUR = 'Ce mois précède le premier arrêté : il est réputé arrêté, sans relevé.';
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const refusOrdre = (cle: string) => `Les mois s'arrêtent dans l'ordre : le prochain mois à arrêter est ${libelleMois(cle)}.`;
export const refusPremierArrete = (cle: string) => `Le premier arrêté part du mois le plus ancien qui a une affaire, un contrat signé d'un commercial ou une prime de suivi marquée : arrêtez d'abord le mois ${libelleMois(cle)}.`;
// Texte de refus de la garde provisoire, proposé par l'avis de l'expert-comptable sur #1136 (N-1136-3) à la place de T27 b, qui
// supposait une confirmation ; mot pour mot.
export const refusContratRemplace = (cle: string) => `Un contrat annulé du même client, signé le même jour, a déjà été compté au mois ${libelleMois(cle)} : s’il s’agit du même contrat, sa commission serait versée deux fois. L’arrêté reste refusé tant que le nouveau contrat ne peut pas désigner celui qu’il remplace.`;
const refusNonTermine = (jour: string) => `Ce mois de commission n'est pas terminé : il s'arrête à partir du ${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}.`;

// Commercial parti (compte désactivé) : aucune commission à venir, la répartition sur les mois suivants est impossible (texte de
// R-1104-3 b de l'avis de l'expert-comptable sur #1104).
export const REFUS_ARRETE_COMMERCIAL_PARTI = 'Commercial parti, sans commission à venir : annulez la régularisation négative ; la société la poursuit hors d\'Iris, dans les limites des retenues et dans le délai de trois ans (C. trav. L. 3245-1).';
const refusMontantNegatif = (liste: { nom: string; excedent: number; parti: boolean }[]) =>
  `L'arrêté est refusé : le montant dû serait négatif pour ${liste.map((c) => `${c.nom} (excédent de ${formatMontantFacture(c.excedent)})`).join(', ')}. `
  + 'Annulez la régularisation négative et saisissez-la en plusieurs fois, sur ce mois et les suivants.'
  + (liste.some((c) => c.parti) ? ` ${REFUS_ARRETE_COMMERCIAL_PARTI}` : '');

class RefusArrete extends Error {}

// Mois le plus ancien, avant `cle`, qui a une affaire jamais figée (jour de son fait générateur avant le premier jour de `cle`,
// mois selon la coupure du jour), un contrat signé d'un commercial (I-4b-1, même règle, jour de signature) ou une prime de suivi
// marquée ; null sinon. Pour le premier arrêté seulement (R-1102-2).
async function moisAnterieurNonVide(tx: Prisma.TransactionClient, cle: string, premierJour: string, faitGenerateur: FaitGenerateur, jourCoupure: number | null, fuseau: string) {
  const [{ jours }, suivi, contrat] = await Promise.all([
    joursDesAffaires({ faitGenerateur, fuseau }),
    tx.primeMensuelleCommercial.findFirst({ where: { suiviAdministratif: true, periode: { lt: cle } }, orderBy: { periode: 'asc' }, select: { periode: true } }),
    tx.contratRecurrent.findFirst({
      where: { type: { in: [...TYPES_CONTRATS_COMMISSIONNES] }, statut: { not: 'ANNULE' }, commercialId: { not: null }, dateSignature: { lt: new Date(`${premierJour}T00:00:00.000Z`) } },
      orderBy: { dateSignature: 'asc' }, select: { dateSignature: true },
    }),
  ]);
  const anterieurs = jours.filter((j) => j.jour < premierJour).map((j) => moisDuJour(j.jour, jourCoupure));
  if (suivi) anterieurs.push(suivi.periode);
  if (contrat?.dateSignature) anterieurs.push(moisDuJour(contrat.dateSignature.toISOString().slice(0, 10), jourCoupure));
  return anterieurs.length ? anterieurs.sort()[0] : null;
}

export function enregistrerRoutesArretesCommissions(app: Express): void {
  app.get('/api/commissions/arretes', requireAuth, requireAdmin, async (_req, res) => {
    try {
      res.json(await listerArretes());
    } catch {
      res.status(500).json({ error: 'Lecture des arrêtés impossible.' });
    }
  });

  // Prochain mois à arrêter, pour l'écran des commissions (I-3a ; cadrage d'I-3, version 2, #1080, § 3, B1 du contrôle de
  // cohérence) : avec un arrêté, le mois qui suit le dernier ; sans arrêté, le mois le plus ancien qui a une affaire, un contrat
  // signé d'un commercial (I-4b-1) ou une prime de suivi marquée (règle du refus du premier arrêté), à défaut le mois de commission
  // du jour (fuseau et coupure de la société).
  // Lecture indicative : l'arrêté refait chaque contrôle sous verrou.
  app.get('/api/commissions/prochain-arrete', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const societe = await getCompanySettings();
      const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
      const aujourdhui = aujourdHuiEntreprise(fuseau);
      const [arretes, reglages] = await Promise.all([
        lireArretes(),
        prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } }),
      ]);
      const jourCoupure = reglages?.commissionJourCoupure ?? null;
      const duJour = moisDuJour(aujourdhui, jourCoupure);
      let mois = moisOuvert(arretes);
      if (!mois) {
        mois = duJour;
        if (reglages?.commissionFaitGenerateur) {
          const { premierJour } = bornesMoisOuvert(duJour, jourCoupure, arretes);
          const plusAncien = await moisAnterieurNonVide(prisma, duJour, premierJour, reglages.commissionFaitGenerateur as FaitGenerateur, jourCoupure, fuseau);
          if (plusAncien) mois = plusAncien;
        }
      }
      const { premierJour, dernierJour } = bornesMoisOuvert(mois, jourCoupure, arretes);
      res.json({ mois, premierJour, dernierJour, termine: dernierJour < aujourdhui, moisDuJour: duJour, premier: !arretes.length });
    } catch {
      res.status(500).json({ error: 'Lecture du prochain mois à arrêter impossible.' });
    }
  });

  app.post('/api/commissions/arretes', requireAuth, requireSuperAdmin, async (req, res) => {
    const cle = lireMoisCommission(req.body?.mois);
    if (!cle) return res.status(400).json({ error: REFUS_MOIS_COMMISSION });
    const auteur = (req as AuthRequest).user!;
    try {
      const societe = await getCompanySettings();
      const aujourdhui = aujourdHuiEntreprise(societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
      const resultat = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${VERROU_ARRETES}))::text AS verrou`;
        const arretes = await lireArretes(tx);
        const ouvert = moisOuvert(arretes);
        if (ouvert && cle < arretes[0].mois) throw new RefusArrete(REFUS_ARRETE_ANTERIEUR);
        if (ouvert && cle < ouvert) throw new RefusArrete(REFUS_ARRETE_DEJA);
        if (ouvert && cle !== ouvert) throw new RefusArrete(refusOrdre(ouvert));
        // Réglages lus une fois, sous le verrou de leur ligne, et passés au calcul : les bornes figées sont celles contrôlées.
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const reglages = await tx.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } });
        if (!reglages?.commissionFaitGenerateur) throw new RefusArrete(AVERTISSEMENT_SANS_FAIT_GENERATEUR);
        const { premierJour, dernierJour } = bornesMoisOuvert(cle, reglages.commissionJourCoupure ?? null, arretes);
        if (dernierJour >= aujourdhui) throw new RefusArrete(refusNonTermine(lendemain(dernierJour)));
        if (!arretes.length) {
          const plusAncien = await moisAnterieurNonVide(
            tx, cle, premierJour, reglages.commissionFaitGenerateur as FaitGenerateur, reglages.commissionJourCoupure ?? null, societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT,
          );
          if (plusAncien) throw new RefusArrete(refusPremierArrete(plusAncien));
        }
        const mois = await calculerMoisExact(cle, arretes, { reglages });
        // Montant dû négatif (réponse de Nelson du 28-12-2026 à Q-I-21, « Refuser l'arrêté du mois ») : seules les régularisations
        // négatives peuvent le rendre négatif ; le refus nomme chaque commercial et son excédent.
        // Contrat tardif peut-être recréé après l'annulation d'un contrat déjà compté (R-I4-4, garde provisoire jusqu'à I-4b-2b ; un
        // contrat recréé à une autre date de signature lui échappe, ce qu'I-4b-2b couvrira).
        for (const k of mois.commerciaux.flatMap((c) => c.contrats.filter((t) => t.moisOrigine))) {
          const deja = await tx.ligneContratCommission.findFirst({
            where: { contratCompteId: { not: null }, clientId: k.contrat.client.id, jourSignature: new Date(`${k.contrat.jourSignature}T00:00:00.000Z`), contratRecurrent: { statut: 'ANNULE' } },
            select: { releve: { select: { arrete: { select: { mois: true } } } } },
          });
          if (deja) throw new RefusArrete(refusContratRemplace(deja.releve.arrete.mois));
        }
        const negatifs = mois.commerciaux.filter((c) => c.montantDu.isNegative());
        if (negatifs.length) throw new RefusArrete(refusMontantNegatif(negatifs.map((c) => ({ nom: c.compte.name, excedent: c.montantDu.negated().toNumber(), parti: !c.compte.actif }))));
        const compte = await tx.user.findUnique({ where: { id: auteur.id }, select: { name: true } });
        const arrete = await figerMois(tx, mois, { methode: METHODE_REPARTITION, auteurId: auteur.id, auteurNom: compte?.name ?? '' });
        const total = mois.commerciaux.reduce((s, c) => s.plus(c.montantDu), new Prisma.Decimal(0));
        const jj = (jour: string) => jour.split('-').reverse().join('-');
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'ARRETE', cibleId: arrete.id, cibleLibelle: `Commissions ${cle.slice(5, 7)}-${cle.slice(0, 4)}`,
          detail: `Mois du ${jj(mois.premierJour)} au ${jj(mois.dernierJour)} : ${mois.commerciaux.length} relevé(s), montant dû total ${formatMontantFacture(total.toNumber())}`,
          concerneSuperAdmin: mois.commerciaux.some((c) => isSuperAdminRole(c.compte.role)),
        });
        return arrete;
      }, { timeout: 60000 });
      res.status(201).json({ id: resultat.id, mois: resultat.mois });
    } catch (error) {
      if (error instanceof RefusArrete) return res.status(409).json({ error: error.message });
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: REFUS_ARRETE_DEJA });
      res.status(500).json({ error: 'Arrêté des commissions impossible.' });
    }
  });
}
