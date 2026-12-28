import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { aujourdHuiEntreprise, dateSeuleEnJourCivil, FUSEAU_HORAIRE_PAR_DEFAUT } from '../../commun/dates';
import { journaliserAdministration } from '../../commun/journal-administration';
import { isCommercialLike, isSuperAdminRole } from '../../droits/roles';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireSuperAdmin } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { getCompanySettings } from '../administration/metier';
import { formatMontantFacture } from '../factures/metier';
import { verrouillerArretesPartage } from '../utilisateurs/finContrat';
import { moisOuvert, statutMois } from './arretes';
import { calculerMoisExact } from './calcul';
import { lireMoisCommission } from './moisCommission';
import {
  AIDES_REGULARISATION, REFUS_ANNULATION_REGULARISATION_SOI, REFUS_REGULARISATION_AVANT_ARRETE, REFUS_REGULARISATION_CHANTIER,
  REFUS_REGULARISATION_COMMERCIAL, REFUS_REGULARISATION_DEJA_ANNULEE, REFUS_REGULARISATION_FIGEE, REFUS_REGULARISATION_MOIS_ORIGINE,
  REFUS_REGULARISATION_SOI, REGULARISATION_INTROUVABLE, RefusRegularisation, lireJourRegularisation, lireMontantRegularisation,
  lireMotifRegularisation, regularisationLue,
} from './regularisations';
import { lireArretes } from './releve';

// ---------------------------------------------------------------------------
// Routes des régularisations motivées (lot (i), sous-lot I-2b-2a ; cadrage d'I-2b, version 3, § 3.11 et § 5, et version 4,
// § 2, #1080, commentaires 8145394636 et 8149529018). En session seulement : aucune clé d'intégration, aucune route /api/v1,
// écran « Commissions » depuis I-3b (saisie et annulation au relevé du mois ouvert).
// - GET /api/commissions/regularisations[?commercialId=] : l'administration (super administrateur, administrateur, directeur ;
//   droit cible remuneration.consulter), toutes les régularisations, figées ou non, avec leur mois et les aides (AIDES_REGULARISATION).
// - POST /api/commissions/regularisations : le super administrateur (droit cible remuneration.modifier) saisit une régularisation
//   pour un commercial, jamais pour lui-même (M13) ; elle va au mois ouvert. Une régularisation négative qui rend négatif le
//   montant dû calculé à ce jour est acceptée, avec une alerte (l'arrêté du mois sera refusé s'il le reste : Q-I-21).
// - POST /api/commissions/regularisations/:id/annulation : le super administrateur annule, une fois et avec un motif, une
//   régularisation non figée qui ne le concerne pas. Depuis I-3b : l'annulation d'une régularisation positive qui rend négatif le
//   montant dû calculé à ce jour rend la même alerte que la saisie (R-1104-3 c).
// Journal REMUNERATION, actions REGULARISATION et ANNULATION_REGULARISATION. Verrou partagé des arrêtés : ni la saisie ni
// l'annulation ne croisent un arrêté.
// ---------------------------------------------------------------------------

const jj = (jour: string) => jour.split('-').reverse().join('-');
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const montantSigne = (m: Prisma.Decimal) => `${m.isNegative() ? '−' : '+'}${formatMontantFacture(m.abs().toNumber())}`;

// Commercial d'une régularisation : compte commercial (ou « aussi commercial »), ou qui a eu une attribution ou un relevé, actif,
// inactif ou parti (cadrage, version 3, § 3.11).
async function lireCommercial(tx: Prisma.TransactionClient, id: unknown) {
  if (typeof id !== 'string' || !id) throw new RefusRegularisation(400, REFUS_REGULARISATION_COMMERCIAL);
  const compte = await tx.user.findUnique({
    where: { id }, select: { id: true, name: true, role: true, estCommercial: true, _count: { select: { plansCommerciaux: true, relevesCommission: true } } },
  });
  if (!compte) throw new RefusRegularisation(400, REFUS_REGULARISATION_COMMERCIAL);
  if (!isCommercialLike(compte) && !compte._count.plansCommerciaux && !compte._count.relevesCommission) throw new RefusRegularisation(400, REFUS_REGULARISATION_COMMERCIAL);
  return compte;
}

