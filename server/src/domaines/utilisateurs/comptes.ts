import express from 'express';
import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import {
  ROLE_SUPERADMIN, ROLE_ASSISTANTE_COMMERCIALE, ROLE_ASSISTANTE_TECHNIQUE, ROLE_TECHNICIEN, ROLE_COMPTABLE, ROLE_DIRECTEUR_COMMERCIAL,
  ROLE_RESPONSABLE, ROLE_DIRECTEUR, ROLE_SYSTEME, isSuperAdminRole, peutEtreAussiCommercial,
} from '../../droits/roles';
import { RefusPlanCommercial, annulerAttributionsSiPlusCommercial } from '../plansCommerciaux/metier';
import { RefusFinContrat, appliquerFinContrat, jourFinContrat, lireFinContratCorps, modifierFinContrat, pourJournal, verrouillerArretesPartage } from './finContrat';
import { DROITS_INTERDITS_TECHNICIEN, permissionsEffectives } from '../../droits/permissions';
import { type AuthRequest, brancheHierarchique, requireAuth } from '../../http/auth';
import { requireAdmin, requireSuperAdmin } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { API_SCOPES } from '../../http/cles-api';
import { journaliserAdministration, changementsJournal } from '../../commun/journal-administration';
import { booleenStrict } from '../../commun/validation';
import { normalizeEmail } from '../authentification/sso';

// Autorise un nouveau compte à se connecter (liste blanche SSO / création de compte).
// Aucun mot de passe n'est défini : le compte se connecte exclusivement via Microsoft Entra ID.
const ALLOWED_ROLES = [ROLE_SUPERADMIN, 'ADMIN', 'CONDUCTEUR_TRAVAUX', 'COMMERCIAL', ROLE_ASSISTANTE_COMMERCIALE, ROLE_ASSISTANTE_TECHNIQUE, ROLE_TECHNICIEN, ROLE_COMPTABLE, ROLE_DIRECTEUR_COMMERCIAL, ROLE_RESPONSABLE, ROLE_DIRECTEUR];

// Un compte SUPERADMIN n'est administrable QUE par un superadmin : le créer, lui changer
// de rôle, lui réattribuer un mot de passe ou le révoquer sont autant de moyens, pour un
// simple ADMIN, de s'emparer des droits de la direction. Renvoie un message d'erreur si
// l'opération doit être refusée, sinon null.
export function refuseSuperAdminTarget(req: express.Request, targetRole: string | null | undefined): string | null {
  if (!isSuperAdminRole(targetRole)) return null;
  if (isSuperAdminRole((req as AuthRequest).user?.role)) return null;
  return 'Seul un super administrateur peut gérer un compte super administrateur.';
}

// Un directeur a les droits de l'administration, mais voit la rentabilité des chantiers selon le
// réglage de la société (décisions du 24-10-2026, points 14 et 17, et du 06-11-2026). En attribuant le
// type ADMIN, à lui-même ou à un compte qu'il ouvre, il lèverait cette restriction : seuls l'ADMIN et
// le SUPERADMIN attribuent ce type (choix par défaut, à confirmer). Renvoie le refus, sinon null.
export function refuseTypeAdminParDirecteur(req: express.Request, nouveauRole: string | null | undefined): string | null {
  if (nouveauRole !== 'ADMIN' || (req as AuthRequest).user?.role !== ROLE_DIRECTEUR) return null;
  return 'Un directeur n’attribue pas le type Administrateur.';
}

// Le garde ci-dessus porte d'abord sur le compte lu avant la transaction, pour une réponse rapide.
// Chaque route d'écriture le refait sur le compte relu sous son verrou (#215) : une promotion
// validée entre-temps ne laisse pas un simple administrateur écrire sur un super administrateur.
// Un compte super administrateur n'existe pas pour un demandeur qui ne l'est pas : `GET /api/users` le lui masque, et
// chaque route d'écriture sur un compte existant lui répond comme pour un compte absent, 404 « Utilisateur introuvable. »
// (#239, point 5 ; option la plus restrictive retenue par la passation, section 4). `refuseSuperAdminTarget` garde son 403
// pour la création et la promotion d'un compte au rang de super administrateur (état décidé), et pour les fiches
// intervenant (equipes.ts), visibles du demandeur.
const cibleSuperAdminMasquee = (req: express.Request, roleCible: string | null | undefined): boolean =>
  isSuperAdminRole(roleCible) && !isSuperAdminRole((req as AuthRequest).user?.role);
const COMPTE_INTROUVABLE = 'Utilisateur introuvable.';
// Journal du serveur d'un échec des comptes, sans donnée personnelle (#505). Le message d'une erreur de la base cite la ligne
// refusée (« Failing row contains (…) » : adresse et nom du compte, nom de l'auteur d'une entrée du journal), et
// erreurReduite le garde : seuls le type de l'erreur, son code et les appels de sa pile sont journalisés.
function echecSansDonnees(error: unknown): string {
  const erreur = error as { name?: unknown; code?: unknown; stack?: unknown } | null;
  const type = typeof erreur?.name === 'string' ? erreur.name : 'Erreur';
  const code = typeof erreur?.code === 'string' ? ` ${erreur.code}` : '';
  const appels = typeof erreur?.stack === 'string' ? erreur.stack.split('\n').filter((ligne) => /^\s+at /.test(ligne)).join('\n') : '';
  return appels ? `${type}${code}\n${appels}` : `${type}${code}`;
}
function refuserCibleSuperAdminSousVerrou(req: express.Request, roleVerrouille: string | null | undefined): void {
  if (cibleSuperAdminMasquee(req, roleVerrouille)) throw Object.assign(new Error(COMPTE_INTROUVABLE), { code: 'P2025' });
}

// Libellé figé d'un compte dans le journal des paramètres et des droits : il reste lisible après
// la suppression ou le renommage du compte.
export function libelleCompteJournal(compte: { name: string; email: string }): string {
  return `${compte.name} (${compte.email})`;
}

