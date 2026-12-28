import type { JSX } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import Dashboard from './pages/Dashboard';
import ChantierDetail from './pages/ChantierDetail';
import Login from './pages/Login';
import Achats from './pages/Achats';
import Heures from './pages/Heures';
import Admin from './pages/Admin';
import Statistiques from './pages/Statistiques';
import ListeChantiers from './pages/ListeChantiers';
import AccesRefuse from './pages/AccesRefuse';
import AuthCallbackMsal from './pages/AuthCallbackMsal';
import ResultatCommercial from './pages/ResultatCommercial';
import Performances from './pages/Performances';
import MesCommerciaux from './pages/MesCommerciaux';
import Commissions from './pages/Commissions';
import Planning from './pages/Planning';
import PlanningPublic from './pages/PlanningPublic';
import Astreintes from './pages/Astreintes';
import Clients from './pages/Clients';
import ClientDetail from './pages/ClientDetail';
import ApiKeys from './pages/ApiKeys';
import Societe from './pages/Societe';
import Catalogue from './pages/Catalogue';
import Secours from './pages/Secours';
import Devis from './pages/Devis';
import Interventions from './pages/Interventions';
import MaJournee from './pages/MaJournee';
import ContratsMaintenance from './pages/ContratsMaintenance';
import ContratsRecurrents from './pages/ContratsRecurrents';
import ContratRecurrentDetail from './pages/ContratRecurrentDetail';
import AugmentationsAbonnements from './pages/AugmentationsAbonnements';
import ReconductionsAInformer from './pages/ReconductionsAInformer';
import Factures from './pages/Factures';
import Reglements from './pages/Reglements';
import Comptabilite from './pages/Comptabilite';
import TvaZeroEtUnites from './pages/TvaZeroEtUnites';
import MentionsLegales from './pages/MentionsLegales';
import PreteAFacturer from './pages/PreteAFacturer';
import { ErrorBoundary } from './ErrorBoundary';
import { useCurrentUser, peutAccederAuxDevis, peutConsulterPlanning, peutOuvrirAdministration, ROLES_ANNUAIRE, ROLES_CONTRATS, ROLES_CONTRATS_RECURRENTS, ROLES_FACTURES, ROLES_INTERVENTIONS, ROLES_TRAVAUX, ROLE_COMMERCIAL, ROLE_CONDUCTEUR, ROLE_RESPONSABLE, ROLE_SUPERADMIN, ROLE_TECHNICIEN, TYPES_ADMINISTRATION } from './roles';
import { useModules } from './modules';
import { CompanyTimezoneProvider } from './companyTimezone';

// Rôles autorisés sur les écrans d'administration : les types qui ont les droits de
// l'administration (TYPES_ADMINISTRATION : ADMIN, SUPERADMIN et DIRECTEUR), même liste que
// isAdminRole et que le serveur. Les autres listes partent d'elle, sans citer ces types un à un.
const ROLES_ADMIN = [...TYPES_ADMINISTRATION];
// Même règle que peutVoirStatistiques (menu) : l'administration, le responsable et le conducteur.
const ROLES_STATISTIQUES = [...TYPES_ADMINISTRATION, ROLE_RESPONSABLE, ROLE_CONDUCTEUR];

const PrivateRoute = ({ children, requiredRoles, planning, administration }: { children: JSX.Element, requiredRoles?: string[], planning?: boolean, administration?: boolean }) => {
  const token = localStorage.getItem('token');
  const userStr = localStorage.getItem('user');
  // Compte relu auprès du serveur au chargement de l'application (le cadre n'est pas remonté
  // à chaque changement d'écran) : une promotion, une rétrogradation ou un accès accordé
  // depuis la connexion se répercute sur les menus et les écrans accessibles au prochain
  // chargement, sans obliger à se reconnecter.
  const utilisateur = useCurrentUser();
  const role = utilisateur?.role || '';

  if (!token || !userStr) {
    return <Navigate to="/login" />;
  }

  if (requiredRoles && !requiredRoles.includes(role)) {
    return <Navigate to="/" />; // Redirect to dashboard if not authorized
  }
  // Planning : même règle que son entrée de menu (cf. peutConsulterPlanning).
  if (planning && !peutConsulterPlanning(role)) {
    return <Navigate to="/" />;
  }
  // Administration : même règle que son entrée de menu (cf. peutOuvrirAdministration).
  if (administration && !peutOuvrirAdministration(role)) {
    return <Navigate to="/" />;
  }

  return (
    <CompanyTimezoneProvider>
      <AppLayout>{children}</AppLayout>
    </CompanyTimezoneProvider>
  );
};

