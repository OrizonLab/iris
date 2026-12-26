import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { blockCommercialEtAssimiles, blockTechnicien } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { ROLE_TECHNICIEN } from '../../droits/roles';
import { FUSEAU_HORAIRE_PAR_DEFAUT, dateIsoStricte } from '../../commun/dates';
import { journaliserAdministration, verrouillerReglage } from '../../commun/journal-administration';
import { getCompanySettings } from '../administration/metier';
import { requirePlanningActif } from '../planning/metier';
import {
  MAX_JOURS_LECTURE_ASTREINTES, MAX_SEMAINES_PROPOSITION, REFUS_ASTREINTE_FINIE, REFUS_ASTREINTE_PUBLIEE_SUPPRESSION, REFUS_CHEVAUCHEMENT,
  REFUS_ECHANGE, REFUS_INTERVENANT_ASTREINTE, REFUS_PLAGE_ASTREINTES, REFUS_RELEVE_ABSENTE, REFUS_ROULEMENT_FORME, REFUS_ROULEMENT_INCONNU,
  REFUS_ROULEMENT_VIDE, REFUS_SEMAINES, REFUS_REMPLACEMENT_INSTANT, REFUS_REMPLACEMENT_MEME, REFUS_SUITE_REMPLACEMENT, REFUS_SUPPRESSION_DERNIERE,
  bornesLecture, dateHeureEntreprise, lireSaisieRemplacement, periodesProposees, releveAvant, releveDe, requireAstreintesActives,
} from './metier';

// ---------------------------------------------------------------------------
// Routes des astreintes (lot J-2 ; règles dans ./metier.ts). Toutes en session, après les gardes du planning (module Planning
// actif, refus du commercial et des rôles assimilés) et celle du module Astreintes. Lecture : lecteurs du planning, le technicien
// ne lisant que ses astreintes publiées (par la fiche intervenant reliée à son compte). Écritures : garde d'écriture du planning
// (refus du technicien), journalisées au journal des paramètres et des droits (type ASTREINTE), sous le verrou des paramètres,
// qui les met à la file. Aucune clé d'intégration, aucune route /api/v1.
// ---------------------------------------------------------------------------
const lecture = [requireAuth, blockCommercialEtAssimiles, requirePlanningActif, requireAstreintesActives];
const ecriture = [requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, requireAstreintesActives];

const SELECT_ASTREINTE = { id: true, debut: true, fin: true, publiee: true, remplacement: true, intervenant: { select: { id: true, nom: true } } } as const;

class RefusAstreinte extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}

async function fuseauSociete() {
  return (await getCompanySettings()).fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
}

// Réponse d'une écriture : refus métier, chevauchement (contrainte d'exclusion, 23P01) ou garde de la base (astreinte finie
// entre la lecture et l'écriture), sinon message générique sans détail interne.
function repondreErreur(res: import('express').Response, error: unknown, generique: string) {
  if (error instanceof RefusAstreinte) return res.status(error.statut).json({ error: error.message });
  const e = error as { code?: string; meta?: { code?: string }; message?: string };
  const message = String(e?.message ?? '');
  if (e?.code === '23P01' || e?.meta?.code === '23P01' || message.includes('Astreinte_sans_chevauchement')) return res.status(409).json({ error: REFUS_CHEVAUCHEMENT });
  if (message.includes('Une astreinte finie')) return res.status(409).json({ error: REFUS_ASTREINTE_FINIE });
  if (message.includes('Une astreinte publiée ne se supprime pas')) return res.status(409).json({ error: REFUS_ASTREINTE_PUBLIEE_SUPPRESSION });
  if (message.includes('Seule la dernière astreinte')) return res.status(409).json({ error: REFUS_SUPPRESSION_DERNIERE });
  if (message.includes('Une astreinte raccourcie')) return res.status(409).json({ error: REFUS_SUITE_REMPLACEMENT });
  return res.status(500).json({ error: generique });
}

