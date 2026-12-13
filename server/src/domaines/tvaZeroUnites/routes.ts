import type { Express, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { changementsJournal, journaliserAdministration } from '../../commun/journal-administration';
import { verrouillerParametrageComptable } from '../comptabilite/metier';
import {
  CHAMPS_CAS, CHAMPS_CORRESPONDANCE, type ContenuCas, SaisieReglageInvalide, cibleCas, cibleCorrespondance, lireContenuCas,
  lireCorrespondance, listesOfficielles,
} from './metier';

// Réglages « Cas de TVA à 0 % » et « Codes d'unité » (lot FE-2b-1 ; cadrage FE-2b v3 du 13-12-2026, § 5 et § 7). En
// session seulement, aucune route /api/v1. Écriture, liste complète des cas, correspondances et listes officielles :
// administration (requireAdmin ; cible comptabilite.parametrer, M-1, choix par défaut, à confirmer). Cas actifs : gestion
// des factures, pour choisir un cas sur une ligne (route distincte, et non garde conditionnelle, contrôle N4).
// Chaque écriture prend d'abord le verrou du paramétrage comptable, que l'émission prend aussi en premier (factures/
// routes.ts) : l'émission lit des cas et des correspondances stables. Chaque changement s'inscrit au journal
// d'administration, type PARAMETRES (gardé dix ans, QC3 A), domaine REGLAGES, dans la même transaction.

class RefusReglage extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}
function refuser(statut: number, message: string): never { throw new RefusReglage(statut, message); }

function corpsObjet(corps: unknown): Record<string, unknown> {
  return corps !== null && typeof corps === 'object' && !Array.isArray(corps) ? corps as Record<string, unknown> : {};
}
function exigerCles(corps: Record<string, unknown>, admises: readonly string[], message: string) {
  if (Object.keys(corps).some((cle) => !admises.includes(cle))) refuser(400, message);
}

function repondreRefus(res: Response, error: unknown, doublon: string): boolean {
  if (error instanceof RefusReglage) { res.status(error.statut).json({ error: error.message }); return true; }
  if (error instanceof SaisieReglageInvalide) { res.status(400).json({ error: error.message }); return true; }
  if ((error as { code?: string })?.code === 'P2002') { res.status(409).json({ error: doublon }); return true; }
  if ((error as { code?: string })?.code === 'P2034') { res.status(409).json({ error: 'Modification concurrente du réglage : réessayez.' }); return true; }
  return false;
}

const DOUBLON_CAS = 'Un cas de TVA à 0 % porte déjà ce libellé.';
// Un seul nom pour l'objet dans les écrans, les messages et le journal : « code d’unité » (lot FE-2b-2 ; #862, N3 ; choix
// MB-3 par défaut, à confirmer). Les noms techniques (CorrespondanceUnite, /api/correspondances-unites) restent.
const DOUBLON_UNITE = 'Un code d’unité existe déjà pour cette unité.';
const CHAMPS_JOURNAL_CAS = [...CHAMPS_CAS, 'actif'] as const;
// État d'un réglage au journal : les champs nommés, nuls compris (création : avant nul, après complet ; suppression : avant
// seul), comme les mains d'œuvre du catalogue.
const etat = (objet: object, champs: readonly string[]) => Object.fromEntries(champs.map((champ) => [champ, (objet as Record<string, unknown>)[champ] ?? null]));
const contenu = (cas: ContenuCas & { actif?: boolean }) => etat(cas, CHAMPS_JOURNAL_CAS);

