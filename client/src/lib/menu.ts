// Menu principal, regroupé par thème. Fonction pure : elle reçoit le compte et l'état des
// modules, et rend les seules entrées visibles. Les règles sont celles de l'ancien menu à
// plat, cohérentes avec les routes (App.tsx) ; le serveur refuse de toute façon ce que le
// menu n'affiche pas. Comme avant, un compte sans rôle connu est traité en conducteur
// (User.role est obligatoire en base : seul un stockage local altéré y conduit).
import type { LucideIcon } from 'lucide-react';
import {
  Activity, Award, BookOpen, Briefcase, Building2, CalendarCheck, CalendarDays, CalendarRange, CheckCircle2, Clock, FileText, FolderOpen,
  HandCoins, KeyRound, Landmark, LayoutDashboard, Percent, PieChart, Receipt, Repeat, ScrollText, Settings, ShoppingCart, TrendingUp, Wallet, Wrench,
} from 'lucide-react';
import {
  gereLesContrats, gereLesContratsRecurrents, gereLesFactures, isAdminRole, isSuperAdminRole, peutAccederAuxDevis, peutConsulterAnnuaire, peutConsulterPlanning, peutOuvrirAdministration, peutVoirInterventions,
  peutVoirStatistiques, peutVoirTravaux, roleDuCompte, ROLE_COMMERCIAL, ROLE_TECHNICIEN, type CurrentUser,
} from './droits';

export interface EntreeMenu {
  to: string;
  libelle: string;
  icone: LucideIcon;
  /** Actif uniquement sur ce chemin exact (sinon aussi sur ses sous-pages). */
  exact?: boolean;
}

export interface SectionMenu {
  /** Absent pour la première section (accueil). */
  titre?: string;
  entrees: EntreeMenu[];
}

