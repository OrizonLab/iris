import type { Express } from 'express';
import { prisma } from '../../db';
import { isCommercialLike } from '../../droits/roles';
import { voitCoutMainOeuvre } from '../../droits/visibilite';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin } from '../../http/gardes';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, dateIsoStricte } from '../../commun/dates';
import { getCompanySettings } from '../administration/metier';
import { getParametres } from '../parametres/metier';
import { REFUS_PAS_COMMERCIAL } from '../plansCommerciaux/metier';
import { calculerCommissions } from './calcul';
import { moisOuvert, statutMois } from './arretes';
import { REFUS_DATE_ETAT, REFUS_DATE_ETAT_FUTURE, contexteEtat, etatDesCommissions } from './etat';
import { lireArretes, lireReleveArrete } from './releve';
import { REFUS_MOIS_COMMISSION, lireMoisCommission, moisDuJour } from './moisCommission';

// ---------------------------------------------------------------------------
// Lecture du calcul des commissions (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, version 1 § 3.1 et version 2, M1, M7).
// En session seulement : aucune clé d'intégration, aucune route /api/v1. Écran « Commissions » de l'administration depuis I-3a.
// - GET /api/commissions?mois=AAAA-MM : l'administration (super administrateur, administrateur, directeur ; droit cible
//   remuneration.consulter), tous les comptes calculés ; les lignes d'un super administrateur « aussi commercial » sont lues
//   comme son plan aujourd'hui (M1).
// - GET /api/commissions/mes-commissions?mois=AAAA-MM : le commercial et l'administrateur « aussi commercial », ses seules lignes,
//   par affaire (réponse de Nelson du 27-12-2026 à Q-I-9, « Oui, comme aujourd'hui ») ; marge commerciale masquée par la
//   société (margeCommercialeActive décochée) : le montant reste lu, mais aucune base de nature marge ne lui est rendue, ni les
//   totaux qui en dépendent, comme sa marge aujourd'hui (M7). Limite (choix 8 de #1096, à confirmer) : les montants rendus par
//   affaire et par version, rapportés à une ligne de CA du même barème ou au barème de « mon plan », redonnent cette base par
//   le calcul ; le masquage ne la protège pas. Une ligne comptée de nature marge masquée (mois et compléments) garde l'indicateur
//   `enPerte` (base négative), pour que l'écran écrive la perte « sans part » au lieu d'une part de 0,00 € (N-3 de l'avis de
//   l'expert-comptable sur #1110, N7 de #1111) : seul le signe de la base est rendu ; la part nulle le laisse deviner quand la
//   commission du mois est positive, pas quand elle est nulle. Une affaire sans montant ne le reçoit pas.
// - Écran « Mes commissions » de Résultat commercial depuis I-3c-1 : sans `mois`, la route lit le mois de commission du jour
//   (fuseau et jour de coupure de la société) ; la réponse porte toujours `moisDuJour`, borne de la navigation de l'écran. Mois
//   de transition (coupure changée après le dernier arrêté, Q-I-19) : un jour que la nouvelle coupure placerait dans un mois déjà
//   arrêté appartient au mois ouvert (moisDeLAffaire, arretes.ts) ; le mois du jour est alors ce mois ouvert, comme la borne de
//   l'écran de l'administration (dernierMoisNavigable).
// - Mois arrêté (I-2b-1, releve.ts) : les deux routes lisent le relevé figé, dans la même forme, avec le même masquage (poids
//   de la répartition et détail d'une base marge compris) ; mois antérieur au premier arrêté : réputé arrêté, sans relevé.
// - Compléments des affaires tardives (I-2b-2b, complements.ts) : au premier mois ouvert, calculés ; au mois arrêté, figés ; les
//   lignes de leurs affaires suivent le même masquage que celles du mois.
// - GET /api/commissions/etat?date=JJ-MM-AAAA ou AAAA-MM-JJ (I-3c-3a, etat.ts) : état des commissions acquises à une date, mêmes lecteurs que
//   GET /api/commissions ; sans date, clôture du dernier exercice clos, sinon le jour de la société ; date future refusée. Le
//   détail des bases des affaires (dépenses, coût de main-d'œuvre) n'y est pas rendu. Depuis I-4b-3 (etatContrats.ts), il rend
//   aussi les commissions de contrats et les contrats sans montant : du contrat, ce que montre le relevé (client, libellé,
//   signature, commission, détail de la base, alerte), et les contrats actifs sans commercial encore saisissable.
// ---------------------------------------------------------------------------

type LigneMasquable = { nature: string; base: number | null; detailBase: unknown; enPerte?: boolean };
type Masquable = {
  lignes: LigneMasquable[]; sansMontant: LigneMasquable[];
  complements: Array<{ lignes: LigneMasquable[]; sansMontant: LigneMasquable[] }>;
  totaux: { baseStandard: number | null; baseReduite: number | null; poidsStandard: number | null; poidsReduit: number | null };
  versions: Array<{ baseStandard: number | null; baseReduite: number | null; poidsStandard: number | null; poidsReduit: number | null }>;
};

// Lecture d'un mois : relevé figé s'il est arrêté, calcul indicatif sinon.
async function lireCommissions(mois: string, options: { commercialId?: string } = {}) {
  const arretes = await lireArretes();
  if (statutMois(mois, arretes) === 'ARRETE') return (await lireReleveArrete(mois, options))!;
  return calculerCommissions(mois, arretes, options);
}