export function enregistrerRoutesTvaZeroUnites(app: Express): void {
  // Cas actifs, pour le choix sur une ligne de facture : la liste est celle de la société.
  app.get('/api/cas-tva-zero/actifs', requireAuth, requireGestionFactures, async (_req, res) => {
    try {
      res.json(await prisma.casTvaZero.findMany({
        where: { actif: true }, orderBy: [{ libelle: 'asc' }, { id: 'asc' }],
        select: { id: true, libelle: true, tvaCategorie: true, tvaMotifCode: true, tvaMotifTexte: true, tvaMention: true },
      }));
    } catch {
      res.status(500).json({ error: 'Lecture des cas de TVA à 0 % impossible.' });
    }
  });

  app.get('/api/cas-tva-zero', requireAuth, requireAdmin, async (_req, res) => {
    try {
      res.json(await prisma.casTvaZero.findMany({ orderBy: [{ libelle: 'asc' }, { id: 'asc' }] }));
    } catch {
      res.status(500).json({ error: 'Lecture des cas de TVA à 0 % impossible.' });
    }
  });

  app.post('/api/cas-tva-zero', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const corps = corpsObjet(req.body);
      exigerCles(corps, CHAMPS_CAS, 'Un cas se crée par son libellé, sa catégorie, son motif d’exonération et sa mention imprimée.');
      const donnees = lireContenuCas(corps);
      const cree = await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        const cas = await tx.casTvaZero.create({ data: donnees });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'CREATION', cibleId: cas.id, cibleLibelle: cibleCas(cas.libelle), avant: null, apres: contenu(cas),
        });
        return cas;
      });
      res.status(201).json(cree);
    } catch (error) {
      if (repondreRefus(res, error, DOUBLON_CAS)) return;
      res.status(500).json({ error: 'Création du cas de TVA à 0 % impossible.' });
    }
  });

  // Modification, désactivation et réactivation, sous le contrôle de version de la règle TVA (comptabilite/routes.ts) :
  // un champ absent garde sa valeur. Un cas ne se supprime pas (M-3) ; il ne se désactive pas tant qu'un brouillon le porte.
  app.put('/api/cas-tva-zero/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const corps = corpsObjet(req.body);
      exigerCles(corps, [...CHAMPS_CAS, 'actif', 'expectedUpdatedAt'], 'Seuls le libellé, la catégorie, le motif, la mention et l’état d’un cas se modifient.');
      const version = corps.expectedUpdatedAt;
      if (typeof version !== 'string' || !Number.isFinite(Date.parse(version))) refuser(400, 'Version du cas requise : actualisez avant de modifier.');
      if (corps.actif !== undefined && typeof corps.actif !== 'boolean') refuser(400, '« actif » doit valoir true ou false.');
      const modifie = await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${paramId(req)} FOR UPDATE`);
        const avant = await tx.casTvaZero.findUnique({ where: { id: paramId(req) } });
        if (!avant) return refuser(404, 'Cas de TVA à 0 % introuvable.');
        if (avant.updatedAt.toISOString() !== version) refuser(409, 'Le cas a changé depuis son affichage : actualisez avant de le modifier.');
        const actif = typeof corps.actif === 'boolean' ? corps.actif : avant.actif;
        const contenuModifie = CHAMPS_CAS.some((champ) => corps[champ] !== undefined);
        // Le contenu se relit en entier quand il change ou que le cas redevient choisissable ; une désactivation seule ne le
        // relit pas.
        const donnees = contenuModifie || (actif && !avant.actif) ? lireContenuCas(corps, avant) : avant;
        const apres = { ...contenu(donnees), actif };
        const changements = changementsJournal(contenu(avant), apres, CHAMPS_JOURNAL_CAS);
        if (!changements) refuser(409, 'Le cas est inchangé.');
        const desactivation = avant.actif && !actif;
        // MB-1 (lot FE-2b-2 ; #861, N-12 ; choix par défaut, à confirmer), règle d'intégrité (règle permanente 1) : un brouillon
        // qui porte le cas a été saisi pour sa nature fiscale ; la catégorie et le code VATEX ne changent donc pas tant qu'il
        // le porte, comme la désactivation (M-3). Le libellé, le texte du motif et la mention, qui corrigent une rédaction,
        // restent modifiables. Comparaison sur les valeurs relues (lireContenuCas), et non sur la présence des clés.
        const natureChangee = donnees.tvaCategorie !== avant.tvaCategorie || donnees.tvaMotifCode !== avant.tvaMotifCode;
        if (desactivation || natureChangee) {
          const porte = await tx.$queryRaw<unknown[]>(Prisma.sql`SELECT 1 FROM "FactureLigne" l
            JOIN "Facture" f ON f."id" = l."factureId" WHERE l."casTvaZeroId" = ${avant.id} AND f."statut" = 'BROUILLON' LIMIT 1`);
          if (porte.length && desactivation) refuser(409, 'Ce cas est choisi sur un brouillon de facture : retirez-le du brouillon avant de le désactiver.');
          if (porte.length) refuser(409, 'Ce cas est choisi sur un brouillon de facture : retirez-le du brouillon avant de changer sa catégorie ou son code VATEX.');
        }
        const cas = await tx.casTvaZero.update({ where: { id: avant.id }, data: { ...(donnees === avant ? {} : donnees), actif } });
        const action = avant.actif === actif ? 'MODIFICATION' : actif ? 'REACTIVATION' : 'DESACTIVATION';
        await journaliserAdministration(tx, req, { domaine: 'REGLAGES', type: 'PARAMETRES', action, cibleId: cas.id, cibleLibelle: cibleCas(cas.libelle), ...changements });
        return cas;
      });
      res.json(modifie);
    } catch (error) {
      if (repondreRefus(res, error, DOUBLON_CAS)) return;
      res.status(500).json({ error: 'Modification du cas de TVA à 0 % impossible.' });
    }
  });

  // Correspondance « unité de la société → code officiel » (Q5 A) : lue à l'émission (code d'unité copié sur la ligne).
  app.get('/api/correspondances-unites', requireAuth, requireAdmin, async (_req, res) => {
    try {
      res.json(await prisma.correspondanceUnite.findMany({ orderBy: [{ unite: 'asc' }, { id: 'asc' }] }));
    } catch {
      res.status(500).json({ error: 'Lecture des codes d’unité impossible.' });
    }
  });

  app.post('/api/correspondances-unites', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const corps = corpsObjet(req.body);
      exigerCles(corps, CHAMPS_CORRESPONDANCE, 'Un code d’unité se crée par son unité et son code (liste UN/ECE).');
      const donnees = lireCorrespondance(corps);
      const creee = await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        const correspondance = await tx.correspondanceUnite.create({ data: donnees });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'CREATION', cibleId: correspondance.id, cibleLibelle: cibleCorrespondance(correspondance.unite),
          avant: null, apres: etat(correspondance, CHAMPS_CORRESPONDANCE),
        });
        return correspondance;
      });
      res.status(201).json(creee);
    } catch (error) {
      if (repondreRefus(res, error, DOUBLON_UNITE)) return;
      res.status(500).json({ error: 'Création du code d’unité impossible.' });
    }
  });

  app.put('/api/correspondances-unites/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const corps = corpsObjet(req.body);
      exigerCles(corps, CHAMPS_CORRESPONDANCE, 'Seuls l’unité et son code d’unité se modifient.');
      const modifiee = await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        const avant = await tx.correspondanceUnite.findUnique({ where: { id: paramId(req) } });
        if (!avant) return refuser(404, 'Code d’unité introuvable.');
        const donnees = lireCorrespondance({ ...avant, ...corps });
        const changements = changementsJournal(avant, donnees, CHAMPS_CORRESPONDANCE);
        if (!changements) refuser(409, 'Le code d’unité est inchangé.');
        const correspondance = await tx.correspondanceUnite.update({ where: { id: avant.id }, data: donnees });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', cibleId: correspondance.id, cibleLibelle: cibleCorrespondance(correspondance.unite), ...changements,
        });
        return correspondance;
      });
      res.json(modifiee);
    } catch (error) {
      if (repondreRefus(res, error, DOUBLON_UNITE)) return;
      res.status(500).json({ error: 'Modification du code d’unité impossible.' });
    }
  });

  // Suppression libre (M-4) : les pièces émises gardent leur copie du code.
  app.delete('/api/correspondances-unites/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      await transactionVerifiee(async (tx) => {
        await verrouillerParametrageComptable(tx);
        const avant = await tx.correspondanceUnite.findUnique({ where: { id: paramId(req) } });
        if (!avant) return refuser(404, 'Code d’unité introuvable.');
        await tx.correspondanceUnite.delete({ where: { id: avant.id } });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'SUPPRESSION', cibleId: avant.id, cibleLibelle: cibleCorrespondance(avant.unite),
          avant: etat(avant, CHAMPS_CORRESPONDANCE),
        });
      });
      res.status(204).end();
    } catch (error) {
      if (repondreRefus(res, error, DOUBLON_UNITE)) return;
      res.status(500).json({ error: 'Suppression du code d’unité impossible.' });
    }
  });

  // Listes de la norme, pour le formulaire d'un cas et des codes d'unité : codes d'unité, codes VATEX admis pour un cas,
  // paires catégorie ↔ code, catégories avec leurs codes admis (le client ne recopie aucune règle, vérification N5).
  app.get('/api/listes-officielles', requireAuth, requireAdmin, (_req, res) => {
    res.json(listesOfficielles());
  });
}
