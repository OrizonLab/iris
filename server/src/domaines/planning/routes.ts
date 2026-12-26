import express from 'express';
import type { Express } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { blockCommercialEtAssimiles, blockTechnicien, requireAdmin } from '../../http/gardes';
import { ROLE_TECHNICIEN } from '../../droits/roles';
import { perimetreChantiers } from '../../droits/perimetres';
import { paramId } from '../../http/requete';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, ajouterJoursCivils, debutJourCivilEntreprise } from '../../commun/dates';
import { getParametres } from '../parametres/metier';
import { journaliserAdministration, verrouillerReglage } from '../../commun/journal-administration';
import { booleenStrict } from '../../commun/validation';
import { getCompanySettings } from '../administration/metier';
import { getInterventionFilterForUser, synchroniserAffectationsIntervention, INSTANTANE_CRENEAU, journaliserIntervention, retirerCreneauIntervention } from '../interventions/metier';
import { interventionDansPerimetre, verrouillerIntervention } from '../interventions/comptesRendus';
import { interventionDAffaireAnnulee, refusAffaireAnnulee } from '../interventions/affaireAnnulee';
import { estJourOuvre, jourFerieRetenu, lireCalendrier } from '../../commun/calendrier';
import { lireHoraires } from '../../commun/horaires';
import { requirePlanningActif, parsePlanningJour, parsePlanningCouleur, PLANNING_EVENT_INCLUDE, validatePlanningEvent, affaireAnnulee, REFUS_INTERVENTION_AFFAIRE_ANNULEE } from './metier';

// --- Partage public du planning (lien type "OneDrive", sans authentification) ---
// Un seul lien actif à la fois (ligne singleton) : les techniciens, qui n'ont pas de
// compte dans l'application, y accèdent en LECTURE SEULE via GET /api/planning/public/:token.
// Le token ne change qu'à la régénération volontaire par un administrateur (bouton
// "Renouveler le lien") ; `active` permet de couper l'accès sans en générer un nouveau
// (bouton "Désactiver le partage"), en conservant le même token pour une réactivation
// ultérieure avec le lien déjà communiqué.
function generateShareToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function paramToken(req: express.Request): string {
  const t = req.params.token;
  return Array.isArray(t) ? t[0] : t;
}

function serializeShare(share: { token: string; active: boolean; updatedAt: Date } | null) {
  return {
    published: !!share,
    active: !!share?.active,
    token: share?.token || null,
    updatedAt: share?.updatedAt?.toISOString() || null,
  };
}

// Plage lue par GET /api/planning/calendrier : 62 jours au plus (deux mois ; l'écran lit une semaine).
const MAX_JOURS_CALENDRIER = 62;