// Retire, pour le commercial, la base de nature marge et les totaux et bases par version qui en dépendent (M7) ; les montants
// restent rendus et redonnent cette base par le calcul (limite ci-dessus).
function sansMargeMasquee<C extends Masquable>(c: C): C {
  const masquer = <T extends LigneMasquable>(l: T): T => (l.nature === 'MARGE' ? { ...l, base: null, detailBase: null } : l);
  // Indicateur de perte sur les seules lignes comptées (mois et compléments), où l'écran écrit la perte « sans part » : une affaire
  // sans montant n'a pas de part et l'écran ne lit pas l'indicateur pour elle ; le signe de sa base y serait la seule donnée de
  // marge rendue.
  const masquerComptee = <T extends LigneMasquable>(l: T): T =>
    (l.nature === 'MARGE' ? { ...masquer(l), enPerte: l.base !== null && Number(l.base) < 0 } : l);
  const aMarge = c.lignes.some((l) => l.nature === 'MARGE') || c.sansMontant.some((l) => l.nature === 'MARGE');
  const sansBases = <T extends Masquable['versions'][number]>(v: T): T => ({ ...v, baseStandard: null, baseReduite: null, poidsStandard: null, poidsReduit: null });
  return {
    ...c,
    lignes: c.lignes.map(masquerComptee),
    sansMontant: c.sansMontant.map(masquer),
    complements: c.complements.map((k) => ({ ...k, lignes: k.lignes.map(masquerComptee), sansMontant: k.sansMontant.map(masquer) })),
    totaux: aMarge ? sansBases(c.totaux) : c.totaux,
    versions: aMarge ? c.versions.map(sansBases) : c.versions,
  };
}

// Coût de main-d'œuvre et total des dépenses qui l'inclut, dans le détail de la base : réservés à l'administration, comme sur la
// fiche des chantiers (MODELE-DROITS-COMPTES, « Taux horaire et coût de main-d'œuvre », #134 ; chantierSansCoutMainOeuvre). Le
// commercial garde le matériel, les heures et la marge (Q-I-9) ; la déduction par différence reste la limite documentée.
function sansCoutMainOeuvre<C extends Masquable>(c: C): C {
  const retirer = <T extends LigneMasquable>(l: T): T => {
    const detail = l.detailBase as { depenses?: Record<string, unknown> | null } | null;
    return detail?.depenses ? { ...l, detailBase: { ...detail, depenses: { ...detail.depenses, mainOeuvreReelle: null, totalDepenses: null } } } : l;
  };
  return {
    ...c, lignes: c.lignes.map(retirer), sansMontant: c.sansMontant.map(retirer),
    complements: c.complements.map((k) => ({ ...k, lignes: k.lignes.map(retirer), sansMontant: k.sansMontant.map(retirer) })),
  };
}

export function enregistrerRoutesCalculCommissions(app: Express): void {
  app.get('/api/commissions', requireAuth, requireAdmin, async (req, res) => {
    const mois = lireMoisCommission(req.query.mois);
    if (!mois) return res.status(400).json({ error: REFUS_MOIS_COMMISSION });
    try {
      res.json(await lireCommissions(mois));
    } catch {
      res.status(500).json({ error: 'Calcul des commissions impossible.' });
    }
  });

  app.get('/api/commissions/etat', requireAuth, requireAdmin, async (req, res) => {
    try {
      const contexte = await contexteEtat();
      let date = contexte.dateParDefaut;
      if (req.query.date !== undefined) {
        const lue = dateIsoStricte(req.query.date)?.slice(0, 10) ?? null;
        if (!lue) return res.status(400).json({ error: REFUS_DATE_ETAT });
        if (lue > contexte.aujourdhui) return res.status(400).json({ error: REFUS_DATE_ETAT_FUTURE });
        date = lue;
      }
      res.json({ ...(await etatDesCommissions(date, contexte)), dateParDefaut: contexte.dateParDefaut });
    } catch {
      res.status(500).json({ error: 'Lecture de l’état des commissions impossible.' });
    }
  });

  app.get('/api/commissions/mes-commissions', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthRequest).user!;
      const compte = await prisma.user.findUnique({ where: { id: authUser.id }, select: { role: true, estCommercial: true } });
      if (!compte || !isCommercialLike(compte)) return res.status(403).json({ error: REFUS_PAS_COMMERCIAL });
      const [societe, reglages, arretes] = await Promise.all([
        getCompanySettings(),
        prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionJourCoupure: true } }),
        lireArretes(),
      ]);
      const civil = moisDuJour(aujourdHuiEntreprise(societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT), reglages?.commissionJourCoupure ?? null);
      const ouvert = moisOuvert(arretes);
      const duJour = ouvert && ouvert > civil ? ouvert : civil;
      const mois = req.query.mois === undefined ? duJour : lireMoisCommission(req.query.mois);
      if (!mois) return res.status(400).json({ error: REFUS_MOIS_COMMISSION });
      const [calcul, parametres] = await Promise.all([lireCommissions(mois, { commercialId: authUser.id }), getParametres()]);
      const siennes = (calcul.commerciaux as Array<Masquable & { commercial: { id: string } }>).filter((c) => c.commercial.id === authUser.id);
      const { commerciaux: _tous, ...entete } = calcul;
      const lue = siennes[0] ?? null;
      const ligne = lue && !voitCoutMainOeuvre(req) ? sansCoutMainOeuvre(lue) : lue;
      res.json({ ...entete, moisDuJour: duJour, commercial: ligne && !parametres.margeCommercialeActive ? sansMargeMasquee(ligne) : ligne });
    } catch {
      res.status(500).json({ error: 'Calcul de vos commissions impossible.' });
    }
  });
}
