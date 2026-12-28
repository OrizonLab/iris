import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { ROLE_TECHNICIEN, isSuperAdminRole, isCommercialLike, COMMERCIAL_OR_FILTER } from '../../droits/roles';
import { saisieSelonDroits, voitRattachementMainOeuvre } from '../../droits/visibilite';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { nombreDecimalNonNegatif, booleenStrict } from '../../commun/validation';
import { journaliserAdministration, changementsJournal } from '../../commun/journal-administration';
import { refuseSuperAdminTarget, libelleCompteJournal, lireCompteVerrouille, ISOLATION_RETRAIT, verrouillerRetraitsComptes } from './comptes';
import { INCLUSION_RATTACHEMENT, avecMainOeuvre, journaliserRattachementSupprime, rattacherMainOeuvre } from './rattachement-main-oeuvre';
import { VERROU_ARRETES, dernierMoisArrete } from '../commissions/arretes';
import { lireMoisCommission } from '../commissions/moisCommission';
import { lireArretes } from '../commissions/releve';

export const REFUS_PRIME_MOIS_ARRETE = 'Ce mois de commission est arrêté, ou réputé arrêté : sa prime de suivi ne se modifie plus.';
class RefusPrimeMoisArrete extends Error {}

// Taux horaire chargé d'une fiche intervenant (colonne Decimal(10,2)) : huit chiffres avant la virgule, deux
// après, virgule ou point, zéro admis comme aujourd'hui (#443). null pour toute autre saisie.
const tauxHoraireSaisi = (valeur: unknown) => nombreDecimalNonNegatif(valeur, 8, true);
const REFUS_TAUX_HORAIRE = 'Le taux horaire chargé doit être un nombre positif ou nul, avec au plus deux décimales (par exemple 42,50).';