export function enregistrerRoutesPlanning(app: Express): void {
  // Liste des chantiers pour peupler le sélecteur "Chantier suivi" du planning — TOUS les
  // chantiers (pas seulement ceux du conducteur connecté, contrairement à GET /api/chantiers) :
  // le planning est un outil d'équipe partagé entre conducteurs, il faut pouvoir y affecter un
  // technicien sur n'importe quel chantier en cours, pas seulement les siens. N'affecte en rien
  // la visibilité des chantiers ailleurs dans l'application (Liste des Chantiers, Tableau de
  // bord...), qui reste strictement scoped par responsable pour un conducteur.
  // Le technicien ne crée pas d'affectation : cette liste, qui ne sert qu'au formulaire d'affectation,
  // lui est fermée (planning limité à ce dont il est chargé, décision de Nelson du 19-10-2026).
  app.get('/api/planning/chantiers', requireAuth, blockCommercialEtAssimiles, requirePlanningActif, async (req: AuthRequest, res) => {
    if (req.user!.role === ROLE_TECHNICIEN) return res.status(403).json({ error: 'La liste des chantiers du planning sert à créer une affectation : elle n’est pas ouverte au technicien.' });
    try {
      const chantiers = await prisma.chantier.findMany({
        select: { id: true, nom: true, client: true, statut: true },
        orderBy: { nom: 'asc' },
      });
      res.json(chantiers);
    } catch (error) {
      res.status(500).json({ error: 'Lecture des chantiers du planning impossible.' });
    }
  });

  // Calendrier et horaires de la société pour la plage de jours [start, end] (bornes incluses, 62 jours au plus ; lot J-1,
  // réponses de Nelson du 26-12-2026 à Q-J-4, « Non », et à Q-986-1, « Oui, tel quel ») : pour chaque jour, ouvré ou non et le
  // code du jour férié retenu qui y tombe (commun/calendrier.ts) ; les horaires du matin et de l'après-midi (commun/horaires.ts).
  // Ouvert aux lecteurs du planning, technicien compris (mêmes gardes que les affectations) : rien de sensible, et
  // GET /api/parametres reste réservé à l'administration.
  app.get('/api/planning/calendrier', requireAuth, blockCommercialEtAssimiles, requirePlanningActif, async (req, res) => {
    try {
      const start = parsePlanningJour(req.query.start);
      const end = parsePlanningJour(req.query.end);
      if (!start || !end || end < start) return res.status(400).json({ error: 'Plage de dates invalide (start et end requis, au format JJ-MM-AAAA ou AAAA-MM-JJ, la fin après le début).' });
      const nombre = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
      if (nombre > MAX_JOURS_CALENDRIER) return res.status(400).json({ error: `Le calendrier se lit sur ${MAX_JOURS_CALENDRIER} jours au plus.` });
      const [calendrier, horaires] = await Promise.all([lireCalendrier(prisma), lireHoraires(prisma)]);
      const jours = Array.from({ length: nombre }, (_, i) => {
        const jour = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
        return { jour, ouvre: estJourOuvre(jour, calendrier), ferie: jourFerieRetenu(jour, calendrier.joursFeries) };
      });
      res.json({ horaires, jours });
    } catch {
      res.status(500).json({ error: 'Lecture du calendrier de la société impossible.' });
    }
  });

  // Affectations chevauchant la plage de jours [start, end] (bornes incluses).
  app.get('/api/planning/events', requireAuth, blockCommercialEtAssimiles, requirePlanningActif, async (req: AuthRequest, res) => {
    try {
      const start = parsePlanningJour(req.query.start);
      const end = parsePlanningJour(req.query.end);
      if (!start || !end) return res.status(400).json({ error: 'Plage de dates invalide (start et end requis, au format JJ-MM-AAAA ou AAAA-MM-JJ).' });
      // Le technicien lit les affectations dont il est chargé, par la fiche intervenant reliée à son
      // compte (décision de Nelson du 19-10-2026), et celles des chantiers dont il est titulaire, quel
      // que soit l'intervenant (décision du 21-10-2026). Le chantier est pris dans son périmètre de
      // lecture : une affaire annulée en sort. Une projection SAV n'est jamais rattachée à un chantier
      // ici : elle reste soumise au périmètre du dossier. Sans fiche ni chantier, rien.
      const chargeDe = req.user!.role === ROLE_TECHNICIEN ? [{ OR: [
        { intervenants: { some: { userId: req.user!.id } } },
        { chantier: { is: perimetreChantiers(req) } },
      ] }] : [];
      // Une projection porte la référence, le statut et le contrat de son intervention, toujours dans
      // le périmètre du demandeur (filtre ci-dessous) : l'écran y propose la remise « à planifier »
      // d'une intervention planifiée, visite de contrat ou curative. Elle porte aussi la marque « à suivre »
      // d'une intervention terminée, que l'encadrement voit au planning (décision de Nelson du 24-10-2026,
      // point 29 : la marque se voit dans la file, au planning et dans la liste).
      const events = await prisma.planningEvent.findMany({
        where: { dateDebut: { lte: end }, dateFin: { gte: start }, OR: [
          { interventionId: null }, { intervention: { is: getInterventionFilterForUser(req.user!) } },
        ], AND: chargeDe },
        // Le statut de l'affaire de l'intervention fait signaler « Affaire annulée » sa projection, dont seule la
        // suppression reste offerte (réponse de Nelson du 05-12-2026, interventions/affaireAnnulee.ts).
        include: { ...PLANNING_EVENT_INCLUDE, intervention: { select: { reference: true, statut: true, contratMaintenanceId: true, aSuivre: true, chantier: { select: { statut: true } } } } },
        orderBy: [{ dateDebut: 'asc' }, { createdAt: 'asc' }],
      });
      res.json(events);
    } catch (error) {
      res.status(500).json({ error: 'Lecture des événements du planning impossible.' });
    }
  });

  app.post('/api/planning/events', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req, res) => {
    try {
      const { error, statut, data, intervenantIds } = await validatePlanningEvent(req.body);
      if (error) return res.status(statut ?? 400).json({ error });
      const event = await prisma.planningEvent.create({
        data: { ...data, intervenants: { connect: intervenantIds!.map((id) => ({ id })) } } as never,
        include: PLANNING_EVENT_INCLUDE,
      });
      res.status(201).json(event);
    } catch (error) {
      res.status(500).json({ error: 'Création de l’événement impossible.' });
    }
  });

  // Édition complète ou déplacement (glisser-déposer) : fusion existant + corps reçu,
  // puis revalidation de l'ensemble — cf. validatePlanningEvent.
  app.patch('/api/planning/events/:id', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req: AuthRequest, res) => {
    try {
      const existing = await prisma.planningEvent.findUnique({
        where: { id: paramId(req) },
        include: { intervenants: { select: { id: true } } },
      });
      if (!existing) return res.status(404).json({ error: 'Affectation introuvable.' });
      if (existing.interventionId) {
        const autorisee = await prisma.intervention.findFirst({ where: { id: existing.interventionId, ...getInterventionFilterForUser(req.user!) }, select: { id: true, statut: true, chantierId: true } });
        if (!autorisee) return res.status(404).json({ error: 'Affectation introuvable.' });
        if (['TERMINEE', 'ANNULEE'].includes(autorisee.statut)) return res.status(409).json({ error: 'Cette intervention ne peut plus être planifiée.' });
        // Projection d'une intervention rattachée à une affaire annulée : son déplacement est refusé (décision du 04-12-2026).
        if (await affaireAnnulee(prisma, autorisee.chantierId)) return res.status(409).json({ error: REFUS_INTERVENTION_AFFAIRE_ANNULEE });
        if (['categorie', 'titre', 'client', 'chantierId', 'typeEventId', 'interventionId'].some(cle => cle in req.body)) {
          return res.status(400).json({ error: 'La projection liée conserve les données de son intervention.' });
        }
      }

      const merged = {
        categorie: existing.categorie,
        dateDebut: existing.dateDebut.toISOString(),
        dateFin: existing.dateFin.toISOString(),
        creneau: existing.creneau,
        heureDebut: existing.heureDebut,
        heureFin: existing.heureFin,
        chantierId: existing.chantierId,
        titre: existing.titre,
        client: existing.client,
        adresse: existing.adresse,
        typeEventId: existing.typeEventId,
        commentaire: existing.commentaire,
        intervenantIds: existing.intervenants.map((i) => i.id),
        ...req.body,
      };
      // Une affectation déjà posée sur une affaire, même annulée depuis, peut y rester (décision du 04-12-2026, option B).
      const { error, statut, data, intervenantIds } = await validatePlanningEvent(merged, { chantierIdActuel: existing.categorie === 'CHANTIER' ? existing.chantierId : null });
      if (error) return res.status(statut ?? 400).json({ error });
      const event = await transactionVerifiee(async (tx) => {
        if (existing.interventionId) {
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Intervention" WHERE "id" = ${existing.interventionId} FOR UPDATE`);
          const autorisee = await tx.intervention.findFirst({ where: { id: existing.interventionId, ...getInterventionFilterForUser(req.user!) }, include: { client: { select: { raisonSociale: true } } } });
          if (!autorisee) throw new Error('INTERVENTION_HORS_PERIMETRE');
          if (['TERMINEE', 'ANNULEE'].includes(autorisee.statut)) throw new Error('INTERVENTION_NON_PLANIFIABLE');
          if (await affaireAnnulee(tx, autorisee.chantierId, true)) throw new Error('INTERVENTION_AFFAIRE_ANNULEE');
          const projection = await tx.planningEvent.findUnique({ where: { id: existing.id }, select: { interventionId: true } });
          if (projection?.interventionId !== autorisee.id) throw new Error('INTERVENTION_HORS_PERIMETRE');
          // Les champs de source ne proviennent jamais du corps ni de l'ancienne projection.
          data!.categorie = 'HORS_CHANTIER';
          data!.titre = autorisee.titre;
          data!.client = autorisee.client.raisonSociale;
          data!.chantierId = null;
          data!.typeEventId = null;
        }
        const updated = await tx.planningEvent.update({
          where: { id: existing.id },
          data: { ...data, intervenants: { set: intervenantIds!.map((id) => ({ id })) } } as never,
          include: PLANNING_EVENT_INCLUDE,
        });
        if (existing.interventionId) await synchroniserAffectationsIntervention(tx, existing.interventionId, intervenantIds!);
        return updated;
      });
      res.json(event);
    } catch (error) {
      if ((error as Error).message === 'INTERVENTION_HORS_PERIMETRE') return res.status(404).json({ error: 'Affectation introuvable.' });
      if ((error as Error).message === 'INTERVENTION_NON_PLANIFIABLE') return res.status(409).json({ error: 'Cette intervention ne peut plus être planifiée.' });
      if ((error as Error).message === 'INTERVENTION_AFFAIRE_ANNULEE') return res.status(409).json({ error: REFUS_INTERVENTION_AFFAIRE_ANNULEE });
      res.status(500).json({ error: 'Modification de l’événement impossible.' });
    }
  });

  // La projection d'une intervention SAV ne se supprime pas : on modifie ou on annule le dossier. Seule exception, la
  // projection d'une intervention d'une affaire annulée (réponse de Nelson du 05-12-2026 : « la possibilité de supprimer
  // uniquement » ; précision du même jour, « Retire l'événement », option décrite ainsi (texte de l'option, écrit par
  // Claude Code) : « L'événement disparaît du planning et la suppression est journalisée ; l'intervention elle-même reste
  // dans la liste ») : sous le verrou exclusif de l'intervention, son
  // périmètre et son affaire relus, l'événement et les affectations SAV sont retirés comme à l'annulation et à la remise
  // (retirerCreneauIntervention), et le journal SAV garde le créneau retiré dans l'« avant ». Le statut ne change pas
  // (lecture retenue, à corriger par Nelson si besoin) : seule son annulation reste possible.
  app.delete('/api/planning/events/:id', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req: AuthRequest, res) => {
    try {
      const existing = await prisma.planningEvent.findUnique({ where: { id: paramId(req) } });
      if (!existing) return res.status(404).json({ error: 'Affectation introuvable.' });
      if (existing.interventionId) {
        const interventionId = existing.interventionId;
        const autorisee = await prisma.intervention.findFirst({ where: { id: interventionId, ...getInterventionFilterForUser(req.user!) }, select: { id: true } });
        if (!autorisee) return res.status(404).json({ error: 'Affectation introuvable.' });
        const retrait = await transactionVerifiee(async (tx) => {
          const statut = await verrouillerIntervention(tx, interventionId, 'FOR UPDATE');
          if (!statut || !await interventionDansPerimetre(tx, interventionId, req.user!)) return 'INTROUVABLE' as const;
          const avant = await tx.intervention.findUniqueOrThrow({ where: { id: interventionId }, include: INSTANTANE_CRENEAU });
          if (avant.planningEvent?.id !== existing.id) return 'INTROUVABLE' as const;
          if (!await interventionDAffaireAnnulee(tx, interventionId)) return 'LIEE' as const;
          // Intervention terminée (C-C du contrôle de cohérence ; choix par défaut, le plus restrictif, à confirmer) : ses
          // affectations restent, car elles nomment ses intervenants sur son compte rendu, peut-être déjà envoyé au client,
          // et gardent son dossier au technicien. Rien ne modifie au planning une intervention terminée.
          if (statut === 'TERMINEE') return 'TERMINEE' as const;
          await retirerCreneauIntervention(tx, interventionId);
          const apres = await tx.intervention.findUniqueOrThrow({ where: { id: interventionId }, include: INSTANTANE_CRENEAU });
          await journaliserIntervention(tx, req, 'RETRAIT_PLANNING', apres, avant, 'Événement retiré du planning : affaire annulée');
          return 'RETIRE' as const;
        });
        if (retrait === 'INTROUVABLE') return res.status(404).json({ error: 'Affectation introuvable.' });
        if (retrait === 'LIEE') return res.status(409).json({ error: 'Suppression impossible : cette projection est liée à une intervention SAV. Modifiez ou annulez le dossier SAV.' });
        if (retrait === 'TERMINEE') return res.status(409).json({ error: refusAffaireAnnulee('l’affectation d’une intervention terminée reste au planning') });
        return res.json({ success: true });
      }
      await prisma.planningEvent.delete({ where: { id: existing.id } });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Suppression de l’événement impossible.' });
    }
  });

  // Types d'événements personnalisés du planning (libellé + couleur, réutilisables).
  app.get('/api/planning/types', requireAuth, blockCommercialEtAssimiles, requirePlanningActif, async (req, res) => {
    try {
      res.json(await prisma.planningEventType.findMany({ orderBy: { nom: 'asc' } }));
    } catch (error) {
      res.status(500).json({ error: 'Lecture des types d’événement impossible.' });
    }
  });

  app.post('/api/planning/types', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req, res) => {
    try {
      const body = req.body ?? {};
      const nom = String(body.nom || '').trim();
      if (!nom) return res.status(400).json({ error: 'Le libellé du type est requis.' });
      const couleur = parsePlanningCouleur(body.couleur) || '#f59e0b';
      res.status(201).json(await prisma.planningEventType.create({ data: { nom, couleur } }));
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ error: 'Un type porte déjà ce libellé.' });
      res.status(500).json({ error: 'Création du type d’événement impossible.' });
    }
  });

  app.put('/api/planning/types/:id', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req, res) => {
    try {
      // Corps absent (Express 5 : req.body indéfini) lu comme un corps vide (#426).
      const body = req.body ?? {};
      const data: Record<string, unknown> = {};
      if (typeof body.nom === 'string' && body.nom.trim()) data.nom = body.nom.trim();
      const couleur = parsePlanningCouleur(body.couleur);
      if (couleur) data.couleur = couleur;
      res.json(await prisma.planningEventType.update({ where: { id: paramId(req) }, data }));
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ error: 'Un type porte déjà ce libellé.' });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: "Type d'événement introuvable." });
      res.status(500).json({ error: 'Modification du type d’événement impossible.' });
    }
  });

  // Supprimer un type d'événement. Bloqué si des affectations du planning l'utilisent.
  app.delete('/api/planning/types/:id', requireAuth, blockCommercialEtAssimiles, blockTechnicien, requirePlanningActif, async (req, res) => {
    try {
      const id = paramId(req);
      const used = await prisma.planningEvent.count({ where: { typeEventId: id } });
      if (used > 0) {
        return res.status(409).json({ error: `Suppression impossible : ${used} affectation(s) du planning utilisent ce type.` });
      }
      await prisma.planningEventType.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: "Type d'événement introuvable." });
      res.status(500).json({ error: 'Suppression du type d’événement impossible.' });
    }
  });

  app.get('/api/planning/share', requireAuth, requireAdmin, requirePlanningActif, async (req, res) => {
    try {
      const share = await prisma.planningPublicShare.findUnique({ where: { id: 'singleton' } });
      res.json(serializeShare(share));
    } catch (error) {
      res.status(500).json({ error: 'Lecture du partage du planning impossible.' });
    }
  });

  // Publie le planning (1ère fois) ou renouvelle le lien existant : génère TOUJOURS un
  // nouveau token aléatoire et (ré)active le partage — l'ancien lien devient aussitôt
  // invalide (cf. GET /api/planning/public/:token, qui compare le token reçu au token stocké).
  app.post('/api/planning/share', requireAuth, requireAdmin, requirePlanningActif, async (req, res) => {
    try {
      const token = generateShareToken();
      const share = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'PlanningPublicShare');
        const avant = await tx.planningPublicShare.findUnique({ where: { id: 'singleton' } });
        const apres = await tx.planningPublicShare.upsert({
          where: { id: 'singleton' },
          update: { token, active: true },
          create: { id: 'singleton', token, active: true },
        });
        // Le jeton est le secret du lien : le journal note seulement qu'il a changé.
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'PARTAGE_PLANNING', action: avant ? 'NOUVEAU_LIEN' : 'PUBLICATION',
          avant: avant ? { actif: avant.active } : null, apres: { actif: true },
          detail: avant ? 'Nouveau lien : l’ancien ne fonctionne plus.' : 'Premier lien publié.',
        });
        return apres;
      });
      res.json(serializeShare(share));
    } catch (error) {
      res.status(500).json({ error: 'Publication du partage du planning impossible.' });
    }
  });

  // Active/désactive le partage SANS changer le token (contrairement à la régénération
  // ci-dessus) : permet de couper l'accès temporairement puis de le rétablir avec le même
  // lien déjà communiqué aux techniciens.
  app.patch('/api/planning/share', requireAuth, requireAdmin, requirePlanningActif, async (req, res) => {
    try {
      // Drapeau obligatoire, en booléen strict (#587), avant toute lecture en base (choix par défaut, à confirmer) :
      // un corps vide ne ferme plus le lien, et « false » ne l'ouvre plus.
      const lu = booleenStrict(req.body, 'active', { obligatoire: true });
      if (!lu.ok) return res.status(400).json({ error: lu.erreur });
      const active = lu.valeur === true;
      const share = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'PlanningPublicShare');
        const existing = await tx.planningPublicShare.findUnique({ where: { id: 'singleton' } });
        if (!existing) return null;
        const apres = await tx.planningPublicShare.update({ where: { id: 'singleton' }, data: { active } });
        if (existing.active !== active) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'REGLAGES', type: 'PARTAGE_PLANNING', action: active ? 'ACTIVATION' : 'DESACTIVATION',
            avant: { actif: existing.active }, apres: { actif: active },
          });
        }
        return apres;
      });
      if (!share) return res.status(404).json({ error: "Le planning n'a encore jamais été publié." });
      res.json(serializeShare(share));
    } catch (error) {
      res.status(500).json({ error: 'Modification du partage du planning impossible.' });
    }
  });

  // Consultation PUBLIQUE et SANS authentification du planning (lien de partage) —
  // destinée aux techniciens qui n'ont pas de compte. Lecture seule : mêmes affectations
  // que GET /api/planning/events, réduites à ce qui leur est utile (aucun montant, aucune
  // marge — ces champs n'existent de toute façon pas sur Chantier "lite"). Token invalide
  // OU partage désactivé renvoient la MÊME erreur générique, pour ne jamais révéler si un
  // token a existé.
  app.get('/api/planning/public/:token', async (req, res) => {
    try {
      const token = paramToken(req);
      const share = token ? await prisma.planningPublicShare.findUnique({ where: { token } }) : null;
      if (!share || !share.active) {
        return res.status(404).json({ error: "Ce lien de planning n'est plus disponible. Contactez votre administrateur." });
      }

      // Le téléphone du technicien ne connaît ni le fuseau de la société ni son jour : sans plage
      // demandée (première ouverture), la page reçoit la semaine du jour de la société, et chaque
      // réponse lui donne ce jour et ce fuseau (« aujourd'hui », heure de mise à jour).
      const fuseauHoraire = (await getCompanySettings()).fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
      const aujourdhui = aujourdHuiEntreprise(fuseauHoraire);
      const jourSemaine = new Date(`${aujourdhui}T00:00:00.000Z`).getUTCDay();
      const lundi = ajouterJoursCivils(aujourdhui, jourSemaine === 0 ? -6 : 1 - jourSemaine);
      const sansPlage = req.query.start === undefined && req.query.end === undefined;
      const start = parsePlanningJour(sansPlage ? lundi : req.query.start);
      const end = parsePlanningJour(sansPlage ? ajouterJoursCivils(lundi, 6) : req.query.end);
      if (!start || !end) return res.status(400).json({ error: 'Plage de dates invalide : start et end vont ensemble, au format JJ-MM-AAAA ou AAAA-MM-JJ.' });

      // `select` explicite (plutôt qu'`include`, qui renverrait aussi tous les champs
      // scalaires bruts de PlanningEvent) : n'expose que ce qui est utile à un technicien,
      // jamais d'identifiant interne (chantierId, typeEventId) ni de donnée de gestion.
      // Astreintes publiées qui chevauchent la plage (lot J-2 ; « visibles au partage public », cadrage #1065), quand le module
      // est actif : période et nom du technicien seulement, comme les affectations ; aucune proposition.
      const { astreintesActives } = await getParametres();
      const [events, intervenants, astreintes] = await Promise.all([
        prisma.planningEvent.findMany({
          where: { dateDebut: { lte: end }, dateFin: { gte: start } },
          select: {
            id: true, categorie: true, dateDebut: true, dateFin: true, creneau: true,
            heureDebut: true, heureFin: true, titre: true, client: true, adresse: true, commentaire: true,
            chantier: { select: { nom: true, client: true, adresse: true } },
            typeEvent: { select: { nom: true, couleur: true } },
            intervenants: { select: { id: true, nom: true, role: true } },
          },
          orderBy: [{ dateDebut: 'asc' }, { createdAt: 'asc' }],
        }),
        prisma.intervenant.findMany({ select: { id: true, nom: true }, orderBy: { nom: 'asc' } }),
        astreintesActives ? prisma.astreinte.findMany({
          where: { publiee: true, debut: { lt: debutJourCivilEntreprise(ajouterJoursCivils(end.toISOString().slice(0, 10), 1), fuseauHoraire) }, fin: { gt: debutJourCivilEntreprise(start.toISOString().slice(0, 10), fuseauHoraire) } },
          select: { debut: true, fin: true, intervenant: { select: { nom: true } } },
          orderBy: { debut: 'asc' },
        }) : Promise.resolve([]),
      ]);

      res.json({ events, intervenants, astreintes, fuseauHoraire, aujourdhui, debut: start.toISOString().slice(0, 10), fin: end.toISOString().slice(0, 10) });
    } catch (error) {
      res.status(500).json({ error: 'Lecture du planning partagé impossible.' });
    }
  });
}