// Alerte (choix par défaut, à confirmer) : montant dû du mois ouvert calculé à ce jour, après l'écriture, négatif (Q-I-21 : l'arrêté
// sera refusé s'il le reste). L'écriture est déjà faite : un échec de ce calcul rend une alerte nulle, jamais une erreur.
async function alerteMontantNegatif(ouvert: string | null, arretes: Awaited<ReturnType<typeof lireArretes>>, commercialId: string, nom: string): Promise<string | null> {
  if (!ouvert) return null;
  try {
    const mois = await calculerMoisExact(ouvert, arretes, { commercialId });
    const du = mois.commerciaux.find((c) => c.compte.id === commercialId)?.montantDu;
    return du && du.isNegative()
      ? `Le montant dû de ${nom} pour le mois ${libelleMois(ouvert)} est négatif à ce jour (${montantSigne(du)}) : l'arrêté de ce mois sera refusé s'il le reste.`
      : null;
  } catch {
    return null;
  }
}

export function enregistrerRoutesRegularisationsCommissions(app: Express): void {
  app.get('/api/commissions/regularisations', requireAuth, requireAdmin, async (req, res) => {
    const commercialId = typeof req.query.commercialId === 'string' && req.query.commercialId ? req.query.commercialId : undefined;
    try {
      const [arretes, liste] = await Promise.all([
        lireArretes(),
        prisma.regularisationCommission.findMany({
          where: commercialId ? { commercialId } : {}, include: { releve: { select: { arrete: { select: { mois: true } } } } },
          orderBy: [{ creeLe: 'desc' }, { id: 'desc' }],
        }),
      ]);
      const ouvert = moisOuvert(arretes);
      res.json({
        aides: AIDES_REGULARISATION,
        regularisations: liste.map((r) => ({ ...regularisationLue(r), mois: r.releve?.arrete.mois ?? ouvert })),
      });
    } catch {
      res.status(500).json({ error: 'Lecture des régularisations impossible.' });
    }
  });

  app.post('/api/commissions/regularisations', requireAuth, requireSuperAdmin, async (req, res) => {
    const auteur = (req as AuthRequest).user!;
    const corps = (req.body ?? {}) as Record<string, unknown>;
    try {
      if (corps.commercialId === auteur.id) throw new RefusRegularisation(403, REFUS_REGULARISATION_SOI);
      const montant = lireMontantRegularisation(corps.montant);
      const motif = lireMotifRegularisation(corps.motif);
      const societe = await getCompanySettings();
      const jour = lireJourRegularisation(corps.jour, aujourdHuiEntreprise(societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT));
      const absent = (v: unknown) => v === undefined || v === null || v === '';
      const moisOrigineSaisi = absent(corps.moisOrigine) ? null : lireMoisCommission(corps.moisOrigine);
      if (!absent(corps.moisOrigine) && !moisOrigineSaisi) throw new RefusRegularisation(400, REFUS_REGULARISATION_MOIS_ORIGINE);
      if (!absent(corps.chantierId) && typeof corps.chantierId !== 'string') throw new RefusRegularisation(400, REFUS_REGULARISATION_CHANTIER);
      const chantierId = absent(corps.chantierId) ? null : corps.chantierId as string;

      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        const arretes = await lireArretes(tx);
        const ouvert = moisOuvert(arretes);
        if (!ouvert) throw new RefusRegularisation(409, REFUS_REGULARISATION_AVANT_ARRETE);
        if (moisOrigineSaisi && statutMois(moisOrigineSaisi, arretes) === 'OUVERT') throw new RefusRegularisation(400, REFUS_REGULARISATION_MOIS_ORIGINE);
        const commercial = await lireCommercial(tx, corps.commercialId);
        const chantier = chantierId ? await tx.chantier.findUnique({ where: { id: chantierId }, select: { id: true, nom: true } }) : null;
        if (chantierId && !chantier) throw new RefusRegularisation(400, REFUS_REGULARISATION_CHANTIER);
        const compteAuteur = await tx.user.findUnique({ where: { id: auteur.id }, select: { name: true } });
        const cree = await tx.regularisationCommission.create({
          data: {
            commercialId: commercial.id, commercialNom: commercial.name, montant, motif, jour: new Date(`${jour}T00:00:00.000Z`),
            chantierId: chantier?.id ?? null, chantierNom: chantier?.nom ?? null, moisOrigine: moisOrigineSaisi,
            auteurId: auteur.id, auteurNom: compteAuteur?.name ?? '',
          },
        });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'REGULARISATION', cibleId: commercial.id, cibleLibelle: commercial.name,
          detail: `Régularisation de ${montantSigne(montant)} au mois ${libelleMois(ouvert)}, datée du ${jj(jour)}${moisOrigineSaisi ? `, mois d'origine ${libelleMois(moisOrigineSaisi)}` : ''}`,
          concerneSuperAdmin: isSuperAdminRole(commercial.role),
        });
        return { cree, ouvert, arretes };
      });

      // Alerte à la saisie d'une régularisation négative (la régularisation est déjà enregistrée : jamais une erreur, qui ferait
      // ressaisir la régularisation).
      const alerte = montant.isNegative()
        ? await alerteMontantNegatif(resultat.ouvert, resultat.arretes, resultat.cree.commercialId, resultat.cree.commercialNom)
        : null;
      res.status(201).json({ regularisation: { ...regularisationLue(resultat.cree), mois: resultat.ouvert }, alerte, aides: AIDES_REGULARISATION });
    } catch (error) {
      if (error instanceof RefusRegularisation) return res.status(error.statut).json({ error: error.message });
      res.status(500).json({ error: 'Saisie de la régularisation impossible.' });
    }
  });

  app.post('/api/commissions/regularisations/:id/annulation', requireAuth, requireSuperAdmin, async (req, res) => {
    const auteur = (req as AuthRequest).user!;
    try {
      const motif = lireMotifRegularisation(req.body?.motif);
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        const avant = await tx.regularisationCommission.findUnique({ where: { id: paramId(req) } });
        if (!avant) throw new RefusRegularisation(404, REGULARISATION_INTROUVABLE);
        if (avant.commercialId === auteur.id) throw new RefusRegularisation(403, REFUS_ANNULATION_REGULARISATION_SOI);
        if (avant.releveId) throw new RefusRegularisation(409, REFUS_REGULARISATION_FIGEE);
        if (avant.annuleeLe) throw new RefusRegularisation(409, REFUS_REGULARISATION_DEJA_ANNULEE);
        const compteAuteur = await tx.user.findUnique({ where: { id: auteur.id }, select: { name: true } });
        const { count } = await tx.regularisationCommission.updateMany({
          where: { id: avant.id, releveId: null, annuleeLe: null },
          data: { annuleeLe: new Date(), annuleeParId: auteur.id, annuleeParNom: compteAuteur?.name ?? '', motifAnnulation: motif },
        });
        if (count !== 1) throw new RefusRegularisation(409, REFUS_REGULARISATION_DEJA_ANNULEE);
        const apres = await tx.regularisationCommission.findUniqueOrThrow({ where: { id: avant.id } });
        const commercial = await tx.user.findUnique({ where: { id: avant.commercialId }, select: { role: true } });
        const arretes = await lireArretes(tx);
        const ouvert = moisOuvert(arretes);
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'ANNULATION_REGULARISATION', cibleId: avant.commercialId, cibleLibelle: avant.commercialNom,
          detail: `Annulation de la régularisation de ${montantSigne(avant.montant)} du ${jj(dateSeuleEnJourCivil(apres.jour))}${ouvert ? ` (mois ${libelleMois(ouvert)})` : ''}`,
          concerneSuperAdmin: isSuperAdminRole(commercial?.role),
        });
        return { apres, ouvert, arretes };
      });
      // Alerte aussi à l'annulation d'une régularisation positive qui rend négatif le montant dû du mois ouvert (R-1104-3 (c) de
      // l'avis de l'expert-comptable sur #1104 ; I-3b, cadrage d'I-3, version 2, #1080).
      const alerte = resultat.apres.montant.isNegative()
        ? null
        : await alerteMontantNegatif(resultat.ouvert, resultat.arretes, resultat.apres.commercialId, resultat.apres.commercialNom);
      res.json({ regularisation: { ...regularisationLue(resultat.apres), mois: resultat.ouvert }, alerte });
    } catch (error) {
      if (error instanceof RefusRegularisation) return res.status(error.statut).json({ error: error.message });
      res.status(500).json({ error: 'Annulation de la régularisation impossible.' });
    }
  });
}