export function enregistrerRoutesEquipes(app: Express): void {
  // Liste minimale des commerciaux (id + nom), pour peupler les sélecteurs d'affectation
  // (création de chantier, réattribution). Contrairement à /api/users, accessible à tout
  // utilisateur authentifié (pas seulement les admins) : un conducteur doit pouvoir choisir
  // le commercial rattaché à un chantier qu'il crée ou dont il est responsable. Inclut les
  // admins marqués "estCommercial" (cf. isCommercialLike). Les comptes désactivés en sont
  // exclus : ils ne doivent plus recevoir d'affectation, même si leurs chantiers passés leur
  // restent rattachés.
  app.get('/api/commerciaux', requireAuth, async (req, res) => {
    try {
      const commerciaux = await prisma.user.findMany({
        where: { actif: true, OR: COMMERCIAL_OR_FILTER },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      });
      res.json(commerciaux);
    } catch (error) {
      res.status(500).json({ error: 'Lecture des commerciaux impossible.' });
    }
  });

  // Liste minimale des conducteurs de travaux (id + nom), pendant de /api/commerciaux : elle
  // peuple le sélecteur « Conducteur responsable » sans exiger /api/users, réservé aux admins.
  // Un conducteur peut désormais modifier ses chantiers : il lui faut cette liste. Comme pour
  // les commerciaux, les comptes désactivés n'y figurent plus.
  app.get('/api/conducteurs', requireAuth, async (req, res) => {
    try {
      const conducteurs = await prisma.user.findMany({
        where: { actif: true, role: 'CONDUCTEUR_TRAVAUX' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      });
      res.json(conducteurs);
    } catch (error) {
      res.status(500).json({ error: 'Lecture des conducteurs impossible.' });
    }
  });

  // Intervenants
  app.get('/api/intervenants', requireAuth, async (req, res) => {
    try {
      // La main d'œuvre rattachée (prix de vente du catalogue) n'est jointe que pour l'administration.
      const intervenants = voitRattachementMainOeuvre(req)
        ? decimalToNumber((await prisma.intervenant.findMany({ include: INCLUSION_RATTACHEMENT })).map(avecMainOeuvre))
        : decimalToNumber(await prisma.intervenant.findMany());
      // Le taux horaire chargé de chacun n’est envoyé qu’à l’administration (et à une clé d’intégration).
      res.json(intervenants.map(saisieSelonDroits(req)));
    } catch (error) {
      res.status(500).json({ error: 'Lecture des intervenants impossible.' });
    }
  });

  app.post('/api/intervenants', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Taux horaire chargé obligatoire à la création (colonne sans valeur par défaut) ; une saisie hors forme
      // est refusée, jamais ramenée à 0 ni lue en partie (#443, même règle que les montants du chantier, #387).
      const tauxHoraireCharge = tauxHoraireSaisi(req.body?.tauxHoraireCharge);
      if (tauxHoraireCharge === null) return res.status(400).json({ error: REFUS_TAUX_HORAIRE });
      // Nom et fonction exigés, en texte non vide (#426) : sans eux, Prisma répondait 500, ou une fiche vide s'écrivait.
      const nom = typeof req.body?.nom === 'string' ? req.body.nom.trim() : '';
      const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
      if (!nom || !role) return res.status(400).json({ error: 'Nom et fonction de l’intervenant requis.' });
      res.json(await prisma.intervenant.create({
        data: {
          nom,
          role,
          tauxHoraireCharge,
        }
      }));
    } catch (error) {
      res.status(500).json({ error: 'Création de l’intervenant impossible.' });
    }
  });

  // Modifier un intervenant (nom, fonction, coût horaire). Le nouveau taux ne s'applique
  // qu'aux pointages FUTURS : les pointages passés conservent le taux figé au moment de la saisie.
  app.put('/api/intervenants/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Corps absent (Express 5 : req.body indéfini) lu comme un corps vide (#426).
      const body = req.body ?? {};
      const data: Record<string, unknown> = {};
      if (typeof body.nom === 'string' && body.nom.trim()) data.nom = body.nom.trim();
      if (typeof body.role === 'string' && body.role.trim()) data.role = body.role.trim();
      // Taux absent : inchangé ; vide, null ou hors forme : refusé, jamais ramené à 0 (#443).
      if (body.tauxHoraireCharge !== undefined) {
        const tauxHoraireCharge = tauxHoraireSaisi(body.tauxHoraireCharge);
        if (tauxHoraireCharge === null) return res.status(400).json({ error: REFUS_TAUX_HORAIRE });
        data.tauxHoraireCharge = tauxHoraireCharge;
      }
      const intervenant = await prisma.intervenant.update({ where: { id: paramId(req) }, data });
      res.json(decimalToNumber(intervenant));
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Intervenant introuvable.' });
      res.status(500).json({ error: 'Modification de l’intervenant impossible.' });
    }
  });

  // Relier un compte à sa fiche intervenant (lot pilote 3) : c'est ce lien qui ouvre au technicien
  // les interventions auxquelles sa fiche est affectée, et sur lesquelles il saisit ses heures. Il
  // touche donc aux droits d'un compte : réservé à l'administration et journalisé dans la même
  // transaction. Seul un compte technicien actif, relié à aucune autre fiche, peut l'être (choix par
  // défaut, à confirmer) ; `userId: null` délie la fiche.
  app.put('/api/intervenants/:id/compte', requireAuth, requireAdmin, async (req, res) => {
    const id = paramId(req);
    const brut = (req.body ?? {}).userId;
    if (brut !== null && (typeof brut !== 'string' || !brut.trim())) return res.status(400).json({ error: 'Compte invalide.' });
    const userId = brut === null ? null : brut.trim();
    try {
      // READ COMMITTED explicite (#226) : les comptes relus sous verrou pour le garde sont ceux du
      // moment, quel que soit le réglage de la base (ISOLATION_RETRAIT).
      const resultat = await transactionVerifiee(async (tx) => {
        // Le verrou des retraits en tête, comme le rattachement : la liaison verrouille l'ancien
        // compte de la fiche, qui peut être le collaborateur d'un compte en cours de suppression, et
        // la cascade de cette suppression l'attendrait pendant que la liaison attend le compte
        // supprimé (interblocage). Qui attend ce verrou ne tient rien. La liaison se sérialise ainsi
        // avec la suppression d'un compte et son changement de type (hors promotion super
        // administrateur) : aucune fiche ne lui est reliée par cette route pendant ce temps.
        await verrouillerRetraitsComptes(tx);
        // Puis toujours dans le même ordre : la fiche, puis les comptes par identifiant croissant
        // (comme le changement de type d'un compte, qui verrouille sa fiche avant lui).
        const [fiche] = await tx.$queryRaw<Array<{ id: string; nom: string; userId: string | null }>>(Prisma.sql`SELECT "id", "nom", "userId" FROM "Intervenant" WHERE "id" = ${id} FOR UPDATE`);
        if (!fiche) return { statut: 404, erreur: 'Intervenant introuvable.' };
        if (fiche.userId === userId) return { statut: 200 };
        const ids = [...new Set([userId, fiche.userId].filter((v): v is string => !!v))].sort();
        const verrouilles = await tx.$queryRaw<Array<{ id: string; name: string; email: string; role: string; actif: boolean }>>(Prisma.sql`SELECT "id", "name", "email", "role", "actif" FROM "User" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`);
        const ancien = fiche.userId ? verrouilles.find((u) => u.id === fiche.userId) ?? null : null;
        // Comme toute route de droits : un simple administrateur ne touche pas au lien d'un compte
        // super administrateur (cf. refuseSuperAdminTarget).
        const refus = refuseSuperAdminTarget(req, ancien?.role);
        if (refus) return { statut: 403, erreur: refus };
        let compte: { id: string; name: string; email: string } | null = null;
        if (userId) {
          const cible = verrouilles.find((u) => u.id === userId);
          if (!cible || !cible.actif || cible.role !== ROLE_TECHNICIEN) return { statut: 400, erreur: 'Seul un compte technicien actif peut être relié à une fiche intervenant.' };
          const autre = await tx.intervenant.findFirst({ where: { userId, id: { not: id } }, select: { nom: true } });
          if (autre) return { statut: 409, erreur: `Ce compte est déjà relié à la fiche « ${autre.nom} ».` };
          compte = cible;
        }
        await tx.intervenant.update({ where: { id }, data: { userId } });
        // Une entrée par compte dont l'accès change : celui qui perd la fiche, celui qui la reçoit.
        if (ancien) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'DROITS', type: 'COMPTE', action: 'FICHE_INTERVENANT', cibleId: ancien.id, cibleLibelle: libelleCompteJournal(ancien),
            concerneSuperAdmin: isSuperAdminRole(ancien.role), avant: { ficheIntervenant: fiche.nom }, apres: { ficheIntervenant: null },
            detail: `Fiche intervenant ${fiche.id}.`,
          });
        }
        if (compte) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'DROITS', type: 'COMPTE', action: 'FICHE_INTERVENANT', cibleId: compte.id, cibleLibelle: libelleCompteJournal(compte),
            avant: { ficheIntervenant: null }, apres: { ficheIntervenant: fiche.nom }, detail: `Fiche intervenant ${fiche.id}.`,
          });
        }
        return { statut: 200 };
      }, ISOLATION_RETRAIT);
      if (resultat.statut !== 200) return res.status(resultat.statut).json({ error: resultat.erreur });
      res.json(decimalToNumber(await prisma.intervenant.findUnique({ where: { id } })));
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ error: 'Ce compte vient d’être relié à une autre fiche.' });
      res.status(500).json({ error: 'Impossible de relier le compte à cette fiche.' });
    }
  });

  // Rattacher une fiche à une main d'œuvre du catalogue (prix de vente), ou retirer ce rattachement :
  // administration seule, journalisé (lot « main d'œuvre au catalogue », cf. rattachement-main-oeuvre.ts).
  app.put('/api/intervenants/:id/main-oeuvre', requireAuth, requireAdmin, rattacherMainOeuvre);

  // Supprimer un intervenant. Bloqué s'il possède des pointages ou des coûts SAV (historique préservé) ou
  // des affectations SAV (elles gouvernent l'accès aux dossiers, ce n'est pas du prévisionnel).
  // Ses affectations de planning restent, elles, purement prévisionnelles : il en est simplement
  // retiré, et celles dont il était le seul technicien sont supprimées.
  app.delete('/api/intervenants/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
      const id = paramId(req);
      const used = await prisma.pointageHeure.count({ where: { intervenantId: id } });
      if (used > 0) {
        return res.status(409).json({ error: `Suppression impossible : cet intervenant a ${used} pointage(s) d'heures dans l'historique.` });
      }
      const couts = await prisma.coutInterventionHeure.count({ where: { intervenantId: id } });
      if (couts > 0) {
        return res.status(409).json({ error: `Suppression impossible : cet intervenant a ${couts} coût(s) d'heures SAV dans l'historique.` });
      }
      const affecte = await prisma.interventionAffectation.count({ where: { intervenantId: id } });
      if (affecte > 0) {
        return res.status(409).json({ error: `Suppression impossible : cet intervenant est affecté à ${affecte} intervention(s) SAV.` });
      }
      // Une fiche inscrite au tableau des astreintes (lot J-2) reste : le tableau garde qui a été ou sera d'astreinte. Sa place
      // dans la liste du roulement, elle, part avec la fiche.
      const astreintes = await prisma.astreinte.count({ where: { intervenantId: id } });
      if (astreintes > 0) {
        return res.status(409).json({ error: `Suppression impossible : cet intervenant a ${astreintes} astreinte(s) au tableau.` });
      }
      const affectationsSolo = await prisma.planningEvent.findMany({
        where: { intervenants: { some: { id }, every: { id } } },
        select: { id: true },
      });
      // READ COMMITTED explicite (#226), comme la liaison : le compte relu sous verrou est celui du moment.
      const resultat = await transactionVerifiee(async (tx) => {
        // Fiche, puis compte, verrouillés : le compte relu est bien celui que la suppression délie.
        const [verrou] = await tx.$queryRaw<Array<{ nom: string; userId: string | null }>>(Prisma.sql`SELECT "nom", "userId" FROM "Intervenant" WHERE "id" = ${id} FOR UPDATE`);
        if (!verrou) return { statut: 404, erreur: 'Intervenant introuvable.' };
        const compte = verrou.userId ? await lireCompteVerrouille(tx, verrou.userId) : null;
        const refus = refuseSuperAdminTarget(req, compte?.role);
        if (refus) return { statut: 403, erreur: refus };
        // La fiche emporte son rattachement à une main d'œuvre : retrait journalisé.
        await journaliserRattachementSupprime(tx, req, { id, nom: verrou.nom });
        await tx.planningEvent.deleteMany({ where: { id: { in: affectationsSolo.map((e) => e.id) } } });
        await tx.intervenant.delete({ where: { id } });
        // Supprimer une fiche reliée délie aussi son compte : changement de droits, journalisé.
        if (compte) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'DROITS', type: 'COMPTE', action: 'FICHE_INTERVENANT', cibleId: compte.id, cibleLibelle: libelleCompteJournal(compte),
            concerneSuperAdmin: isSuperAdminRole(compte.role), avant: { ficheIntervenant: verrou.nom }, apres: { ficheIntervenant: null },
            detail: `Fiche intervenant supprimée (${id}).`,
          });
        }
        return { statut: 200 };
      }, ISOLATION_RETRAIT);
      if (resultat.statut !== 200) return res.status(resultat.statut).json({ error: resultat.erreur });
      res.json({ success: true });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2003') return res.status(409).json({ error: 'Suppression impossible : cet intervenant vient d’être rattaché à des données métier.' });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Intervenant introuvable.' });
      res.status(500).json({ error: 'Suppression de l’intervenant impossible.' });
    }
  });
}