// Relit un compte en verrouillant sa ligne le temps de la transaction : l'« avant » journalisé est
// celui que la modification remplace, même face à une modification simultanée.
// Un compte qui quitte le type technicien perd sa fiche intervenant (lot pilote 3a, choix par
// défaut) : par ses affectations, elle lui ouvrirait les interventions de la fiche avec les
// écritures de son nouveau type (replanifier, annuler). La fiche, déjà verrouillée par l'appelant,
// est déliée et le changement journalisé dans la même transaction.
export async function delierFicheSiPlusTechnicien(tx: any, req: AuthRequest | null, avant: { id: string; name: string; email: string; role: string }, nouveauRole: string, fiches: Array<{ id: string; nom: string }>) {
  if (avant.role !== ROLE_TECHNICIEN || nouveauRole === ROLE_TECHNICIEN) return;
  // Une fiche encore libre au premier verrouillage a pu être reliée à ce compte avant qu'il ne soit
  // verrouillé à son tour : relue maintenant, elle n'est pas dans la liste verrouillée. Le changement
  // est alors refusé (409), plutôt que de laisser la fiche reliée à un compte non technicien. La
  // liaison de l'API prend le verrou des retraits, comme le changement de type : ce cas ne vient
  // donc que d'une promotion super administrateur (qui ne le prend pas), du démarrage, ou d'un
  // écrivain qui relierait une fiche sans ce verrou.
  const actuelles: Array<{ id: string }> = await tx.intervenant.findMany({ where: { userId: avant.id }, select: { id: true } });
  if (actuelles.some((f) => !fiches.some((v) => v.id === f.id))) throw Object.assign(new Error('Fiche intervenant reliée entre-temps.'), { code: 'FICHE_RELIEE' });
  for (const fiche of fiches) {
    await tx.intervenant.update({ where: { id: fiche.id }, data: { userId: null } });
    await journaliserAdministration(tx, req, {
      domaine: 'DROITS', type: 'COMPTE', action: 'FICHE_INTERVENANT', cibleId: avant.id, cibleLibelle: libelleCompteJournal(avant),
      concerneSuperAdmin: isSuperAdminRole(nouveauRole), avant: { ficheIntervenant: fiche.nom }, apres: { ficheIntervenant: null },
      detail: `Type de compte modifié ; fiche intervenant ${fiche.id}.`,
    });
  }
}

// Compte relu et rendu par les routes d'écriture des droits ; la date de fin du contrat (I-2a-1) en fait partie.
const SELECTION_COMPTE = { id: true, name: true, email: true, role: true, estCommercial: true, accesFinance: true, permissions: true, actif: true, dateFinContrat: true } as const;

export async function lireCompteVerrouille(tx: any, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id} FOR UPDATE`;
  return tx.user.findUnique({ where: { id }, select: SELECTION_COMPTE });
}

// Journalise un changement de droits d'un compte, s'il change quelque chose.
export async function journaliserDroitsCompte(tx: any, req: express.Request, action: string, avant: any, apres: any, champs: readonly string[], detail?: string) {
  const changements = changementsJournal(avant, apres, champs);
  if (!changements) return;
  await journaliserAdministration(tx, req as AuthRequest, {
    domaine: 'DROITS', type: 'COMPTE', action, cibleId: apres.id, cibleLibelle: libelleCompteJournal(apres),
    concerneSuperAdmin: isSuperAdminRole(avant?.role) || isSuperAdminRole(apres.role), ...changements, ...(detail ? { detail } : {}),
  });
}

// Garde-fou : les routes de comptes refusent de retirer le dernier super administrateur ACTIF
// (suppression, autre type, désactivation), sans quoi plus personne ne piloterait les modules ni ne
// rendrait la main à un autre : l'accès de secours en exige un actif, et le démarrage promeut sans
// réactiver. Ces retraits se sérialisent par un verrou consultatif, pris en tête de leur transaction
// avant tout verrou de ligne : qui l'attend ne tient rien, si bien que ce verrou ne peut entrer dans
// aucun interblocage, et l'ordre des verrous de ligne qui suivent reste celui d'avant. Le compte visé
// est ensuite relu sous son propre verrou, et les autres super administrateurs actifs sont comptés
// par une simple lecture. Leur transaction est explicitement en READ COMMITTED (ISOLATION_RETRAIT,
// comme toutes les transactions de comptes et de fiches qui relisent un compte sous verrou, pour un
// garde ou pour l'état journalisé), quel que soit le réglage de la base : chaque lecture y voit tout
// retrait validé avant elle, et aucun autre ne peut aboutir avant la fin de la transaction. En
// REPEATABLE READ, l'instantané pris avant l'attente du verrou ignorerait le retrait qui vient
// d'aboutir, et une écriture concurrente sur le compte ferait échouer la transaction (500). Une
// promotion validée pendant ce temps peut ne pas être vue : le refus n'en est que plus prudent.
export const ISOLATION_RETRAIT = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };
export const verrouillerRetraitsComptes = (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT pg_advisory_xact_lock(814091)::text AS verrou`;
async function estDernierSuperAdminActif(tx: Prisma.TransactionClient, compte: { id: string; role: string; actif: boolean }): Promise<boolean> {
  if (!isSuperAdminRole(compte.role) || !compte.actif) return false;
  return (await tx.user.count({ where: { role: ROLE_SUPERADMIN, actif: true, id: { not: compte.id } } })) === 0;
}

// Verrou refusé sans attente (FOR UPDATE NOWAIT) : code PostgreSQL 55P03, remonté par Prisma dans
// l'erreur d'une requête brute (P2010). Un lock_timeout donnerait le même code : il n'est donc
// reconnu qu'autour de la seule requête NOWAIT.
const estVerrouIndisponible = (error: unknown) => {
  const erreur = error as { code?: string; meta?: { code?: string } };
  return erreur?.code === 'P2010' && erreur.meta?.code === '55P03';
};

const erreurDernierSuperAdmin = () => Object.assign(new Error('Dernier super administrateur actif.'), { code: 'DERNIER_SUPERADMIN' });

// Le compte système (écritures automatiques) n'existe pas pour la gestion des comptes : chaque route
// d'un compte le lit comme un compte inexistant, après ses propres gardes et au même endroit, donc
// avec la même réponse (audit de #302). La base refuse aussi de le modifier ou de le supprimer.
const compteGere = (id: string) => ({ id, role: { not: ROLE_SYSTEME } });

