// Scénarios du relevé : les quatre écrans à découper (docs/DECOUPAGE-ECRANS-CIBLE.md), chaque
// onglet, chaque modale et chaque section que les PR A à D déplacent, pour chaque type de
// compte concerné. Aucune écriture n'aboutit : les modales sont ouvertes puis abandonnées
// (« Annuler », « Fermer »), les champs seulement modifiés quand cela change le rendu sans rien
// envoyer (saisie dans une édition en ligne, filtres, tri, choix d'une nature ou d'un type). Deux
// formulaires des factures sont soumis avec une ligne invalide, que l'écran refuse avant tout envoi ;
// une seule étape soumet un avoir, que l'outil bloque, pour relever la demande en suspens.
const main = (page) => page.locator('main');
const bouton = (page, name, rang = 0) => main(page).getByRole('button', { name, exact: true }).nth(rang);
const modale = (page) => main(page).locator('.fixed.inset-0').last();
const cliquer = (localisateur) => localisateur.click();
const choixParOption = (page, texte) => main(page).locator('select').filter({ has: page.locator('option', { hasText: texte }) });

const onglet = (nom) => ({ nom: `onglet-${nom}`, faire: (page) => cliquer(bouton(page, nom)) });
const ligneEnEdition = (page) => main(page).locator('tr').filter({ has: page.getByRole('button', { name: 'Enregistrer', exact: true }) });
const editionEnLigne = (nom) => [
  { nom: `${nom}-modifier`, faire: (page) => cliquer(bouton(page, 'Modifier')) },
  { nom: `${nom}-saisie`, faire: (page) => ligneEnEdition(page).locator('input').first().fill('Saisie du relevé') },
  { nom: `${nom}-annuler`, faire: (page) => cliquer(bouton(page, 'Annuler')) },
];
const fermerModale = { nom: 'fermer', faire: (page) => cliquer(modale(page).getByTitle('Fermer')) };
const formulaireCorrection = (page) => main(page).locator('form').filter({ has: page.locator('[name="motifCorrection"]') });
const ligneDeFile = (page, texte) => main(page).getByRole('region', { name: 'Interventions à planifier' }).getByRole('row').filter({ hasText: texte });

// Écran Factures : une pièce émise se trouve par son bouton d'envoi, dont le nom porte son numéro,
// unique ; un brouillon, par le nom du client du relevé, propre à l'exécution, et par ce qui le
// distingue. Les champs d'une ligne se trouvent par leur nom accessible, exact.
const lignePiece = (page, nomEnvoi) => main(page).locator('tbody tr').filter({ has: page.getByRole('button', { name: nomEnvoi, exact: true }) });
const ligneFacture = (page, numero) => lignePiece(page, `Envoyer la facture ${numero}`);
const ligneAvoir = (page, numero) => lignePiece(page, `Envoyer l’avoir ${numero}`);
const boutonDe = (ligne, name) => ligne.getByRole('button', { name, exact: true });
const champ = (page, libelle) => main(page).getByLabel(libelle, { exact: true });
const formulaire = (page, titre) => main(page).locator('form').filter({ has: page.getByRole('heading', { name: titre, exact: true }) });
// La recherche de clients part 250 ms après la saisie : l'action attend son envoi, sans compter sur
// la seule durée de calme de l'outil.
const rechercherClient = async (page, texte) => {
  const envoi = page.waitForRequest((requete) => requete.url().includes('/api/clients?q='));
  await champ(page, 'Rechercher un client').fill(texte);
  await envoi;
};