// Module Planning désactivé par le superadmin : la page n'est plus atteignable, même en
// tapant l'URL. Le serveur refuse de toute façon les appels /api/planning/* (403).
const PlanningRoute = () => {
  const { planningActif } = useModules();
  return planningActif ? <Planning /> : <Navigate to="/" replace />;
};

// Tableau des astreintes (lot J-2b) : module Planning et module Astreintes actifs pour le compte ; sinon retour au planning.
const AstreintesRoute = () => {
  const { planningActif, astreintesActives } = useModules();
  return planningActif && astreintesActives ? <Astreintes /> : <Navigate to="/planning" replace />;
};

const RouteDevis = () => {
  const utilisateur = useCurrentUser();
  return peutAccederAuxDevis(utilisateur) ? <Devis /> : <Navigate to="/" replace />;
};

// L'accueil du technicien est « Ma journée » (lot pilote 3b-4, choix par défaut de #253, à confirmer) ;
// les autres comptes gardent le tableau de bord.
const RouteAccueil = () => {
  const utilisateur = useCurrentUser();
  return utilisateur?.role === ROLE_TECHNICIEN ? <MaJournee /> : <Dashboard />;
};

// Fiche d'une intervention : l'écran Interventions, réduit à elle seule.
const RouteFicheIntervention = () => {
  const { id } = useParams<{ id: string }>();
  return <Interventions key={id} interventionId={id} />;
};