export function sectionsMenu(user: CurrentUser | null | undefined, planningActif: boolean): SectionMenu[] {
  // Sans compte connu, aucun rôle : le menu ne reprend plus celui d'un conducteur (#206).
  const role = roleDuCompte(user);
  const isCommercial = role === ROLE_COMMERCIAL;
  const isAdmin = isAdminRole(role);
  // Écrans Travaux : même liste que les routes /achats et /heures (ROLES_TRAVAUX, cf. peutVoirTravaux).
  const travauxVisibles = peutVoirTravaux(role);

  const sections: { titre?: string; entrees: (EntreeMenu & { visible: boolean })[] }[] = [
    { entrees: [
      // L'accueil du technicien est « Ma journée » (lot pilote 3b-4).
      { to: '/', libelle: role === ROLE_TECHNICIEN ? 'Ma journée' : 'Tableau de bord', icone: role === ROLE_TECHNICIEN ? CalendarCheck : LayoutDashboard, exact: true, visible: true },
    ] },
    { titre: 'Chantiers', entrees: [
      { to: '/chantiers', libelle: 'Liste des chantiers', icone: FolderOpen, exact: true, visible: true },
      { to: '/devis', libelle: 'Devis', icone: FileText, visible: peutAccederAuxDevis(user) },
      // Planning : masqué pour tous (administrateurs compris) quand un superadmin a
      // désactivé le module ; jamais proposé aux commerciaux, ni, depuis #179, au directeur
      // commercial, à l'assistante commerciale et au comptable. Le directeur, qui a les droits de
      // l'administration, le consulte comme elle.
      { to: '/planning', libelle: 'Planning', icone: CalendarDays, visible: peutConsulterPlanning(role) && planningActif },
      { to: '/achats', libelle: 'Journal des achats', icone: ShoppingCart, visible: travauxVisibles },
      { to: '/heures', libelle: 'Journal des heures', icone: Clock, visible: travauxVisibles },
    ] },
    { titre: 'Interventions', entrees: [
      { to: '/interventions', libelle: 'Interventions SAV', icone: Wrench, visible: peutVoirInterventions(role) },
      // Contrats de maintenance : l'administration et l'assistante technique (même liste que la route,
      // ROLES_CONTRATS ; cf. gereLesContrats).
      { to: '/contrats-maintenance', libelle: 'Contrats de maintenance', icone: Repeat, visible: gereLesContrats(role) },
      // Contrats récurrents (lot (k), K-1a-3) : l'administration et l'assistante technique (même liste que les routes,
      // ROLES_CONTRATS_RECURRENTS ; cf. gereLesContratsRecurrents). Pas encore de module activable (NK-26, ouverte).
      { to: '/contrats-recurrents', libelle: 'Contrats récurrents', icone: CalendarRange, visible: gereLesContratsRecurrents(role) },
    ] },
    { titre: 'Facturation', entrees: [
      { to: '/prete-a-facturer', libelle: 'Prêt à facturer', icone: CheckCircle2, visible: isAdmin },
      // Factures : l'administration et l'assistante technique (même liste que la route, ROLES_FACTURES ;
      // cf. gereLesFactures) ; les autres entrées de la facturation restent à l'administration.
      { to: '/factures', libelle: 'Factures', icone: Receipt, visible: gereLesFactures(role) },
      { to: '/reglements', libelle: 'Règlements', icone: HandCoins, visible: isAdmin },
      { to: '/mentions-legales', libelle: 'Mentions & CGV', icone: ScrollText, visible: isAdmin },
      { to: '/comptabilite', libelle: 'Plan comptable', icone: Landmark, visible: isAdmin },
      // Cas de TVA à 0 % et codes d'unité (lot FE-2b-2) : l'administration, comme la route (ROLES_ADMIN) et ses routes d'API.
      { to: '/tva-zero-et-unites', libelle: 'TVA à 0 % et unités', icone: Percent, visible: isAdmin },
    ] },
    { titre: 'Pilotage', entrees: [
      { to: '/statistiques', libelle: 'Statistiques', icone: PieChart, visible: peutVoirStatistiques(user) },
      { to: '/resultat-commercial', libelle: 'Résultat commercial', icone: TrendingUp, visible: isCommercial },
      { to: '/performances', libelle: 'Performances', icone: Activity, visible: isAdmin },
      { to: '/commerciaux', libelle: 'Mes commerciaux', icone: Award, visible: isAdmin },
      // Relevés et arrêté des commissions (lot (i), I-3a) : l'administration, comme la route et GET /api/commissions.
      { to: '/commissions', libelle: 'Commissions', icone: Wallet, visible: isAdmin },
    ] },
    { titre: 'Référentiels', entrees: [
      { to: '/clients', libelle: 'Clients', icone: Building2, visible: peutConsulterAnnuaire(user) },
      { to: '/catalogue', libelle: 'Catalogue', icone: BookOpen, visible: isAdmin },
    ] },
    { titre: 'Réglages', entrees: [
      // Administration : complète pour les administrateurs, directeur compris, réduite aux
      // référentiels Fournisseurs et Catégories pour les autres comptes qui l'ouvrent, dont le conducteur
      // de travaux, et, pour l'assistante technique, à ces référentiels et à l'ouverture d'un chantier
      // (cf. Admin.tsx et peutOuvrirAdministration) ;
      // ni commercial, qui ne paramètre rien, ni technicien (lot pilote 3), ni directeur
      // commercial, assistante commerciale ou comptable (#179).
      { to: '/admin', libelle: 'Administration', icone: Settings, visible: peutOuvrirAdministration(role) },
      { to: '/societe', libelle: 'Société', icone: Briefcase, visible: isAdmin },
      { to: '/administration/api', libelle: 'API d’intégration', icone: KeyRound, visible: isSuperAdminRole(role) },
    ] },
  ];

  return sections
    .map(({ titre, entrees }) => ({
      ...(titre ? { titre } : {}),
      entrees: entrees.filter((e) => e.visible).map(({ visible: _visible, ...entree }) => entree),
    }))
    .filter((section) => section.entrees.length > 0);
}