export function scenarios({ comptes, noms, chantiers, planning, factures }) {
  const ficheA = `/chantiers/${chantiers.A}`;
  const { numeros } = factures;
  const ligneTempsPasse = (page) => main(page).locator('tbody tr').filter({ hasText: factures.client.nom }).filter({ hasText: 'Au temps passé' });
  const ligneEcheanceBrouillon = (page) => main(page).locator('tbody tr').filter({ hasText: factures.client.nom })
    .filter({ has: page.getByRole('button', { name: 'Mentions de l’échéance', exact: true }) });
  return [
    // Administration : les neuf onglets du super administrateur, l'édition en ligne des
    // référentiels, le formulaire d'autorisation et le choix d'un responsable hiérarchique ;
    // puis l'administrateur sans super administration, et le conducteur.
    { nom: 'admin', compte: comptes.superAdmin, url: '/admin', actions: [
      onglet('Intervenants'), ...editionEnLigne('intervenant'),
      onglet('Fournisseurs'), ...editionEnLigne('fournisseur'),
      onglet('Catégories'), ...editionEnLigne('categorie'),
      onglet('Marges & Commissions'),
      onglet('Utilisateurs'),
      { nom: 'role-administrateur', faire: (page) => main(page).locator('select[name="role"]').selectOption('ADMIN') },
      // Les options du choix du responsable ne sont construites qu'au focus.
      { nom: 'responsable-ouvert', faire: (page) => main(page).getByLabel(`Responsable hiérarchique de ${noms.technicien}`).focus() },
      { nom: 'responsable-desactive-ouvert', faire: (page) => main(page).getByLabel(`Responsable hiérarchique de ${noms.conducteur}`).focus() },
      onglet('Journal'),
      onglet('Société'),
      onglet('Modules'),
      onglet('Chantiers'),
    ] },
    // Seul profil où isAdmin et isSuper diffèrent : relever les référentiels y détecte une
    // inversion de ces deux indicateurs.
    { nom: 'admin-administrateur', compte: comptes.administrateur, url: '/admin', actions: [
      onglet('Intervenants'),
      onglet('Fournisseurs'),
      onglet('Utilisateurs'),
      onglet('Marges & Commissions'),
    ] },
    { nom: 'admin-conducteur', compte: comptes.conducteur, url: '/admin', actions: [onglet('Catégories')] },

    // Fiche chantier : administration (modale, corrections, filtres, tri et recherche sans
    // résultat des journaux, choix du commercial en place), conducteur titulaire, technicien
    // titulaire, chantiers terminés en attente d'encaissement et encaissé.
    { nom: 'chantier-admin', compte: comptes.superAdmin, url: ficheA, actions: [
      { nom: 'modale-modifier', faire: (page) => cliquer(bouton(page, 'Modifier')) },
      { nom: 'modale-annuler', faire: (page) => cliquer(modale(page).getByRole('button', { name: 'Annuler', exact: true })) },
      { nom: 'corriger-achat', faire: (page) => cliquer(main(page).getByTitle('Corriger cet achat').first()) },
      { nom: 'corriger-achat-annuler', faire: (page) => cliquer(formulaireCorrection(page).getByRole('button', { name: 'Annuler', exact: true })) },
      { nom: 'corriger-pointage', faire: (page) => cliquer(main(page).getByTitle('Corriger ce pointage').first()) },
      { nom: 'corriger-pointage-annuler', faire: (page) => cliquer(formulaireCorrection(page).getByRole('button', { name: 'Annuler', exact: true })) },
      { nom: 'achats-recherche', faire: (page) => main(page).getByPlaceholder('Rechercher (description, n° de facture, fournisseur, montant...)').fill('F-') },
      { nom: 'achats-fournisseur', faire: (page) => choixParOption(page, 'Tous les fournisseurs').selectOption(noms.fournisseurA) },
      { nom: 'achats-categorie', faire: (page) => choixParOption(page, 'Toutes les catégories').selectOption(noms.categorieA) },
      { nom: 'achats-tri', faire: (page) => choixParOption(page, 'Montant décroissant').selectOption('montant-asc') },
      // Recherche sans résultat, juste avant la réinitialisation : « Aucun achat ne correspond… ».
      { nom: 'achats-recherche-vide', faire: (page) => main(page).getByPlaceholder('Rechercher (description, n° de facture, fournisseur, montant...)').fill('Introuvable') },
      { nom: 'achats-reinitialiser', faire: (page) => cliquer(main(page).getByRole('button', { name: 'Réinitialiser', exact: true }).first()) },
      { nom: 'heures-recherche', faire: (page) => main(page).getByPlaceholder('Rechercher (intervenant, rôle, commentaire, date...)').fill('Pose') },
      { nom: 'heures-intervenant', faire: (page) => choixParOption(page, 'Tous les intervenants').selectOption(noms.intervenantA) },
      { nom: 'heures-role', faire: (page) => choixParOption(page, 'Tous les rôles').selectOption('TECHNICIEN') },
      { nom: 'heures-tri', faire: (page) => choixParOption(page, 'Heures décroissantes').selectOption('heures-desc') },
      // De même : « Aucun pointage ne correspond… ».
      { nom: 'heures-recherche-vide', faire: (page) => main(page).getByPlaceholder('Rechercher (intervenant, rôle, commentaire, date...)').fill('Introuvable') },
      // Le « Réinitialiser » des achats a disparu avec leurs filtres : reste celui des heures.
      { nom: 'heures-reinitialiser', faire: (page) => cliquer(main(page).getByRole('button', { name: 'Réinitialiser', exact: true }).last()) },
      // En dernier : le choix du commercial se referme dès qu'il perd le focus.
      { nom: 'commercial-en-place', faire: (page) => cliquer(bouton(page, 'Modifier', 1)) },
    ] },
    { nom: 'chantier-conducteur', compte: comptes.conducteur, url: ficheA, actions: [
      { nom: 'modale-modifier', faire: (page) => cliquer(bouton(page, 'Modifier')) },
    ] },
    { nom: 'chantier-technicien', compte: comptes.technicien, url: `/chantiers/${chantiers.B}`, actions: [] },
    { nom: 'chantier-termine-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.C}`, actions: [] },
    { nom: 'chantier-termine-conducteur', compte: comptes.conducteur, url: `/chantiers/${chantiers.C}`, actions: [] },
    { nom: 'chantier-encaisse-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.D}`, actions: [] },
    // Coûts de l'intervention issue du devis et des suites SAV, marge négative et alerte « En perte » ;
    // affaire annulée ; chantier en cours sans saisie ni commercial.
    { nom: 'chantier-suites-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.E}`, actions: [] },
    { nom: 'chantier-annule-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.F}`, actions: [] },
    { nom: 'chantier-sans-saisie-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.G}`, actions: [] },
    // Arrondis d'affichage : marge exactement nulle ; marge et marge estimée de −0,375 €, main-d'œuvre au millième.
    { nom: 'chantier-marge-nulle-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.H}`, actions: [] },
    { nom: 'chantier-millieme-admin', compte: comptes.superAdmin, url: `/chantiers/${chantiers.I}`, actions: [] },

    // Planning : grille, file et chaque modale et chaque branche de la modale d'affectation
    // pour l'administration ; consultation pour le conducteur et le technicien.
    { nom: 'planning-admin', compte: comptes.superAdmin, url: '/planning', actions: [
      { nom: 'nouvelle-affectation', faire: (page) => cliquer(bouton(page, 'Affectation')) },
      { nom: 'nouvelle-affectation-heures', faire: (page) => cliquer(modale(page).getByRole('button', { name: 'Heures précises', exact: true })) },
      { nom: 'nouvelle-affectation-evenement', faire: (page) => cliquer(modale(page).getByRole('button', { name: 'Événement', exact: true })) },
      { nom: 'nouveau-type', faire: (page) => modale(page).locator('select[name="typeEventId"]').selectOption('__new__') },
      fermerModale,
      { nom: 'modifier-affectation', faire: (page) => cliquer(main(page).getByText(planning.depannage).first()) },
      fermerModale,
      { nom: 'modifier-evenement', faire: (page) => cliquer(main(page).getByText(planning.formation).first()) },
      fermerModale,
      { nom: 'modifier-intervention', faire: (page) => cliquer(main(page).getByText(planning.planifiee).first()) },
      fermerModale,
      { nom: 'types', faire: (page) => cliquer(bouton(page, "Types d'événements")) },
      { nom: 'types-modifier', faire: (page) => cliquer(modale(page).getByRole('button', { name: 'Modifier', exact: true }).first()) },
      fermerModale,
      { nom: 'placer-visite', faire: (page) => cliquer(main(page).getByRole('region', { name: 'Interventions à planifier' }).getByRole('button', { name: 'Placer', exact: true }).first()) },
      { nom: 'placer-visite-annuler', faire: (page) => cliquer(main(page).getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true })) },
      // La file affiche l'origine, pas le titre : une curative y est « SAV hors contrat ».
      { nom: 'placer-curative', faire: (page) => cliquer(ligneDeFile(page, 'SAV hors contrat').getByRole('button', { name: 'Placer', exact: true }).first()) },
      { nom: 'placer-curative-annuler', faire: (page) => cliquer(main(page).getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true })) },
      { nom: 'partage', faire: (page) => cliquer(main(page).getByRole('button', { name: /^(Publier|Renouveler le lien|Partage désactivé)$/ }).first()) },
      fermerModale,
      { nom: 'semaine-suivante', faire: (page) => cliquer(main(page).getByTitle('Semaine suivante')) },
      { nom: 'cellule', faire: (page) => cliquer(main(page).locator('td[title="Cliquer pour ajouter une affectation"]').first()) },
      fermerModale,
    ] },
    { nom: 'planning-conducteur', compte: comptes.conducteur, url: '/planning', actions: [] },
    { nom: 'planning-technicien', compte: comptes.technicien, url: '/planning', actions: [] },

    // Factures (PR D) : pagination, origine de chaque sorte, mentions d'une échéance, identité à
    // l'émission, règlements et envoi, pour l'administration.
    { nom: 'factures-admin', compte: comptes.superAdmin, url: '/factures', actions: [
      { nom: 'page-suivante', faire: (page) => cliquer(bouton(page, 'Page suivante')) },
      { nom: 'page-precedente', faire: (page) => cliquer(bouton(page, 'Page précédente')) },
      { nom: 'origine-chantier', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F1), 'Voir l’origine')) },
      { nom: 'origine-intervention-affaire', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F9), 'Voir l’origine')) },
      { nom: 'origine-temps-passe', faire: (page) => cliquer(boutonDe(ligneTempsPasse(page), 'Voir l’origine')) },
      { nom: 'origine-contrat', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F10), 'Voir l’origine')) },
      { nom: 'origine-contrat-recurrent', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F8), 'Voir l’origine')) },
      { nom: 'origine-hors-affaire', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F2), 'Voir l’origine')) },
      { nom: 'origine-fermer', faire: (page) => cliquer(main(page).getByRole('region', { name: 'Origine de la facture' }).getByRole('button', { name: 'Fermer', exact: true })) },
      { nom: 'mentions-echeance', faire: (page) => cliquer(boutonDe(ligneEcheanceBrouillon(page), 'Mentions de l’échéance')) },
      { nom: 'identite-facture', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F1), 'Identité à l’émission')) },
      { nom: 'identite-avoir', faire: (page) => cliquer(boutonDe(ligneAvoir(page, numeros.AV1), 'Identité à l’émission')) },
      { nom: 'reglements', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F3), 'Règlements')) },
      { nom: 'envoi', faire: (page) => cliquer(bouton(page, `Envoyer la facture ${numeros.F2}`)) },
      { nom: 'envoi-fermer', faire: (page) => cliquer(page.getByTestId('fermer-envoi')) },
    ] },
    // Avoir partiel : saisie, lignes ajoutée, changée et supprimée, avoirs précédents, échéance, ligne
    // refusée par l'écran, puis envoi bloqué par l'outil (demande en suspens, lignes figées).
    { nom: 'factures-avoir', compte: comptes.superAdmin, url: '/factures', actions: [
      { nom: 'avoir-ouvrir', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F2), 'Créer un avoir partiel')) },
      { nom: 'avoir-saisie', faire: async (page) => {
        await champ(page, 'Désignation ligne avoir 1').fill('Remise du relevé');
        await champ(page, 'Quantité ligne avoir 1').fill('1');
        await champ(page, 'Prix unitaire HT ligne avoir 1').fill('10');
      } },
      { nom: 'avoir-ajouter-ligne', faire: (page) => cliquer(bouton(page, 'Ajouter une ligne d’avoir')) },
      { nom: 'avoir-nature-ligne', faire: (page) => champ(page, 'Nature ligne avoir 2').selectOption('ARTICLE') },
      // La première ligne, remplie, disparaît : reste la seconde, vide, en article.
      { nom: 'avoir-supprimer-ligne', faire: (page) => cliquer(bouton(page, 'Supprimer la ligne d’avoir 1')) },
      { nom: 'avoir-annuler', faire: (page) => cliquer(boutonDe(formulaire(page, 'Nouvel avoir partiel'), 'Annuler')) },
      { nom: 'avoir-precedents', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F1), 'Créer un avoir partiel')) },
      { nom: 'avoir-precedents-saisie', faire: async (page) => {
        await champ(page, 'Désignation ligne avoir 1').fill('Remise du relevé');
        await champ(page, 'Prix unitaire HT ligne avoir 1').fill('10');
      } },
      { nom: 'avoir-echeance', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.F8), 'Créer un avoir partiel')) },
      { nom: 'avoir-ligne-invalide', faire: async (page) => {
        await champ(page, 'Désignation ligne avoir 1').fill('Remise sur l’échéance');
        await champ(page, 'Quantité ligne avoir 1').fill('0');
        await champ(page, 'Prix unitaire HT ligne avoir 1').fill('10');
        await cliquer(bouton(page, 'Créer l’avoir partiel'));
      } },
      { nom: 'avoir-envoi-bloque', faire: async (page) => {
        await champ(page, 'Quantité ligne avoir 1').fill('1');
        await cliquer(bouton(page, 'Créer l’avoir partiel'));
      } },
    ] },
    // Nouveau brouillon : recherche de clients, chaque origine et son rattachement (repère « déjà
    // facturée », temps passé, contrat rattaché à un contrat récurrent), lignes refusées par l'écran.
    { nom: 'factures-nouveau-brouillon', compte: comptes.superAdmin, url: '/factures', actions: [
      { nom: 'nouvelle-facture', faire: (page) => cliquer(bouton(page, 'Nouvelle facture')) },
      { nom: 'ajouter-ligne', faire: (page) => cliquer(bouton(page, 'Ajouter une ligne')) },
      { nom: 'recherche-sans-resultat', faire: (page) => rechercherClient(page, 'Introuvable') },
      { nom: 'recherche-client', faire: (page) => rechercherClient(page, factures.client.nom) },
      { nom: 'choix-client', faire: (page) => champ(page, 'Client de la facture').selectOption(factures.client.id) },
      { nom: 'origine-chantier', faire: (page) => main(page).locator('select[name="origine"]').selectOption('CHANTIER') },
      { nom: 'chantier-deja-facture', faire: (page) => main(page).locator('select[name="chantierId"]').selectOption(chantiers.A) },
      { nom: 'origine-intervention', faire: (page) => main(page).locator('select[name="origine"]').selectOption('INTERVENTION') },
      { nom: 'intervention-deja-facturee', faire: (page) => champ(page, 'Intervention facturée').selectOption(factures.interventions.E) },
      { nom: 'intervention-temps-passe', faire: (page) => champ(page, 'Intervention facturée').selectOption(factures.interventions.TP2) },
      { nom: 'intervention-temps-passe-facturee', faire: (page) => champ(page, 'Intervention facturée').selectOption(factures.interventions.TP1) },
      { nom: 'origine-contrat', faire: (page) => main(page).locator('select[name="origine"]').selectOption('CONTRAT') },
      { nom: 'contrat-deja-facture', faire: (page) => main(page).locator('select[name="contratMaintenanceId"]').selectOption(factures.contrats.visite) },
      { nom: 'contrat-rattache', faire: (page) => main(page).locator('select[name="contratMaintenanceId"]').selectOption(factures.contrats.rattache) },
      // Tous les champs requis remplis, pour que la validation du navigateur laisse passer l'envoi :
      // seule la quantité de la ligne 1 est invalide, et l'écran refuse sans requête.
      { nom: 'hors-affaire-ligne-invalide', faire: async (page) => {
        await main(page).locator('select[name="origine"]').selectOption('HORS_AFFAIRE');
        await main(page).locator('input[name="motifHorsAffaire"]').fill('Motif du relevé');
        await champ(page, 'Désignation ligne 1').fill('Prestation du relevé');
        await champ(page, 'Quantité ligne 1').fill('abc');
        await champ(page, 'Prix unitaire HT ligne 1').fill('10');
        await champ(page, 'Désignation ligne 2').fill('Article du relevé');
        await champ(page, 'Prix unitaire HT ligne 2').fill('5');
        await cliquer(bouton(page, 'Créer le brouillon'));
      } },
      { nom: 'nature-ligne', faire: (page) => champ(page, 'Nature ligne 2').selectOption('ARTICLE') },
      // La première ligne disparaît : reste la seconde, en article.
      { nom: 'supprimer-ligne', faire: (page) => cliquer(main(page).getByTitle('Supprimer cette ligne', { exact: true }).first()) },
      { nom: 'annuler', faire: (page) => cliquer(boutonDe(formulaire(page, 'Nouveau brouillon'), 'Annuler')) },
    ] },
    // Assistante technique : ses seules pièces, sans export comptable ni saisie de règlement.
    { nom: 'factures-assistante', compte: comptes.assistante, url: '/factures', actions: [
      { nom: 'origine', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.AT), 'Voir l’origine')) },
      { nom: 'avoir-ouvrir', faire: (page) => cliquer(boutonDe(ligneFacture(page, numeros.AT), 'Créer un avoir partiel')) },
    ] },
  ];
}
