import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { journaliserAdministration } from '../../commun/journal-administration';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';

// Référentiel des financeurs d'une location financée (lot K-6a ; issue #1049, choix par défaut 1 à 4, à confirmer). Un
// financeur est une société de financement qui achète le matériel à l'entreprise et le loue au client (réponse de Nelson du
// 25-12-2026 à Q-K6-1, « Le financeur ») ; aucun n'est écrit en dur, la liste est vide à l'installation. Chacun est lié à une
// fiche client (au plus un par client), à qui se facture le matériel par une facture hors affaire ordinaire (Q-K6-3). Sa fiche
// client est figée (déclencheur financeur_fige) ; seule son activation change. Un financeur désactivé reste sur ses contrats
// mais n'en reçoit plus de nouveau. Création, désactivation et réactivation s'écrivent au journal des paramètres et des droits
// (type FINANCEUR), dans la même transaction. Droits : ceux du registre des contrats récurrents (administration et assistante
// technique), en session seulement ; tout autre compte reçoit 403.

const REFUS_INTROUVABLE = 'Financeur introuvable.';
const REFUS_CLIENT_INTROUVABLE = 'Client introuvable.';
const REFUS_PARTICULIER_FINANCEUR = 'Un particulier ne peut pas être financeur : choisissez la fiche client d’une société de financement.';
const REFUS_DEJA_FINANCEUR = 'Ce client est déjà dans la liste des financeurs.';
const REFUS_ACTIF = 'Indiquez si le financeur est actif : oui ou non.';
const REFUS_INCHANGE = 'Le financeur est inchangé.';
const REFUS_CLIENT_DESACTIVE = 'La fiche client de ce financeur est désactivée : réactivez-la d’abord.';

export const FINANCEUR_INCLUDE = {
  client: { select: { id: true, raisonSociale: true, actif: true, typeClient: true } },
  _count: { select: { contratsRecurrents: true } },
} as const;

type Refus = { refus: { statut: number; message: string } };
const refus = (statut: number, message: string): Refus => ({ refus: { statut, message } });

// Financeur d'une nouvelle location, lu sous la transaction de sa création : choisi, actif, sa fiche client active, et autre
// que le client locataire. Le locataire particulier n'est pas encore pris en charge (question « locataire particulier »
// laissée pour plus tard dans l'issue #1049 ; choix par défaut, le plus restrictif, à confirmer).
export async function financeurPourLocation(
  tx: Prisma.TransactionClient, financeurId: unknown, locataire: { id: string; typeClient: string },
): Promise<{ id: string } | Refus> {
  if (locataire.typeClient === TYPE_CLIENT_PARTICULIER) {
    return refus(409, 'La location financée à un particulier n’est pas encore prise en charge dans Iris.');
  }
  if (typeof financeurId !== 'string' || !financeurId) return refus(400, 'Choisissez le financeur de la location.');
  const financeur = await tx.financeur.findUnique({ where: { id: financeurId }, include: { client: { select: { actif: true, typeClient: true } } } });
  if (!financeur) return refus(404, REFUS_INTROUVABLE);
  if (!financeur.actif) return refus(409, 'Ce financeur est désactivé : il ne reçoit plus de nouvelle location.');
  if (!financeur.client.actif) return refus(409, 'La fiche client de ce financeur est désactivée.');
  // Fiche client passée en particulier depuis l'ajout du financeur : elle ne finance plus de nouvelle location.
  if (financeur.client.typeClient === TYPE_CLIENT_PARTICULIER) return refus(409, REFUS_PARTICULIER_FINANCEUR);
  if (financeur.clientId === locataire.id) return refus(409, 'Le client locataire et le financeur doivent être deux fiches client différentes.');
  return { id: financeur.id };
}

export function enregistrerRoutesFinanceurs(app: Express): void {
  app.get('/api/financeurs', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const financeurs = await prisma.financeur.findMany({ include: FINANCEUR_INCLUDE, orderBy: [{ client: { raisonSociale: 'asc' } }, { id: 'asc' }] });
      res.json(financeurs);
    } catch (error) {
      res.status(500).json({ error: 'Lecture des financeurs impossible.' });
    }
  });

  // Ajout : une fiche client active qui n'est pas un particulier, pas encore financeur.
  app.post('/api/financeurs', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId : '';
      if (!clientId) return res.status(400).json({ error: 'Choisissez la fiche client du financeur.' });
      const resultat = await transactionVerifiee(async (tx) => {
        const client = await tx.client.findFirst({ where: { id: clientId, actif: true }, select: { id: true, raisonSociale: true, typeClient: true } });
        if (!client) return refus(404, REFUS_CLIENT_INTROUVABLE);
        if (client.typeClient === TYPE_CLIENT_PARTICULIER) return refus(409, REFUS_PARTICULIER_FINANCEUR);
        if (await tx.financeur.findUnique({ where: { clientId: client.id }, select: { id: true } })) return refus(409, REFUS_DEJA_FINANCEUR);
        const financeur = await tx.financeur.create({ data: { clientId: client.id }, include: FINANCEUR_INCLUDE });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'FINANCEUR', action: 'CREATION', cibleId: financeur.id, cibleLibelle: client.raisonSociale,
          apres: { client: client.raisonSociale, actif: true },
        });
        return { financeur };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.status(201).json(resultat.financeur);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return res.status(409).json({ error: REFUS_DEJA_FINANCEUR });
      res.status(500).json({ error: 'Ajout du financeur impossible.' });
    }
  });

  // Désactivation ou réactivation (seul changement admis). Une réactivation exige une fiche client active.
  app.patch('/api/financeurs/:id', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (Object.keys(body).some((cle) => cle !== 'actif')) return res.status(400).json({ error: 'Seule l’activation d’un financeur se modifie : sa fiche client est figée.' });
      if (typeof body.actif !== 'boolean') return res.status(400).json({ error: REFUS_ACTIF });
      const actif = body.actif;
      const resultat = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Financeur" WHERE "id" = ${paramId(req)} FOR UPDATE`);
        const avant = await tx.financeur.findUnique({ where: { id: paramId(req) }, include: FINANCEUR_INCLUDE });
        if (!avant) return refus(404, REFUS_INTROUVABLE);
        if (avant.actif === actif) return refus(409, REFUS_INCHANGE);
        if (actif && !avant.client.actif) return refus(409, REFUS_CLIENT_DESACTIVE);
        const financeur = await tx.financeur.update({ where: { id: avant.id }, data: { actif }, include: FINANCEUR_INCLUDE });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'FINANCEUR', action: actif ? 'REACTIVATION' : 'DESACTIVATION', cibleId: avant.id,
          cibleLibelle: avant.client.raisonSociale, avant: { actif: avant.actif }, apres: { actif },
        });
        return { financeur };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(resultat.financeur);
    } catch (error) {
      res.status(500).json({ error: 'Modification du financeur impossible.' });
    }
  });
}
