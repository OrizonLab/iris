import type { Express } from 'express';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin } from '../../http/gardes';
import { FUSEAU_HORAIRE_PAR_DEFAUT, jourCivilEntreprise } from '../../commun/dates';
import { journaliserAdministration } from '../../commun/journal-administration';

// Mentions légales et CGV des factures : versions numérotées, une seule active, figées dès leur première publication
// (déclencheur MentionsLegalesVersion_immutabilite_publiee). Routes déplacées de ./routes.ts par FE-2c-1 (cadrage FE-2c,
// § 2.5), à la même place dans l'ordre d'enregistrement, réservées à l'administration (requireAdmin, inchangé).
// - Q10 A de Nelson du 06-12-2026 : un texte d'indemnité forfaitaire pour frais de recouvrement ; dès FE-2, toute version
//   nouvelle exige les mentions, les CGV, les pénalités, les conditions d'escompte (K-1b Q8 A) et l'indemnité forfaitaire,
//   rognés et non vides. Aucun texte par défaut : la société écrit les siens (Q-23 du cabinet). Les versions existantes ne
//   changent pas. Depuis FE-2c-1b (« QF-1: A ») : l'indemnité figée avec la version est imprimée sur les factures et les
//   avoirs, sauf ceux d'un client particulier (./enTete.ts, ./pdf.ts).
// - Journal des paramètres et des droits (choix 4.6 du cadrage FE-2 v2 et MC-8, choix par défaut, à confirmer ; passation,
//   « L'auteur de la création et de la publication des mentions légales […] sont journalisés. À appliquer. ») : domaine
//   REGLAGES, type PARAMETRES (gardé dix ans, NC-2), cible « Mentions légales, version N », dans la même transaction :
//   CREATION (contenu de la version), PUBLICATION (première publication), ACTIVATION (réactivation d'une version déjà
//   publiée, qui garde sa date de première publication) ; date de publication au journal : le jour civil de la société.
//   Publier la version déjà active ne change rien et n'écrit rien.
const TEXTES = ['mentions', 'cgv', 'penalites', 'escompte', 'indemniteForfaitaire'] as const;
const REFUS_TEXTES = 'Les mentions, les CGV, les pénalités, les conditions d’escompte et l’indemnité forfaitaire sont obligatoires.';
const cibleMentions = (version: number) => `Mentions légales, version ${version}`;

export function enregistrerRoutesMentionsLegales(app: Express): void {
  app.post('/api/mentions-legales/:version/publier', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const version = Number(req.params.version);
      if (!Number.isInteger(version) || version < 1) return res.status(400).json({ error: 'Version légale invalide.' });
      const publiee = await transactionVerifiee(async (tx) => {
        const cible = await tx.mentionsLegalesVersion.findUnique({ where: { version } });
        if (!cible) return null;
        if (cible.actif && cible.publieeLe) return cible;
        await tx.mentionsLegalesVersion.updateMany({ where: { actif: true }, data: { actif: false } });
        const premiere = cible.publieeLe === null;
        const societe = premiere ? await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } }) : null;
        const maj = await tx.mentionsLegalesVersion.update({ where: { version }, data: { actif: true, ...(premiere ? { publieeLe: new Date() } : {}) } });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: premiere ? 'PUBLICATION' : 'ACTIVATION', cibleId: maj.id, cibleLibelle: cibleMentions(maj.version),
          avant: { actif: false },
          apres: premiere ? { actif: true, publieeLe: jourCivilEntreprise(maj.publieeLe!, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT) } : { actif: true },
        });
        return maj;
      });
      if (!publiee) return res.status(404).json({ error: 'Version légale introuvable.' });
      res.json(publiee);
    } catch { res.status(500).json({ error: 'Publication de la version légale impossible.' }); }
  });

  app.post('/api/mentions-legales', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const textes = Object.fromEntries(TEXTES.map((champ) => [champ, String(req.body?.[champ] ?? '').trim()])) as Record<typeof TEXTES[number], string>;
      if (TEXTES.some((champ) => !textes[champ])) return res.status(400).json({ error: REFUS_TEXTES });
      const version = await transactionVerifiee(async (tx) => {
        const derniere = await tx.mentionsLegalesVersion.aggregate({ _max: { version: true } });
        const creee = await tx.mentionsLegalesVersion.create({ data: { version: (derniere._max.version || 0) + 1, ...textes } });
        await journaliserAdministration(tx, req, {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'CREATION', cibleId: creee.id, cibleLibelle: cibleMentions(creee.version),
          avant: null, apres: { version: creee.version, ...textes },
        });
        return creee;
      });
      res.status(201).json(version);
    } catch { res.status(500).json({ error: 'Création de la version légale impossible.' }); }
  });

  app.get('/api/mentions-legales', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const versions = await prisma.mentionsLegalesVersion.findMany({ orderBy: { version: 'desc' } });
      res.json(versions);
    } catch { res.status(500).json({ error: 'Lecture des mentions légales impossible.' }); }
  });
}