export const REFUS_PRIME_SOI = 'Votre propre prime de suivi se marque par un autre administrateur.';
export const REFUS_PRIME_SUPER_ADMIN = 'La prime de suivi d’un super administrateur se marque par un autre super administrateur.';

export function enregistrerRoutesPrimeMensuelle(app: Express): void {
  // Suivi administratif (qualité et rigueur) d'un commercial, validé à la main par un
  // administrateur, mois par mois (periode "YYYY-MM", clé du mois de commission, M9 du cadrage
  // d'I-2a), et journalisé. Il ouvre la prime de suivi de la version du plan en vigueur le
  // premier jour du mois (calcul des commissions, sous-lot I-2a-2) ; pas de saisie à l'écran
  // avant I-3 (choix par défaut, à confirmer).
  app.put('/api/commerciaux/:id/prime-mensuelle', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Corps absent (Express 5 laisse alors `req.body` à `undefined`) : lu comme vide, d'où le 400 de la période (#587).
      // Période contrôlée comme la clé du calcul des commissions (N8 de #1097 ; cadrage d'I-2b, version 3, § 2.9).
      const periode = lireMoisCommission(String(req.body?.periode || '')) ?? '';
      if (!periode) {
        return res.status(400).json({ error: 'Période invalide (attendu "YYYY-MM").' });
      }
      // Drapeau obligatoire, en booléen strict (#587, volet montants ; choix par défaut, à confirmer) : une clé absente ne
      // retire plus le suivi et ne crée plus de ligne sans journal. Contrôlé après la période, avant toute lecture en base.
      const suivi = booleenStrict(req.body, 'suiviAdministratif', { obligatoire: true });
      if (!suivi.ok) return res.status(400).json({ error: suivi.erreur });
      const suiviAdministratif = suivi.valeur as boolean;
      const commercial = await prisma.user.findUnique({ where: { id: paramId(req) } });
      if (!commercial || !isCommercialLike(commercial)) {
        return res.status(404).json({ error: 'Commercial introuvable.' });
      }
      // Prime de suivi (B5 du cadrage d'I-2a, version 2, #1080 ; choix par défaut, à confirmer, le plus restrictif) : elle entre
      // dans le calcul des commissions (sous-lot I-2a-2), donc on ne marque pas la sienne, et l'administrateur ou le directeur
      // ne marque pas celle d'un super administrateur, comme pour les plans (refus « à soi-même », choix 8 de #1081).
      const auteur = (req as AuthRequest).user!;
      if (commercial.id === auteur.id) return res.status(403).json({ error: REFUS_PRIME_SOI });
      if (isSuperAdminRole(commercial.role) && !isSuperAdminRole(auteur.role)) return res.status(403).json({ error: REFUS_PRIME_SUPER_ADMIN });
      const prime = await transactionVerifiee(async (tx) => {
        // Verrou sur le couple commercial + période, que la ligne existe déjà ou non : deux
        // enregistrements simultanés ne journalisent pas deux fois le même changement.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`prime-mensuelle:${commercial.id}:${periode}`}))::text AS verrou`;
        // Mois arrêté, ou antérieur au premier arrêté (réputé arrêté) : prime figée au relevé (règle 9 ; cadrage d'I-2b, § 2.9),
        // sous le verrou partagé des arrêtés.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${VERROU_ARRETES}))::text AS verrou`;
        const dernierArrete = dernierMoisArrete(await lireArretes(tx));
        if (dernierArrete && periode <= dernierArrete) throw new RefusPrimeMoisArrete();
        const avant = await tx.primeMensuelleCommercial.findUnique({ where: { commercialId_periode: { commercialId: commercial.id, periode } } });
        const apres = await tx.primeMensuelleCommercial.upsert({
          where: { commercialId_periode: { commercialId: commercial.id, periode } },
          update: { suiviAdministratif },
          create: { commercialId: commercial.id, periode, suiviAdministratif },
        });
        // Faute de ligne, la prime n'était pas accordée : l'avant vaut « non ».
        const changements = changementsJournal({ suiviAdministratif: avant?.suiviAdministratif ?? false }, apres, ['suiviAdministratif']);
        if (changements) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'REGLAGES', type: 'PRIME_COMMERCIAL', action: 'MODIFICATION', cibleId: commercial.id, cibleLibelle: commercial.name,
            detail: `Période ${periode.slice(5, 7)}-${periode.slice(0, 4)}`, concerneSuperAdmin: isSuperAdminRole(commercial.role), ...changements,
          });
        }
        return apres;
      });
      res.json(prime);
    } catch (error) {
      if (error instanceof RefusPrimeMoisArrete) return res.status(409).json({ error: REFUS_PRIME_MOIS_ARRETE });
      res.status(500).json({ error: 'Modification de la prime mensuelle impossible.' });
    }
  });
}
