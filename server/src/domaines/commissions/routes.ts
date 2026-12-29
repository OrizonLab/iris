import type { Express } from 'express';
import { isAdminRole } from '../../droits/roles';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { getParametres, getReglesRemuneration } from '../parametres/metier';
import { lirePeriode, sansMarge, statistiquesCommerciaux } from '../statistiques/commerciaux';

export function enregistrerRoutesCommissions(app: Express): void {
  // Statistiques des commerciaux (« Mes commerciaux » pour l'administration, tous les commerciaux ; « Résultat commercial » pour le
  // commercial, sa seule ligne), rebranchées sur le calcul des plans par le sous-lot I-3c-2 (statistiques/commerciaux.ts) : CA et
  // marge des affaires dont le fait générateur tombe dans les mois de commission de la période, lus à la date de lecture ;
  // commission = somme des montants dus de ces mois (relevé figé, calcul indicatif, rien pour un mois réputé arrêté). La case
  // « Encaissé » n'y compte plus (règle 11 du cadrage du lot, #1080) ; la prime de suivi se marque dans l'écran « Commissions »
  // (PUT /api/commerciaux/:id/prime-mensuelle). Marge retirée pour tous quand la société n'affiche pas la marge commerciale.
  app.get('/api/stats/commerciaux', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthRequest).user!;
      const isAdmin = isAdminRole(authUser.role);
      if (!isAdmin && authUser.role !== 'COMMERCIAL') {
        return res.status(403).json({ error: 'Accès réservé' });
      }
      const [stats, params, { libelleBaremeReduit }] = await Promise.all([
        statistiquesCommerciaux({ period: lirePeriode(req.query.period), ref: req.query.ref, commercialId: isAdmin ? undefined : authUser.id }),
        getParametres(),
        // Seul le libellé du barème réduit sert encore : il nomme la case cochée sur les chantiers.
        getReglesRemuneration(),
      ]);
      res.json({
        ...stats, libelleBaremeReduit, margeVisible: params.margeCommercialeActive,
        commerciaux: params.margeCommercialeActive ? stats.commerciaux : stats.commerciaux.map(sansMarge),
      });
    } catch {
      res.status(500).json({ error: 'Calcul des statistiques des commerciaux impossible.' });
    }
  });
}