async function lireAstreinteVerrouillee(tx: Prisma.TransactionClient, id: string) {
  const [ligne] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "Astreinte" WHERE "id" = ${id} FOR UPDATE`);
  if (!ligne) throw new RefusAstreinte(404, 'Astreinte introuvable.');
  return tx.astreinte.findUniqueOrThrow({ where: { id }, select: SELECT_ASTREINTE });
}

export function enregistrerRoutesAstreintes(app: Express): void {
  // Tableau des astreintes qui chevauchent les jours [start, end] (bornes incluses, jours civils de la société, 92 au plus).
  app.get('/api/astreintes', ...lecture, async (req: AuthRequest, res) => {
    try {
      // dateIsoStricte rend une date-heure ISO (minuit UTC) : seul le jour civil AAAA-MM-JJ sert ici.
      const start = dateIsoStricte(req.query.start)?.slice(0, 10) ?? null;
      const end = dateIsoStricte(req.query.end)?.slice(0, 10) ?? null;
      if (!start || !end || end < start) return res.status(400).json({ error: REFUS_PLAGE_ASTREINTES });
      const nombre = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
      if (nombre > MAX_JOURS_LECTURE_ASTREINTES) return res.status(400).json({ error: `Le tableau des astreintes se lit sur ${MAX_JOURS_LECTURE_ASTREINTES} jours au plus.` });
      const { depuis, jusqua } = bornesLecture(start, end, await fuseauSociete());
      const technicien = req.user!.role === ROLE_TECHNICIEN;
      const astreintes = await prisma.astreinte.findMany({
        where: {
          debut: { lt: jusqua }, fin: { gt: depuis },
          ...(technicien ? { publiee: true, intervenant: { userId: req.user!.id } } : {}),
        },
        select: SELECT_ASTREINTE,
        orderBy: { debut: 'asc' },
      });
      res.json(astreintes);
    } catch {
      res.status(500).json({ error: 'Lecture du tableau des astreintes impossible.' });
    }
  });

  // Liste du roulement, dans l'ordre, et relève réglée (lue ici par l'encadrement du planning, qui ne lit pas les paramètres).
  app.get('/api/astreintes/roulement', ...ecriture, async (_req, res) => {
    try {
      const [liste, parametres] = await Promise.all([
        prisma.astreinteRoulement.findMany({ orderBy: { rang: 'asc' }, select: { rang: true, intervenant: { select: { id: true, nom: true } } } }),
        prisma.parametres.findUnique({ where: { id: 'singleton' }, select: { releveAstreinteJour: true, releveAstreinteHeure: true } }),
      ]);
      res.json({ releve: parametres ? releveDe(parametres) : null, intervenants: liste.map((l) => ({ rang: l.rang, id: l.intervenant.id, nom: l.intervenant.nom })) });
    } catch {
      res.status(500).json({ error: 'Lecture du roulement des astreintes impossible.' });
    }
  });

  // Remplace la liste du roulement : { intervenantIds: [...] }, dans l'ordre, chaque fiche une fois (liste vide admise).
  app.put('/api/astreintes/roulement', ...ecriture, async (req, res) => {
    try {
      const ids = req.body?.intervenantIds;
      if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) return res.status(400).json({ error: REFUS_ROULEMENT_FORME });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const fiches = await tx.intervenant.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } });
        if (fiches.length !== ids.length) throw new RefusAstreinte(400, REFUS_ROULEMENT_INCONNU);
        const nomDe = new Map(fiches.map((f) => [f.id, f.nom]));
        const avant = await tx.astreinteRoulement.findMany({ orderBy: { rang: 'asc' }, select: { intervenantId: true, intervenant: { select: { nom: true } } } });
        const nouveau = ids.map((id: string) => nomDe.get(id)!);
        await tx.astreinteRoulement.deleteMany({});
        if (ids.length) await tx.astreinteRoulement.createMany({ data: ids.map((id: string, i: number) => ({ intervenantId: id, rang: i + 1 })) });
        // Changement lu sur les fiches, et non sur les noms : deux homonymes échangés changent la liste. L'entrée garde les noms ;
        // quand ils ne changent pas, une précision le dit.
        if (JSON.stringify(avant.map((l) => l.intervenantId)) !== JSON.stringify(ids)) {
          const ancien = avant.map((l) => l.intervenant.nom);
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'REGLAGES', type: 'ASTREINTE', action: 'ROULEMENT', cibleLibelle: 'Liste du roulement',
            avant: { roulement: ancien }, apres: { roulement: nouveau },
            detail: JSON.stringify(ancien) === JSON.stringify(nouveau) ? 'Ordre changé entre des fiches de même nom.' : null,
          });
        }
        return nouveau;
      });
      res.json({ intervenants: resultat });
    } catch (error) {
      repondreErreur(res, error, 'Enregistrement du roulement des astreintes impossible.');
    }
  });

  // Proposition du roulement pour les semaines à venir : { semaines: 1 à 13 }. Périodes proposées (non publiées) à la suite de
  // la dernière astreinte, ou depuis la relève en cours s'il n'en reste aucune à venir ; techniciens dans l'ordre de la liste,
  // à la suite du technicien de la dernière astreinte qui n'est pas née d'un remplacement (lot J-2b) : un remplacement en cours
  // de période ne décale pas le roulement.
  app.post('/api/astreintes/propositions', ...ecriture, async (req, res) => {
    try {
      const semaines = req.body?.semaines;
      if (!Number.isInteger(semaines) || semaines < 1 || semaines > MAX_SEMAINES_PROPOSITION) return res.status(400).json({ error: REFUS_SEMAINES });
      const fuseau = await fuseauSociete();
      const creees = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { releveAstreinteJour: true, releveAstreinteHeure: true } });
        const releve = parametres ? releveDe(parametres) : null;
        if (!releve) throw new RefusAstreinte(409, REFUS_RELEVE_ABSENTE);
        const liste = (await tx.astreinteRoulement.findMany({ orderBy: { rang: 'asc' }, select: { intervenantId: true } })).map((l) => l.intervenantId);
        if (!liste.length) throw new RefusAstreinte(409, REFUS_ROULEMENT_VIDE);
        const derniere = await tx.astreinte.findFirst({ orderBy: { fin: 'desc' }, select: { fin: true } });
        const titulaire = await tx.astreinte.findFirst({ where: { remplacement: false }, orderBy: { fin: 'desc' }, select: { intervenantId: true } });
        const enCours = releveAvant(new Date(), releve, fuseau).instant;
        const debut = derniere && derniere.fin > enCours ? derniere.fin : enCours;
        const rangDernier = titulaire ? liste.indexOf(titulaire.intervenantId) : -1;
        const periodes = periodesProposees(debut, semaines, releve, fuseau, liste, rangDernier + 1);
        const astreintes = [];
        for (const periode of periodes) astreintes.push(await tx.astreinte.create({ data: periode, select: SELECT_ASTREINTE }));
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'PROPOSITION', cibleLibelle: 'Tableau des astreintes',
          detail: `${astreintes.length} astreinte(s) proposée(s) : ${astreintes.map((a) => `du ${dateHeureEntreprise(a.debut, fuseau)} au ${dateHeureEntreprise(a.fin, fuseau)}, ${a.intervenant.nom}`).join(' ; ')}.`,
        });
        return astreintes;
      });
      res.status(201).json(creees);
    } catch (error) {
      repondreErreur(res, error, 'Proposition du roulement des astreintes impossible.');
    }
  });

  // Change le technicien de toute une astreinte non finie, proposée ou publiée : { intervenantId }. Commencée, c'est la correction
  // d'une erreur de saisie (le journal le précise) : un remplacement en cours de période passe par la route suivante.
  app.patch('/api/astreintes/:id', ...ecriture, async (req, res) => {
    try {
      const id = paramId(req);
      const intervenantId = req.body?.intervenantId;
      if (typeof intervenantId !== 'string' || !intervenantId) return res.status(400).json({ error: REFUS_INTERVENANT_ASTREINTE });
      const fuseau = await fuseauSociete();
      const astreinte = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const avant = await lireAstreinteVerrouillee(tx, id);
        if (avant.fin <= new Date()) throw new RefusAstreinte(409, REFUS_ASTREINTE_FINIE);
        const fiche = await tx.intervenant.findUnique({ where: { id: intervenantId }, select: { id: true, nom: true } });
        if (!fiche) throw new RefusAstreinte(400, REFUS_INTERVENANT_ASTREINTE);
        if (fiche.id === avant.intervenant.id) return avant;
        const apres = await tx.astreinte.update({ where: { id }, data: { intervenantId }, select: SELECT_ASTREINTE });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'MODIFICATION', cibleId: id,
          cibleLibelle: `Astreinte du ${dateHeureEntreprise(avant.debut, fuseau)} au ${dateHeureEntreprise(avant.fin, fuseau)}`,
          avant: { technicien: avant.intervenant.nom }, apres: { technicien: fiche.nom },
          detail: avant.debut <= new Date() ? 'Correction du technicien de toute la période, astreinte déjà commencée.' : null,
        });
        return apres;
      });
      res.json(astreinte);
    } catch (error) {
      repondreErreur(res, error, 'Modification de l’astreinte impossible.');
    }
  });

  // Remplacement en cours de période (lot J-2b ; réponse de Nelson du 26-12-2026, « Couper la période au remplacement ») :
  // { jour, heure, intervenantId }. L'astreinte garde son début et finit à l'instant choisi (jour et heure dans le fuseau de la
  // société ; un instant passé est admis tant qu'elle n'est pas finie, choix par défaut à confirmer) ; le remplaçant en prend la
  // suite jusqu'à l'ancienne fin, dans le même état (proposée ou publiée). Rend les deux astreintes.
  app.post('/api/astreintes/:id/remplacement', ...ecriture, async (req, res) => {
    try {
      const id = paramId(req);
      const fuseau = await fuseauSociete();
      const saisie = lireSaisieRemplacement(req.body, fuseau);
      if (typeof saisie === 'string') return res.status(400).json({ error: saisie });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const avant = await lireAstreinteVerrouillee(tx, id);
        if (avant.fin <= new Date()) throw new RefusAstreinte(409, REFUS_ASTREINTE_FINIE);
        if (saisie.instant <= avant.debut || saisie.instant >= avant.fin) throw new RefusAstreinte(400, REFUS_REMPLACEMENT_INSTANT);
        const fiche = await tx.intervenant.findUnique({ where: { id: saisie.intervenantId }, select: { id: true, nom: true } });
        if (!fiche) throw new RefusAstreinte(400, REFUS_INTERVENANT_ASTREINTE);
        if (fiche.id === avant.intervenant.id) throw new RefusAstreinte(400, REFUS_REMPLACEMENT_MEME);
        // Fin avancée d'abord, suite créée ensuite : la contrainte d'exclusion n'est pas différable ; la base exige la suite à la
        // validation (verifier_suite_astreinte).
        const premiere = await tx.astreinte.update({ where: { id }, data: { fin: saisie.instant }, select: SELECT_ASTREINTE });
        const suite = await tx.astreinte.create({
          data: { debut: saisie.instant, fin: avant.fin, intervenantId: fiche.id, publiee: avant.publiee, remplacement: true },
          select: SELECT_ASTREINTE,
        });
        const instant = dateHeureEntreprise(saisie.instant, fuseau);
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'REMPLACEMENT', cibleId: id,
          cibleLibelle: `Astreinte du ${dateHeureEntreprise(avant.debut, fuseau)} au ${dateHeureEntreprise(avant.fin, fuseau)}`,
          avant: { technicien: avant.intervenant.nom }, apres: { technicien: fiche.nom },
          detail: `Remplacement à partir du ${instant} : ${avant.intervenant.nom} d’astreinte du ${dateHeureEntreprise(avant.debut, fuseau)} au ${instant}, ${fiche.nom} du ${instant} au ${dateHeureEntreprise(avant.fin, fuseau)}.`,
        });
        return [premiere, suite];
      });
      res.status(201).json(resultat);
    } catch (error) {
      repondreErreur(res, error, 'Remplacement de l’astreinte impossible.');
    }
  });

  // Échange les techniciens de deux astreintes non finies : { premiereId, secondeId }.
  app.post('/api/astreintes/echanges', ...ecriture, async (req, res) => {
    try {
      const { premiereId, secondeId } = req.body ?? {};
      if (typeof premiereId !== 'string' || typeof secondeId !== 'string' || !premiereId || premiereId === secondeId) return res.status(400).json({ error: REFUS_ECHANGE });
      const fuseau = await fuseauSociete();
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const [a, b] = [premiereId, secondeId].sort();
        const une = await lireAstreinteVerrouillee(tx, a);
        const autre = await lireAstreinteVerrouillee(tx, b);
        const maintenant = new Date();
        if (une.fin <= maintenant || autre.fin <= maintenant) throw new RefusAstreinte(409, REFUS_ECHANGE);
        if (une.intervenant.id === autre.intervenant.id) return [une, autre];
        const nouvelles = [
          await tx.astreinte.update({ where: { id: une.id }, data: { intervenantId: autre.intervenant.id }, select: SELECT_ASTREINTE }),
          await tx.astreinte.update({ where: { id: autre.id }, data: { intervenantId: une.intervenant.id }, select: SELECT_ASTREINTE }),
        ];
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'ECHANGE', cibleLibelle: 'Tableau des astreintes',
          detail: `Échange : astreinte du ${dateHeureEntreprise(une.debut, fuseau)} au ${dateHeureEntreprise(une.fin, fuseau)}, ${une.intervenant.nom} remplacé(e) par ${autre.intervenant.nom} ; astreinte du ${dateHeureEntreprise(autre.debut, fuseau)} au ${dateHeureEntreprise(autre.fin, fuseau)}, ${autre.intervenant.nom} remplacé(e) par ${une.intervenant.nom}.`,
        });
        return nouvelles;
      });
      res.json(resultat);
    } catch (error) {
      repondreErreur(res, error, 'Échange des astreintes impossible.');
    }
  });

  // Publie toutes les astreintes proposées qui ne sont pas finies : le technicien les lit alors, et le partage public du
  // planning les montre.
  app.post('/api/astreintes/publication', ...ecriture, async (req, res) => {
    try {
      const fuseau = await fuseauSociete();
      const publiees = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const proposees = await tx.astreinte.findMany({ where: { publiee: false, fin: { gt: new Date() } }, select: SELECT_ASTREINTE, orderBy: { debut: 'asc' } });
        if (!proposees.length) return 0;
        await tx.astreinte.updateMany({ where: { id: { in: proposees.map((a) => a.id) } }, data: { publiee: true } });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'PUBLICATION', cibleLibelle: 'Tableau des astreintes',
          detail: `${proposees.length} astreinte(s) publiée(s) : ${proposees.map((a) => `du ${dateHeureEntreprise(a.debut, fuseau)} au ${dateHeureEntreprise(a.fin, fuseau)}, ${a.intervenant.nom}`).join(' ; ')}.`,
        });
        return proposees.length;
      });
      res.json({ publiees });
    } catch (error) {
      repondreErreur(res, error, 'Publication des astreintes impossible.');
    }
  });

  // Supprime une astreinte proposée (non publiée, non finie), seulement la dernière du tableau (lot J-2b, N2 du suivi #1073) :
  // une suppression au milieu laisserait une période sans astreinte, qu'aucune proposition ne comblerait.
  app.delete('/api/astreintes/:id', ...ecriture, async (req, res) => {
    try {
      const id = paramId(req);
      const fuseau = await fuseauSociete();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'Parametres');
        const avant = await lireAstreinteVerrouillee(tx, id);
        if (avant.fin <= new Date()) throw new RefusAstreinte(409, REFUS_ASTREINTE_FINIE);
        if (avant.publiee) throw new RefusAstreinte(409, REFUS_ASTREINTE_PUBLIEE_SUPPRESSION);
        const suivante = await tx.astreinte.findFirst({ where: { id: { not: id }, debut: { gte: avant.fin } }, select: { id: true } });
        if (suivante) throw new RefusAstreinte(409, REFUS_SUPPRESSION_DERNIERE);
        await tx.astreinte.delete({ where: { id } });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'ASTREINTE', action: 'SUPPRESSION', cibleId: id,
          cibleLibelle: `Astreinte du ${dateHeureEntreprise(avant.debut, fuseau)} au ${dateHeureEntreprise(avant.fin, fuseau)}`,
          avant: { technicien: avant.intervenant.nom }, apres: null,
        });
      });
      res.json({ success: true });
    } catch (error) {
      repondreErreur(res, error, 'Suppression de l’astreinte impossible.');
    }
  });
}
