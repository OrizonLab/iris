import type { Express } from 'express';
import { prisma } from '../../db';
import { isCommercialLike } from '../../droits/roles';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin } from '../../http/gardes';
import { getParametres } from '../parametres/metier';
import { REFUS_PAS_COMMERCIAL } from '../plansCommerciaux/metier';
import { calculerCommissions } from './calcul';
import { REFUS_MOIS_COMMISSION, lireMoisCommission } from './moisCommission';

// ---------------------------------------------------------------------------
// Lecture du calcul des commissions (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, version 1 § 3.1 et version 2, M1, M7).
// En session seulement : aucune clé d'intégration, aucune route /api/v1. Aucun écran avant I-3.
// - GET /api/commissions?mois=AAAA-MM : l'administration (super administrateur, administrateur, directeur ; droit cible
//   remuneration.consulter), tous les comptes calculés ; les lignes d'un super administrateur « aussi commercial » sont lues
//   comme son plan aujourd'hui (M1).
// - GET /api/commissions/mes-commissions?mois=AAAA-MM : le commercial et l'administrateur « aussi commercial », ses seules lignes,
//   par affaire (réponse de Nelson du 27-12-2026 à Q-I-9, « Oui, comme aujourd'hui ») ; marge commerciale masquée par la
//   société (margeCommercialeActive décochée) : le montant reste lu, mais aucune base de nature marge ne lui est rendue, ni les
//   totaux qui en dépendent, comme sa marge aujourd'hui (M7). Limite (choix 8 de #1096, à confirmer) : les montants rendus par
//   affaire et par version, rapportés à une ligne de CA du même barème ou au barème de « mon plan », redonnent cette base par
//   le calcul ; le masquage ne la protège pas.
// ---------------------------------------------------------------------------

type Calcul = Awaited<ReturnType<typeof calculerCommissions>>;
type LigneCommercial = Calcul['commerciaux'][number];

// Retire, pour le commercial, la base de nature marge et les totaux et bases par version qui en dépendent (M7) ; les montants
// restent rendus et redonnent cette base par le calcul (limite ci-dessus).
function sansMargeMasquee(c: LigneCommercial): LigneCommercial {
  const masquer = <T extends { nature: string; base: number | null }>(l: T): T => (l.nature === 'MARGE' ? { ...l, base: null } : l);
  const aMarge = c.lignes.some((l) => l.nature === 'MARGE') || c.sansMontant.some((l) => l.nature === 'MARGE');
  return {
    ...c,
    lignes: c.lignes.map(masquer),
    sansMontant: c.sansMontant.map(masquer),
    totaux: aMarge ? { ...c.totaux, baseStandard: null, baseReduite: null } : c.totaux,
    versions: aMarge ? c.versions.map((v) => ({ ...v, baseStandard: null, baseReduite: null })) : c.versions,
  };
}

export function enregistrerRoutesCalculCommissions(app: Express): void {
  app.get('/api/commissions', requireAuth, requireAdmin, async (req, res) => {
    const mois = lireMoisCommission(req.query.mois);
    if (!mois) return res.status(400).json({ error: REFUS_MOIS_COMMISSION });
    try {
      res.json(await calculerCommissions(mois));
    } catch {
      res.status(500).json({ error: 'Calcul des commissions impossible.' });
    }
  });

  app.get('/api/commissions/mes-commissions', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthRequest).user!;
      const compte = await prisma.user.findUnique({ where: { id: authUser.id }, select: { role: true, estCommercial: true } });
      if (!compte || !isCommercialLike(compte)) return res.status(403).json({ error: REFUS_PAS_COMMERCIAL });
      const mois = lireMoisCommission(req.query.mois);
      if (!mois) return res.status(400).json({ error: REFUS_MOIS_COMMISSION });
      const [calcul, parametres] = await Promise.all([calculerCommissions(mois, { commercialId: authUser.id }), getParametres()]);
      const siennes = calcul.commerciaux.filter((c) => c.commercial.id === authUser.id);
      const { commerciaux: _tous, ...entete } = calcul;
      const ligne = siennes[0] ?? null;
      res.json({ ...entete, commercial: ligne && !parametres.margeCommercialeActive ? sansMargeMasquee(ligne) : ligne });
    } catch {
      res.status(500).json({ error: 'Calcul de vos commissions impossible.' });
    }
  });
}