// Identité de la société : consultable par un administrateur, modifiable par le seul
// super administrateur — c'est aussi ce qu'applique le serveur (PUT /api/company).
const RouteSociete = () => {
  const utilisateur = useCurrentUser();
  return <Societe modifiable={utilisateur?.role === ROLE_SUPERADMIN} />;
};

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <Routes>
        <Route path="/login" element={<Login />} />
        {/* Accès de secours : volontairement hors de toute session, puisqu'il sert
            précisément quand plus aucune connexion Microsoft n'est possible. */}
        <Route path="/secours" element={<Secours />} />
        <Route path="/acces-refuse" element={<AccesRefuse />} />
        <Route path="/auth/callback" element={<AuthCallbackMsal />} />
        {/* Lien de partage public (sans authentification, cf. module Planning) : hors
            PrivateRoute, aucune sidebar/topbar — page autonome pensée pour un technicien
            sans compte, sur son téléphone. */}
        <Route path="/planning/public/:token" element={<PlanningPublic />} />
        
        <Route path="/" element={
          <PrivateRoute>
            <RouteAccueil />
          </PrivateRoute>
        } />

        <Route path="/chantiers/:id" element={
          <PrivateRoute>
            <ChantierDetail />
          </PrivateRoute>
        } />

        <Route path="/chantiers" element={
          <PrivateRoute>
            <ListeChantiers />
          </PrivateRoute>
        } />

        <Route path="/devis" element={
          <PrivateRoute>
            <RouteDevis />
          </PrivateRoute>
        } />
        <Route path="/interventions" element={
          <PrivateRoute requiredRoles={ROLES_INTERVENTIONS}>
            <Interventions />
          </PrivateRoute>
        } />
        <Route path="/interventions/:id" element={
          <PrivateRoute requiredRoles={ROLES_INTERVENTIONS}>
            <RouteFicheIntervention />
          </PrivateRoute>
        } />
        {/* Contrats de maintenance : l'administration et l'assistante technique (ROLES_CONTRATS, même liste
            que le menu ; cf. gereLesContrats). */}
        <Route path="/contrats-maintenance" element={
          <PrivateRoute requiredRoles={ROLES_CONTRATS}>
            <ContratsMaintenance />
          </PrivateRoute>
        } />
        {/* Contrats récurrents (lot (k), K-1a-3) : l'administration et l'assistante technique
            (ROLES_CONTRATS_RECURRENTS, même liste que le menu ; cf. gereLesContratsRecurrents). */}
        <Route path="/contrats-recurrents" element={
          <PrivateRoute requiredRoles={ROLES_CONTRATS_RECURRENTS}>
            <ContratsRecurrents />
          </PrivateRoute>
        } />
        {/* Augmentations annuelles à venir des abonnements (K-4b) : mêmes comptes que le registre. */}
        <Route path="/contrats-recurrents/augmentations" element={
          <PrivateRoute requiredRoles={ROLES_CONTRATS_RECURRENTS}>
            <AugmentationsAbonnements />
          </PrivateRoute>
        } />
        {/* Reconductions à informer (K-3b-2, L215-1) : mêmes comptes que le registre. */}
        <Route path="/contrats-recurrents/reconductions" element={
          <PrivateRoute requiredRoles={ROLES_CONTRATS_RECURRENTS}>
            <ReconductionsAInformer />
          </PrivateRoute>
        } />
        <Route path="/contrats-recurrents/:id" element={
          <PrivateRoute requiredRoles={ROLES_CONTRATS_RECURRENTS}>
            <ContratRecurrentDetail />
          </PrivateRoute>
        } />
        {/* Factures : l'administration et l'assistante technique (ROLES_FACTURES, même liste que le menu ;
            cf. gereLesFactures). */}
        <Route path="/factures" element={
          <PrivateRoute requiredRoles={ROLES_FACTURES}>
            <Factures />
          </PrivateRoute>
        } />
        <Route path="/reglements" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <Reglements />
          </PrivateRoute>
        } />
        <Route path="/prete-a-facturer" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <PreteAFacturer />
          </PrivateRoute>
        } />
        <Route path="/mentions-legales" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <MentionsLegales />
          </PrivateRoute>
        } />
        <Route path="/comptabilite" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <Comptabilite />
          </PrivateRoute>
        } />
        <Route path="/tva-zero-et-unites" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <TvaZeroEtUnites />
          </PrivateRoute>
        } />
        <Route path="/clients" element={
          <PrivateRoute requiredRoles={ROLES_ANNUAIRE}>
            <Clients />
          </PrivateRoute>
        } />
        <Route path="/clients/:id" element={
          <PrivateRoute requiredRoles={ROLES_ANNUAIRE}>
            <ClientDetail />
          </PrivateRoute>
        } />
        <Route path="/societe" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <RouteSociete />
          </PrivateRoute>
        } />
        <Route path="/catalogue" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <Catalogue />
          </PrivateRoute>
        } />
        <Route path="/administration/api" element={
          <PrivateRoute requiredRoles={[ROLE_SUPERADMIN]}>
            <ApiKeys />
          </PrivateRoute>
        } />
        
        <Route path="/achats" element={
          <PrivateRoute requiredRoles={ROLES_TRAVAUX}>
            <Achats />
          </PrivateRoute>
        } />

        <Route path="/heures" element={
          <PrivateRoute requiredRoles={ROLES_TRAVAUX}>
            <Heures />
          </PrivateRoute>
        } />

        <Route path="/planning" element={
          <PrivateRoute planning>
            <PlanningRoute />
          </PrivateRoute>
        } />
        <Route path="/planning/astreintes" element={
          <PrivateRoute planning>
            <AstreintesRoute />
          </PrivateRoute>
        } />

        {/* Administration : accessible aussi aux conducteurs de travaux, qui n'y voient
            que les référentiels Fournisseurs et Catégories (cf. pages/Admin.tsx). */}
        <Route path="/admin" element={
          <PrivateRoute administration>
            <Admin />
          </PrivateRoute>
        } />

        <Route path="/performances" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <Performances />
          </PrivateRoute>
        } />

        <Route path="/commerciaux" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <MesCommerciaux />
          </PrivateRoute>
        } />

        {/* Commissions (lot (i), I-3a) : l'administration, comme GET /api/commissions (règle 10 du cadrage du lot). */}
        <Route path="/commissions" element={
          <PrivateRoute requiredRoles={ROLES_ADMIN}>
            <Commissions />
          </PrivateRoute>
        } />

        <Route path="/statistiques" element={
          <PrivateRoute requiredRoles={ROLES_STATISTIQUES}>
            <Statistiques />
          </PrivateRoute>
        } />

        <Route path="/resultat-commercial" element={
          <PrivateRoute requiredRoles={[ROLE_COMMERCIAL]}>
            <ResultatCommercial />
          </PrivateRoute>
        } />
        </Routes>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