export function enregistrerRoutesComptes(app: Express): void {
  // Users (administration réservée aux admins)
  // La liste des comptes EST la liste blanche d'autorisation Microsoft Entra ID : seuls les
  // emails présents ici peuvent se connecter. L'authentification locale est interdite.
  app.get('/api/users', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Le rôle SUPERADMIN n'existe pas du point de vue d'un ADMIN : les comptes qui le
      // portent sont retirés de la liste qui lui est renvoyée. Il ne peut donc ni les voir,
      // ni découvrir l'existence de ce niveau de droits, ni tenter de se l'attribuer (les
      // routes d'écriture lui répondent « Utilisateur introuvable. », cf. cibleSuperAdminMasquee).
      const isSuper = isSuperAdminRole((req as AuthRequest).user?.role);
      const users = await prisma.user.findMany({
        where: { role: { notIn: isSuper ? [ROLE_SYSTEME] : [ROLE_SUPERADMIN, ROLE_SYSTEME] } },
        select: {
          id: true, name: true, email: true, role: true, estCommercial: true, accesFinance: true, permissions: true, actif: true, dateFinContrat: true,
          responsableHierarchique: { select: { id: true, name: true, role: true } },
        },
        orderBy: { createdAt: 'asc' },
      });
      res.json(users.map((u) => ({
        id: u.id, name: u.name, email: u.email, role: u.role, estCommercial: u.estCommercial,
        accesFinance: u.accesFinance, actif: u.actif,
        // Date de fin du contrat d'un commercial (I-2a-1), AAAA-MM-JJ ou null : lue par l'administration avec le compte.
        dateFinContrat: jourFinContrat(u.dateFinContrat),
        permissions: permissionsEffectives(u),
        permissionsIndividuelles: u.permissions,
        // Sans son rôle ; et un super administrateur, qui n'existe pas pour un simple
        // administrateur, n'apparaît pas non plus comme responsable. Il ne tire de toute façon
        // aucun périmètre d'un rattachement : le masquer ne retire d'accès à personne.
        responsableHierarchique: u.responsableHierarchique && (isSuper || !isSuperAdminRole(u.responsableHierarchique.role))
          ? { id: u.responsableHierarchique.id, name: u.responsableHierarchique.name }
          : null,
      })));
    } catch (error) {
      res.status(500).json({ error: 'Impossible de lire les comptes.' });
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Sans corps JSON (ou corps qui n'est pas un objet), la lecture des champs levait une erreur 500 (#426).
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Adresse email invalide.' });
      // Cases facultatives, lues en booléen strict (#587) en tête du gestionnaire, pour tout demandeur et tout type de
      // compte, même quand la valeur sera ignorée plus bas (choix par défaut, à confirmer) : clé absente = false.
      const estCommercialLu = booleenStrict(req.body, 'estCommercial', { obligatoire: false });
      if (!estCommercialLu.ok) return res.status(400).json({ error: estCommercialLu.erreur });
      const accesFinanceLu = booleenStrict(req.body, 'accesFinance', { obligatoire: false });
      if (!accesFinanceLu.ok) return res.status(400).json({ error: accesFinanceLu.erreur });
      const email = normalizeEmail(req.body.email);
      const name = String(req.body.name ?? '').trim();
      const role = ALLOWED_ROLES.includes(req.body.role) ? req.body.role : 'CONDUCTEUR_TRAVAUX';
      const refus = refuseSuperAdminTarget(req, role) || refuseTypeAdminParDirecteur(req, role);
      if (refus) {
        return res.status(403).json({ error: refus });
      }
      // "estCommercial" n'a de sens que pour un ADMIN/SUPERADMIN (cf. isCommercialLike) :
      // ignoré pour les autres rôles, pour éviter un état orphelin sans effet mais trompeur
      // en base.
      const estCommercial = peutEtreAussiCommercial(role) && estCommercialLu.valeur === true;
      // L'accès au Suivi financier ne s'accorde que par un superadmin (cf. peutVoirFinance) :
      // un administrateur qui pourrait cocher la case se l'attribuerait à lui-même.
      const accesFinance = isSuperAdminRole((req as AuthRequest).user?.role) && accesFinanceLu.valeur === true;
      if (accesFinance && role === ROLE_TECHNICIEN) {
        return res.status(400).json({ error: 'L’accès financier ne s’accorde pas à un compte technicien.' });
      }

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Adresse email invalide.' });
      }
      if (!name) {
        return res.status(400).json({ error: 'Le nom est requis.' });
      }
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return res.status(409).json({ error: 'Un compte existe déjà pour cet email.' });
      }
      const user = await transactionVerifiee(async (tx) => {
        const cree = await tx.user.create({
          data: { email, name, role, estCommercial, accesFinance }, // pas de mot de passe : accès via SSO Microsoft
          select: { id: true, name: true, email: true, role: true, estCommercial: true, accesFinance: true, permissions: true, actif: true },
        });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'DROITS', type: 'COMPTE', action: 'CREATION', cibleId: cree.id, cibleLibelle: libelleCompteJournal(cree),
          concerneSuperAdmin: isSuperAdminRole(cree.role),
          apres: { role: cree.role, estCommercial: cree.estCommercial, accesFinance: cree.accesFinance, permissions: cree.permissions, actif: cree.actif },
        });
        return cree;
      });
      res.status(201).json({ ...user, hasPassword: false });
    } catch (error) {
      console.error('Création d’un compte impossible :', echecSansDonnees(error));
      res.status(500).json({ error: 'Impossible de créer le compte.' });
    }
  });

  // Révoque un compte (retire l'autorisation d'accès). Les références nullables
  // (chantiers dont il est responsable) sont détachées d'abord.
  app.delete('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
      const id = paramId(req);
      if (id === (req as AuthRequest).user?.id) {
        return res.status(403).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
      }
      const target = await prisma.user.findFirst({ where: compteGere(id) });
      if (!target) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
      }
      if (cibleSuperAdminMasquee(req, target.role)) {
        return res.status(404).json({ error: COMPTE_INTROUVABLE });
      }
      // Les clés étrangères RESTRICT restent le verrou contre une course ; ce contrôle rend le refus
      // lisible à l’administrateur lorsqu’un compte porte une preuve de traçabilité métier.
      const [achatsCrees, achatsMisAJour, achatsArchives, pointagesCrees, pointagesMisAJour, pointagesArchives, journauxSaisie, journauxComptables, journauxRegles, coutsHeuresCrees, coutsAchatsCrees, coutsHeuresArchives, coutsAchatsArchives, reglements, comptesRendus, signaturesIntervention, signaturesDevis, primesMensuelles, gelsPoses, attributionsPlans, plansCrees, versionsPlansCreees, devisCommercial, arretesPasses, relevesCommission, regularisationsCommission, contratsRecurrentsCommercial] = await Promise.all([
        prisma.achatReel.count({ where: { createdById: id } }),
        prisma.achatReel.count({ where: { updatedById: id } }),
        prisma.achatReel.count({ where: { archivedById: id } }),
        prisma.pointageHeure.count({ where: { createdById: id } }),
        prisma.pointageHeure.count({ where: { updatedById: id } }),
        prisma.pointageHeure.count({ where: { archivedById: id } }),
        prisma.journalSaisieChantier.count({ where: { auteurId: id } }),
        prisma.journalCompteComptable.count({ where: { auteurId: id } }),
        prisma.journalRegleComptable.count({ where: { auteurId: id } }),
        prisma.coutInterventionHeure.count({ where: { createdById: id } }),
        prisma.coutInterventionAchat.count({ where: { createdById: id } }),
        prisma.coutInterventionHeure.count({ where: { archivedById: id } }),
        prisma.coutInterventionAchat.count({ where: { archivedById: id } }),
        prisma.reglement.count({ where: { OR: [{ createdById: id }, { contrepasseParId: id }] } }),
        // Comptes rendus d'intervention et signatures enregistrées (#256) : clés RESTRICT vers le compte, que la base
        // refusait de supprimer avec un message générique.
        prisma.interventionRapport.count({ where: { auteurId: id } }),
        prisma.interventionSignature.count({ where: { enregistreParId: id } }),
        prisma.devisSignature.count({ where: { enregistreParId: id } }),
        // Primes mensuelles d'un commercial (#729, décision de Nelson du 30-11-2026 : « Suppression d’un commercial : A
        // desactivé le compte a la place ») : elles entrent dans le calcul de sa prime ; le compte se désactive au lieu
        // d'être supprimé, comme pour les autres traces. La clé est RESTRICT depuis la migration 20261130200000.
        prisma.primeMensuelleCommercial.count({ where: { commercialId: id } }),
        // Gels en cas de litige posés par le compte (lot C-b des durées de conservation) : clé RESTRICT vers le compte (auteur
        // du gel, comme les auteurs des journaux) ; le compte se désactive, ou se supprime une fois ses gels levés.
        prisma.gelConservation.count({ where: { poseParId: id } }),
        // Plans commerciaux (lot (i), I-1a) : plans attribués au compte, et auteur d'un plan, d'une version ou d'une attribution
        // (clés RESTRICT) ; la règle de la rémunération en dépend, le compte se désactive.
        prisma.attributionPlanCommercial.count({ where: { OR: [{ commercialId: id }, { createdById: id }] } }),
        prisma.planCommercial.count({ where: { createdById: id } }),
        prisma.versionPlanCommercial.count({ where: { createdById: id } }),
        // Commercial d'un devis (lot (i), I-1c) : clé RESTRICT ; la commission en dépend, le compte se désactive.
        prisma.devis.count({ where: { commercialId: id } }),
        // Arrêtés des commissions (lot (i), I-2b-1) : auteur d'un arrêté, et relevé figé d'un commercial (clés RESTRICT).
        prisma.arreteCommission.count({ where: { auteurId: id } }),
        prisma.releveCommission.count({ where: { commercialId: id } }),
        // Régularisations des commissions (I-2b-2a) : commercial, auteur ou auteur de l'annulation (clés RESTRICT).
        prisma.regularisationCommission.count({ where: { OR: [{ commercialId: id }, { auteurId: id }, { annuleeParId: id }] } }),
        // Commercial d'un contrat récurrent (lot (i), I-4a) : clé RESTRICT ; la commission en dépend, le compte se désactive.
        prisma.contratRecurrent.count({ where: { commercialId: id } }),
      ]);
      if (achatsCrees + achatsMisAJour + achatsArchives + pointagesCrees + pointagesMisAJour + pointagesArchives + journauxSaisie + journauxComptables + journauxRegles + coutsHeuresCrees + coutsAchatsCrees + coutsHeuresArchives + coutsAchatsArchives + reglements + comptesRendus + signaturesIntervention + signaturesDevis + primesMensuelles + gelsPoses + attributionsPlans + plansCrees + versionsPlansCreees + devisCommercial + arretesPasses + relevesCommission + regularisationsCommission + contratsRecurrentsCommercial > 0) {
        return res.status(409).json({ error: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.' });
      }
      await transactionVerifiee(async (tx) => {
        // État supprimé relu sous verrou, avec son responsable et ses collaborateurs : le journal
        // donne des noms (comme le rattachement), jamais l'identifiant d'un compte qu'un simple
        // administrateur ne doit pas voir, et chaque entrée qui touche un super administrateur
        // lui est fermée.
        // Fiches intervenant d'abord, dans le même ordre que la liaison : la suppression les délie
        // (ON DELETE SET NULL), et le journal le dit. Avant elles, le verrou des retraits.
        await verrouillerRetraitsComptes(tx);
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Intervenant" WHERE "userId" = ${id} FOR UPDATE`);
        await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id} FOR UPDATE`;
        // Relues une fois le compte verrouillé. La liaison de l'API attend le verrou des retraits, que
        // la suppression tient : elle ne relie aucune fiche pendant ce temps. Cette relecture reste la
        // garde contre tout écrivain qui relierait une fiche sans ce verrou : une fiche reliée
        // entre-temps est déliée par la suppression, et doit donc figurer au journal. Elles sont
        // verrouillées sans attendre (NOWAIT), car la cascade ON DELETE SET NULL les modifiera : une
        // fiche reliée entre-temps et tenue par une autre transaction (sa suppression, qui attend ce
        // compte, voire une simple écriture en cours) formerait un interblocage ou une attente
        // inutile (#219). La suppression est alors refusée, à réessayer, comme le changement de type
        // (FICHE_RELIEE). Les fiches verrouillées plus haut ne sont pas concernées : ce verrou est
        // déjà le nôtre.
        const fichesDeliees = await tx.$queryRaw<Array<{ id: string; nom: string }>>(Prisma.sql`SELECT "id", "nom" FROM "Intervenant" WHERE "userId" = ${id} FOR UPDATE NOWAIT`)
          .catch((error: unknown) => { throw estVerrouIndisponible(error) ? Object.assign(new Error('Fiche intervenant reliée entre-temps.'), { code: 'FICHE_RELIEE' }) : error; });
        const supprime = await tx.user.findUnique({
          where: { id },
          select: {
            id: true, name: true, email: true, role: true, estCommercial: true, accesFinance: true, permissions: true, actif: true,
            responsableHierarchique: { select: { name: true, role: true } },
            collaborateurs: { select: { id: true, name: true, email: true, role: true } },
          },
        });
        if (!supprime) throw Object.assign(new Error('Utilisateur introuvable.'), { code: 'P2025' });
        refuserCibleSuperAdminSousVerrou(req, supprime.role);
        if (await estDernierSuperAdminActif(tx, supprime)) throw erreurDernierSuperAdmin();
        // Chantiers nommés au journal (#286), verrouillés avant d'être retirés : ce sont exactement ceux que les mises à jour
        // retirent. Une affectation concurrente au compte attend son verrou par la clé étrangère ; une réattribution
        // concurrente qui le retire d'un chantier est attendue par ce FOR UPDATE, et le chantier, relu, n'est alors plus
        // retenu (une simple lecture le nommerait sans que la suppression le retire).
        const retiresResponsable = await tx.$queryRaw<Array<{ id: string; nom: string }>>(Prisma.sql`SELECT "id", "nom" FROM "Chantier" WHERE "responsableId" = ${id} ORDER BY "id" FOR UPDATE`);
        const retiresCommercial = await tx.$queryRaw<Array<{ id: string; nom: string }>>(Prisma.sql`SELECT "id", "nom" FROM "Chantier" WHERE "commercialId" = ${id} ORDER BY "id" FOR UPDATE`);
        await tx.chantier.updateMany({ where: { responsableId: id }, data: { responsableId: null } });
        await tx.chantier.updateMany({ where: { commercialId: id }, data: { commercialId: null } });
        await tx.user.delete({ where: { id } });
        const effets = [
          ...retiresResponsable.map((chantier) => `retiré du chantier « ${chantier.nom} » (${chantier.id}) comme responsable`),
          ...retiresCommercial.map((chantier) => `retiré du chantier « ${chantier.nom} » (${chantier.id}) comme commercial`),
          ...fichesDeliees.map((fiche) => `fiche intervenant « ${fiche.nom} » (${fiche.id}) déliée`),
        ].filter(Boolean);
        const responsable = supprime.responsableHierarchique;
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'DROITS', type: 'COMPTE', action: 'SUPPRESSION', cibleId: supprime.id, cibleLibelle: libelleCompteJournal(supprime),
          concerneSuperAdmin: isSuperAdminRole(supprime.role) || isSuperAdminRole(responsable?.role),
          avant: { role: supprime.role, estCommercial: supprime.estCommercial, accesFinance: supprime.accesFinance, permissions: supprime.permissions, actif: supprime.actif, responsableHierarchique: responsable?.name ?? null },
          detail: effets.length ? effets.join(' ; ') : null,
        });
        // Les collaborateurs du compte supprimé perdent leur responsable (ON DELETE SET NULL) :
        // chacun le voit dans son propre historique.
        for (const collaborateur of supprime.collaborateurs) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'DROITS', type: 'COMPTE', action: 'RATTACHEMENT', cibleId: collaborateur.id, cibleLibelle: libelleCompteJournal(collaborateur),
            concerneSuperAdmin: isSuperAdminRole(collaborateur.role) || isSuperAdminRole(supprime.role),
            avant: { responsableHierarchique: supprime.name }, apres: { responsableHierarchique: null },
            detail: 'Responsable hiérarchique supprimé.',
          });
        }
      }, ISOLATION_RETRAIT);
      res.json({ success: true });
    } catch (error) {
      if ((error as { code?: string })?.code === 'DERNIER_SUPERADMIN') return res.status(409).json({ error: 'Impossible de révoquer le dernier compte super administrateur.' });
      if ((error as { code?: string })?.code === 'FICHE_RELIEE') return res.status(409).json({ error: 'Ce compte vient d’être relié à une fiche intervenant : réessayez.' });
      if ((error as { code?: string })?.code === 'P2003') return res.status(409).json({ error: 'Suppression impossible : ce compte vient d’être rattaché à des données métier.' });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Utilisateur introuvable.' });
      console.error('Révocation d’un compte impossible :', echecSansDonnees(error));
      res.status(500).json({ error: 'Impossible de révoquer le compte.' });
    }
  });

  app.patch('/api/users/:id/role', requireAuth, requireAdmin, async (req, res) => {
    try {
      const role = req.body?.role;
      if (!ALLOWED_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Rôle invalide' });
      }
      const finContrat = lireFinContratCorps(req.body);
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
      }
      // Refus dans les DEUX sens : un ADMIN ne peut ni rétrograder un superadmin, ni
      // promouvoir qui que ce soit (lui compris) au rang de superadmin.
      if (cibleSuperAdminMasquee(req, target.role)) {
        return res.status(404).json({ error: COMPTE_INTROUVABLE });
      }
      const refus = refuseSuperAdminTarget(req, role) || refuseTypeAdminParDirecteur(req, role);
      if (refus) {
        return res.status(403).json({ error: refus });
      }
      const user = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        // Un autre type peut retirer un super administrateur : verrou des retraits en tête. Puis la
        // fiche intervenant, verrouillée avant le compte, dans le même ordre que la route qui la relie.
        if (!isSuperAdminRole(role)) await verrouillerRetraitsComptes(tx);
        const fiches = await tx.$queryRaw<Array<{ id: string; nom: string }>>(Prisma.sql`SELECT "id", "nom" FROM "Intervenant" WHERE "userId" = ${target.id} FOR UPDATE`);
        const avant = await lireCompteVerrouille(tx, target.id);
        if (!avant) throw Object.assign(new Error('Utilisateur introuvable.'), { code: 'P2025' });
        refuserCibleSuperAdminSousVerrou(req, avant.role);
        if (!isSuperAdminRole(role) && (await estDernierSuperAdminActif(tx, avant))) throw erreurDernierSuperAdmin();
        const change = await tx.user.update({
        where: { id: target.id },
        // "estCommercial" n'a de sens que pour un ADMIN/SUPERADMIN : on le retire si le
        // compte quitte ces rôles, pour ne pas laisser un état orphelin qui réapparaîtrait
        // s'il y revenait plus tard sans qu'on l'ait explicitement redemandé.
        // accesFinance n'est PAS touché : il ne dépend pas du rôle, un conducteur comme un
        // commercial peut le conserver en changeant de fonction. Pour un technicien, il reste
        // enregistré mais sans effet (cf. DROITS_INTERDITS_TECHNICIEN, peutVoirFinance), comme ses
        // droits individuels : il retrouve son effet si le compte reprend un autre type.
        data: peutEtreAussiCommercial(role) ? { role } : { role, estCommercial: false },
        select: SELECTION_COMPTE,
        });
        const trace: { detail?: string } = {};
        const apres = await appliquerFinContrat(tx, req as AuthRequest, avant, change, finContrat, SELECTION_COMPTE, trace);
        await journaliserDroitsCompte(tx, req, 'TYPE_COMPTE', pourJournal(avant), pourJournal(apres), ['role', 'estCommercial', 'dateFinContrat'], trace.detail);
        await annulerAttributionsSiPlusCommercial(tx, req as AuthRequest, apres, 'le compte a quitté les commerciaux (changement de type)', isSuperAdminRole(avant.role));
        await delierFicheSiPlusTechnicien(tx, req as AuthRequest, avant, apres.role, fiches);
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(pourJournal(user));
    } catch (error) {
      if (error instanceof RefusPlanCommercial || error instanceof RefusFinContrat) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string })?.code === 'DERNIER_SUPERADMIN') return res.status(409).json({ error: 'Impossible de retirer le rôle du dernier compte super administrateur.' });
      if ((error as { code?: string })?.code === 'FICHE_RELIEE') return res.status(409).json({ error: 'Ce compte vient d’être relié à une fiche intervenant : réessayez.' });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Utilisateur introuvable.' });
      res.status(500).json({ error: 'Impossible de modifier le type de compte.' });
    }
  });

  // Rattachement hiérarchique d'un compte. C'est une décision d'accès : il ouvre au responsable
  // choisi, et à toute la chaîne au-dessus de lui, la lecture des chantiers de ce compte et,
  // si la société le laisse (Parametres.rentabiliteHierarchie), leur rentabilité. Réservé aux
  // administrateurs, il est contrôlé ici : ni soi-même, ni un compte désactivé, ni une boucle
  // (le responsable choisi relevant déjà de ce compte). Les rattachements sont sérialisés par
  // un verrou, pour que deux modifications simultanées ne puissent pas former une boucle.
  app.patch('/api/users/:id/responsable-hierarchique', requireAuth, requireAdmin, async (req, res) => {
    try {
      const demandeurSuper = isSuperAdminRole((req as AuthRequest).user?.role);
      const brut = req.body?.responsableHierarchiqueId;
      if (brut !== null && brut !== '' && typeof brut !== 'string') {
        return res.status(400).json({ error: 'Responsable hiérarchique invalide.' });
      }
      const responsableId = brut ? String(brut) : null;
      const resultat = await transactionVerifiee(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(814090)::text AS verrou`;
        // Puis le verrou des retraits : ni le compte ni l'un de ses responsables ne peut être supprimé,
        // désactivé ou rétrogradé pendant ce rattachement, et la cascade d'une suppression sur ses
        // collaborateurs n'attend jamais un compte que le rattachement tiendrait. Le compte, le
        // responsable choisi et l'ancien sont ensuite verrouillés par identifiant croissant (une
        // promotion attend ce verrou de ligne) : les types lus pour le garde et pour le journal sont
        // ceux du moment de l'écriture (#215). Plus aucun verrou n'est demandé ensuite.
        await verrouillerRetraitsComptes(tx);
        const actuel = await tx.user.findFirst({ where: compteGere(paramId(req)), select: { responsableHierarchiqueId: true, role: true } });
        if (!actuel) return { statut: 404, erreur: 'Utilisateur introuvable.' };
        // Un compte super administrateur répond comme un compte absent, et au même moment : avant tout verrou de ligne, pour que
        // la durée de traitement ne le distingue pas d'un identifiant inexistant (audit de #727). Le garde est refait plus bas,
        // sur le compte relu sous son verrou (#215).
        if (cibleSuperAdminMasquee(req, actuel.role)) return { statut: 404, erreur: COMPTE_INTROUVABLE };
        const verrouilles = [...new Set([paramId(req), responsableId, actuel.responsableHierarchiqueId].filter((v): v is string => !!v))].sort();
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" IN (${Prisma.join(verrouilles)}) ORDER BY "id" FOR UPDATE`);
        const target = await tx.user.findFirst({
          where: compteGere(paramId(req)),
          select: { id: true, name: true, email: true, role: true, responsableHierarchique: { select: { id: true, name: true, role: true } } },
        });
        if (!target) return { statut: 404, erreur: 'Utilisateur introuvable.' };
        if (cibleSuperAdminMasquee(req, target.role)) return { statut: 404, erreur: COMPTE_INTROUVABLE };
        let responsable: { name: string; role: string; actif: boolean } | null = null;
        if (responsableId) {
          if (responsableId === target.id) return { statut: 400, erreur: 'Un compte ne peut pas être son propre responsable hiérarchique.' };
          responsable = await tx.user.findUnique({ where: { id: responsableId }, select: { name: true, role: true, actif: true } });
          // Un super administrateur n'existe pas pour un simple administrateur : même réponse
          // qu'un compte absent.
          if (!responsable || !responsable.actif || (!demandeurSuper && isSuperAdminRole(responsable.role))) {
            return { statut: 400, erreur: 'Responsable hiérarchique introuvable ou désactivé.' };
          }
          if ((await brancheHierarchique(target.id, tx)).includes(responsableId)) {
            return { statut: 400, erreur: 'Rattachement refusé : le responsable choisi relève déjà de ce compte, cela formerait une boucle.' };
          }
        }
        const user = await tx.user.update({
          where: { id: target.id },
          data: { responsableHierarchiqueId: responsableId },
          select: { id: true, name: true, responsableHierarchique: { select: { id: true, name: true } } },
        });
        const ancien = target.responsableHierarchique;
        if ((ancien?.id ?? null) !== responsableId) {
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'DROITS', type: 'COMPTE', action: 'RATTACHEMENT', cibleId: target.id, cibleLibelle: libelleCompteJournal(target),
            concerneSuperAdmin: isSuperAdminRole(target.role) || isSuperAdminRole(ancien?.role) || (responsableId ? isSuperAdminRole(responsable?.role) : false),
            avant: { responsableHierarchique: ancien?.name ?? null }, apres: { responsableHierarchique: user.responsableHierarchique?.name ?? null },
          });
        }
        return { statut: 200, user };
      }, ISOLATION_RETRAIT);
      if (resultat.statut !== 200) return res.status(resultat.statut).json({ error: resultat.erreur });
      res.json(resultat.user);
    } catch (error) {
      res.status(500).json({ error: 'Impossible de modifier le responsable hiérarchique.' });
    }
  });

  // Bascule "estCommercial" sur un compte ADMIN : il apparaît alors, en plus de ses droits
  // d'administration intacts, comme un choix possible de commercial rattaché à un chantier
  // et dans les statistiques/marges de "Mes commerciaux" (cf. isCommercialLike). Réservé aux
  // ADMIN : un COMMERCIAL est déjà commercial, un conducteur n'a pas vocation à y apparaître.
  app.patch('/api/users/:id/est-commercial', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Drapeau obligatoire, en booléen strict (#587), avant toute lecture en base (choix par défaut, à confirmer).
      const lu = booleenStrict(req.body, 'estCommercial', { obligatoire: true });
      if (!lu.ok) return res.status(400).json({ error: lu.erreur });
      const estCommercial = lu.valeur === true;
      const finContrat = lireFinContratCorps(req.body);
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
      }
      if (!peutEtreAussiCommercial(target.role)) {
        return res.status(400).json({ error: 'Seul un compte Administrateur peut être marqué "aussi commercial".' });
      }
      if (cibleSuperAdminMasquee(req, target.role)) {
        return res.status(404).json({ error: COMPTE_INTROUVABLE });
      }
      const user = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        const avant = await lireCompteVerrouille(tx, target.id);
        if (!avant) throw Object.assign(new Error('Utilisateur introuvable.'), { code: 'P2025' });
        refuserCibleSuperAdminSousVerrou(req, avant.role);
        // Même relecture pour le type : un compte qui a quitté l'administration entre-temps ne
        // reçoit pas un « aussi commercial » orphelin (le changement de type le retire).
        if (!peutEtreAussiCommercial(avant.role)) throw Object.assign(new Error('Seul un compte Administrateur peut être marqué "aussi commercial".'), { code: 'TYPE_CHANGE' });
        const change = await tx.user.update({
          where: { id: target.id },
          data: { estCommercial },
          select: SELECTION_COMPTE,
        });
        const trace: { detail?: string } = {};
        const apres = await appliquerFinContrat(tx, req as AuthRequest, avant, change, finContrat, SELECTION_COMPTE, trace);
        await journaliserDroitsCompte(tx, req, 'AUSSI_COMMERCIAL', pourJournal(avant), pourJournal(apres), ['estCommercial', 'dateFinContrat'], trace.detail);
        await annulerAttributionsSiPlusCommercial(tx, req as AuthRequest, apres, 'le compte n’est plus « aussi commercial »');
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(pourJournal(user));
    } catch (error) {
      if (error instanceof RefusPlanCommercial || error instanceof RefusFinContrat) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string })?.code === 'TYPE_CHANGE') return res.status(400).json({ error: (error as Error).message });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Utilisateur introuvable.' });
      res.status(500).json({ error: 'Impossible de modifier la case Commercial.' });
    }
  });

  // Permissions individuelles : complètent le type de compte sans retirer ses droits par
  // défaut. Seul un superadministrateur peut les accorder ou les retirer.
  app.put('/api/users/:id/permissions', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) return void res.status(404).json({ error: 'Utilisateur introuvable.' });
      const rawPermissions: unknown[] | null = Array.isArray(req.body?.permissions) ? req.body.permissions : null;
      const permissions: string[] | null = rawPermissions ? [...new Set(rawPermissions.map((permission) => String(permission)))] : null;
      if (!permissions || permissions.some((permission) => !(API_SCOPES as readonly string[]).includes(permission))) {
        return void res.status(400).json({ error: 'Liste de permissions invalide.' });
      }
      // Un technicien n'en reçoit aucun nouveau ; ceux enregistrés avant (règle, changement de
      // type) restent sans effet et peuvent être conservés ou retirés. L'accès financier, lui, ne
      // peut qu'être retiré : sa route refuse toute valeur vraie pour un technicien.
      const interdites = target.role === ROLE_TECHNICIEN
        ? permissions.filter((permission) => DROITS_INTERDITS_TECHNICIEN.includes(permission) && !target.permissions.includes(permission))
        : [];
      if (interdites.length) {
        return void res.status(400).json({ error: `Ces droits ne s’accordent pas à un compte technicien : ${interdites.join(', ')}.` });
      }
      // État « avant » relu sous verrou, en READ COMMITTED explicite : celui du moment (ISOLATION_RETRAIT).
      const user = await transactionVerifiee(async (tx) => {
        const avant = await lireCompteVerrouille(tx, target.id);
        const apres = await tx.user.update({ where: { id: target.id }, data: { permissions }, select: { id: true, name: true, email: true, role: true, permissions: true } });
        await journaliserDroitsCompte(tx, req, 'PERMISSIONS', avant, apres, ['permissions']);
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(user);
    } catch { res.status(500).json({ error: 'Impossible de modifier les permissions individuelles.' }); }
  });

  // Bascule l'accès au Suivi financier d'un compte, quel que soit son rôle. RÉSERVÉ AU
  // SUPERADMIN : ces données (encaissements, impayés, montants clients) relèvent de la
  // direction, et un administrateur qui pourrait cocher la case se l'attribuerait à
  // lui-même. Un superadmin y accède de toute façon sans cette autorisation.
  app.patch('/api/users/:id/acces-finance', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      // Drapeau obligatoire, en booléen strict (#587), avant toute lecture en base (choix par défaut, à confirmer).
      const lu = booleenStrict(req.body, 'accesFinance', { obligatoire: true });
      if (!lu.ok) return res.status(400).json({ error: lu.erreur });
      const accesFinance = lu.valeur === true;
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
      }
      if (accesFinance && target.role === ROLE_TECHNICIEN) {
        return res.status(400).json({ error: 'L’accès financier ne s’accorde pas à un compte technicien.' });
      }
      // État « avant » relu sous verrou, en READ COMMITTED explicite : celui du moment (ISOLATION_RETRAIT).
      const user = await transactionVerifiee(async (tx) => {
        const avant = await lireCompteVerrouille(tx, target.id);
        const apres = await tx.user.update({
          where: { id: target.id },
          data: { accesFinance },
          select: { id: true, name: true, email: true, role: true, estCommercial: true, accesFinance: true, permissions: true, actif: true },
        });
        await journaliserDroitsCompte(tx, req, 'ACCES_FINANCE', avant, apres, ['accesFinance']);
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(user);
    } catch (error) {
      res.status(500).json({ error: "Impossible de modifier l'accès au suivi financier." });
    }
  });

  // Active ou désactive un compte. Une désactivation vaut départ de l'entreprise : la
  // connexion est refusée (locale comme SSO), les jetons en cours cessent d'être acceptés et
  // le compte disparaît des listes d'attribution (conducteur responsable, commercial
  // rattaché). Elle NE DÉTACHE RIEN : les chantiers qu'il a suivis ou vendus lui restent
  // rattachés et son historique d'heures est intact — c'est toute la différence avec la
  // suppression du compte. L'opération est réversible d'un clic.
  // Date de fin du contrat d'un commercial (lot (i), I-2a-1 ; Q-I-16) : modifiée par le seul super administrateur, pour un compte
  // désactivé ou sorti des commerciaux, jamais la sienne (finContrat.ts) ; journalisée avec le compte.
  app.patch('/api/users/:id/fin-contrat', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      const saisie = lireFinContratCorps(req.body);
      if (saisie === undefined) return res.status(400).json({ error: 'La date de fin du contrat (dateFinContrat) est attendue, ou vide pour la retirer.' });
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });
      const user = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        const avant = await lireCompteVerrouille(tx, target.id);
        if (!avant) throw Object.assign(new Error('Utilisateur introuvable.'), { code: 'P2025' });
        const apres = await modifierFinContrat(tx, req as AuthRequest, avant, saisie, SELECTION_COMPTE);
        await journaliserDroitsCompte(tx, req, 'FIN_CONTRAT', pourJournal(avant), pourJournal(apres), ['dateFinContrat']);
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(pourJournal(user));
    } catch (error) {
      if (error instanceof RefusFinContrat) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Utilisateur introuvable.' });
      res.status(500).json({ error: 'Impossible de modifier la date de fin du contrat.' });
    }
  });

  app.patch('/api/users/:id/actif', requireAuth, requireAdmin, async (req, res) => {
    try {
      // Drapeau obligatoire, en booléen strict (#587), avant toute lecture en base (choix par défaut, à confirmer) :
      // un corps vide ne désactive plus le compte, et « false » ne le réactive plus.
      const lu = booleenStrict(req.body, 'actif', { obligatoire: true });
      if (!lu.ok) return res.status(400).json({ error: lu.erreur });
      const actif = lu.valeur === true;
      const finContrat = lireFinContratCorps(req.body);
      const authUser = (req as AuthRequest).user!;
      const target = await prisma.user.findFirst({ where: compteGere(paramId(req)) });
      if (!target) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
      }
      if (cibleSuperAdminMasquee(req, target.role)) {
        return res.status(404).json({ error: COMPTE_INTROUVABLE });
      }
      // On ne se désactive pas soi-même (on se verrouillerait dehors), et on ne désactive pas
      // le dernier superadmin actif : plus personne ne piloterait les modules ni les comptes.
      if (!actif && target.id === authUser.id) {
        return res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte.' });
      }
      const user = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        if (!actif) await verrouillerRetraitsComptes(tx);
        const avant = await lireCompteVerrouille(tx, target.id);
        if (!avant) throw Object.assign(new Error('Utilisateur introuvable.'), { code: 'P2025' });
        refuserCibleSuperAdminSousVerrou(req, avant.role);
        if (!actif && (await estDernierSuperAdminActif(tx, avant))) throw erreurDernierSuperAdmin();
        const change = await tx.user.update({
          where: { id: target.id },
          data: { actif },
          select: SELECTION_COMPTE,
        });
        const trace: { detail?: string } = {};
        const apres = await appliquerFinContrat(tx, req as AuthRequest, avant, change, finContrat, SELECTION_COMPTE, trace);
        await journaliserDroitsCompte(tx, req, actif ? 'ACTIVATION' : 'DESACTIVATION', pourJournal(avant), pourJournal(apres), ['actif', 'dateFinContrat'], trace.detail);
        await annulerAttributionsSiPlusCommercial(tx, req as AuthRequest, apres, 'compte désactivé');
        return apres;
      }, ISOLATION_RETRAIT);
      res.json(pourJournal(user));
    } catch (error) {
      if (error instanceof RefusPlanCommercial || error instanceof RefusFinContrat) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string })?.code === 'DERNIER_SUPERADMIN') return res.status(400).json({ error: "Ce compte est le dernier super administrateur : il ne peut pas être désactivé." });
      if ((error as { code?: string })?.code === 'P2025') return res.status(404).json({ error: 'Utilisateur introuvable.' });
      res.status(500).json({ error: "Impossible de modifier l'activation du compte." });
    }
  });
}
