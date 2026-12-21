import { Prisma } from '@prisma/client';
import type { Express } from 'express';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireSuperAdmin } from '../../http/gardes';
import { purgerDonneesEchues } from '../../commun/conservation';
import { journaliserAdministration, TYPE_JOURNAL_TRACE_GEL } from '../../commun/journal-administration';

// --- Gel en cas de litige (lot C-b des durées de conservation, docs/CONSERVATION-DONNEES.md) ---
// RGPD art. 17, 3, e ; avis de l'expert-comptable du 18-12-2026 sur #953 : « un gel en cas de litige […], levé à la main »,
// réglé par le super administrateur. Tant qu'un client est gelé, aucune de ses données que la purge supprimerait n'est supprimée,
// ni par la purge ni en base (fonctions *_echue, migration 20261219200000_conservation_gel_litige). Unité : le client (réponse de Nelson du 19-12-2026,
// « Toutes les données d'un client »). Super administrateur seul, pour la lecture comme pour l'écriture (règle 5, choix le plus
// restrictif) ; pose et levée journalisées (type GEL_CONSERVATION), entrées réservées au super administrateur, gardées comme
// les données sans lien comptable et tant que le client est gelé (TYPE_JOURNAL_TRACE_GEL, réponse du 21-12-2026). Un gel
// n'existe que tant qu'il est actif : le lever supprime sa ligne, puis lance la purge des données échues.

export const MOTIF_GEL_MAX = 500;

const REFUS_CLIENT = 'Choisissez un client.';
const REFUS_MOTIF = `Le motif du gel est obligatoire, de 1 à ${MOTIF_GEL_MAX} caractères.`;

// Longueur en caractères (points de code), comme char_length de la contrainte GelConservation_motif_check.
function motifValide(brut: unknown): string | null {
  if (typeof brut !== 'string') return null;
  const motif = brut.trim();
  const longueur = [...motif].length;
  return longueur >= 1 && longueur <= MOTIF_GEL_MAX ? motif : null;
}

const SELECTION_GEL = {
  id: true, clientId: true, motif: true, poseLe: true, poseParNom: true,
  client: { select: { raisonSociale: true } },
} as const;

type GelLu = { id: string; clientId: string; motif: string; poseLe: Date; poseParNom: string; client: { raisonSociale: string } };

function gelRendu(gel: GelLu) {
  return { id: gel.id, clientId: gel.clientId, clientNom: gel.client.raisonSociale, motif: gel.motif, poseLe: gel.poseLe.toISOString(), poseParNom: gel.poseParNom };
}

export function enregistrerRoutesGelsConservation(app: Express): void {
  app.get('/api/journal-administration/gels-conservation', requireAuth, requireSuperAdmin, async (_req, res) => {
    try {
      const gels = await prisma.gelConservation.findMany({ select: SELECTION_GEL, orderBy: [{ poseLe: 'desc' }, { id: 'asc' }] });
      res.json({ gels: gels.map(gelRendu) });
    } catch {
      res.status(500).json({ error: 'Lecture des gels impossible.' });
    }
  });

  app.post('/api/journal-administration/gels-conservation', requireAuth, requireSuperAdmin, async (req, res) => {
    const clientId = req.body?.clientId;
    if (typeof clientId !== 'string' || !clientId.trim()) return res.status(400).json({ error: REFUS_CLIENT });
    const motif = motifValide(req.body?.motif);
    if (motif === null) return res.status(400).json({ error: REFUS_MOTIF });
    const auteur = (req as AuthRequest).user!;
    try {
      const gel = await transactionVerifiee(async (tx) => {
        const client = await tx.client.findUnique({ where: { id: clientId }, select: { id: true, raisonSociale: true } });
        if (!client) return null;
        const cree = await tx.gelConservation.create({
          data: { clientId: client.id, motif, poseParId: auteur.id, poseParNom: auteur.name.trim() || auteur.id },
          select: SELECTION_GEL,
        });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: TYPE_JOURNAL_TRACE_GEL, action: 'CREATION', cibleId: client.id, cibleLibelle: client.raisonSociale,
          apres: { clientId: client.id, motif }, reserveSuperAdmin: true,
        });
        return cree;
      });
      if (!gel) return res.status(404).json({ error: 'Client introuvable.' });
      res.status(201).json({ gel: gelRendu(gel) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return res.status(409).json({ error: 'Ce client est déjà gelé.' });
      }
      res.status(500).json({ error: 'Enregistrement du gel impossible.' });
    }
  });

  // Levée : la ligne du gel est supprimée avec son entrée de journal ; les données échues du client redeviennent supprimables
  // et la purge est lancée aussitôt. Si elle échoue, la levée reste enregistrée (200) et la purge est rejouée chaque jour.
  app.delete('/api/journal-administration/gels-conservation/:id', requireAuth, requireSuperAdmin, async (req, res) => {
    const id = String(req.params.id);
    try {
      const leve = await transactionVerifiee(async (tx) => {
        const gel = await tx.gelConservation.findUnique({ where: { id }, select: SELECTION_GEL });
        if (!gel) return null;
        const { count } = await tx.gelConservation.deleteMany({ where: { id } });
        if (!count) return null;
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: TYPE_JOURNAL_TRACE_GEL, action: 'LEVEE', cibleId: gel.clientId, cibleLibelle: gel.client.raisonSociale,
          avant: { clientId: gel.clientId, motif: gel.motif, poseLe: gel.poseLe.toISOString() }, reserveSuperAdmin: true,
        });
        return gel;
      });
      if (!leve) return res.status(404).json({ error: 'Gel introuvable ou déjà levé.' });
    } catch {
      return res.status(500).json({ error: 'Levée du gel impossible.' });
    }
    try {
      await purgerDonneesEchues();
    } catch (error) {
      console.error('[CONSERVATION] Purge des données échues impossible après la levée d’un gel :', error);
    }
    res.json({ id });
  });
}
